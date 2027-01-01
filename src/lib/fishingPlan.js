// v3.194 — "Бъди подготвен": a plan for a FUTURE day and place. It reuses the
// rules of the live advice (src/lib/fishActivity.js: temperature -> pressure ->
// wind, the depth/distance zone, relief and bottom type by season) on the hourly
// FORECAST, and splits the day into six periods. Nothing here changes the advice
// of the active session.
import { rateConditions, decideZone, habitatSeason, fmt, PS_ARROW, compassKey, waveBank, pressure48State } from "@/lib/fishActivity";
import { getSeries, estimateWaterTemp } from "@/lib/weatherSource";
import { faiAt, faiDay, faiLevel, isWeakLevel, waterRecursive } from "@/lib/fai";

/** the calendar shows as many days as the weather source gives (WeatherAPI free plan: today + 2); never more than this */
export const PLAN_DAYS = 10;

/** from/to in hours; "night" runs from 20:00 until 05:00 of the next day (to = 29) */
export const PERIODS = [
  { id: "early", from: 5, to: 8 },
  { id: "forenoon", from: 8, to: 11 },
  { id: "noon", from: 11, to: 14 },
  { id: "afternoon", from: 14, to: 17 },
  { id: "dusk", from: 17, to: 20 },
  { id: "night", from: 20, to: 29 },
];

// how good each period is for the season: 2 best, 1 fair, 0 weak
// order: early, forenoon, noon, afternoon, dusk, night
// v7.015 - winter: the forenoon is now as good as noon and the afternoon only fair (was: forenoon fair, afternoon best).
// Why: in cold water the cloudless days warm the air from about 10:00 and the fish answer the warming (the catch of
// 20.12.2026 was at 12:20 and the bites stopped there); the air peaks about 14:00 and cools, the sun sets about 16:40.
// Other forecasts (mftackle.com, 21.12.2026) rate the light hours after sunrise (07-11) best. The FAI itself is almost flat
// through the day in cold water, so this table is what orders the hours: it is an assumption to calibrate with catches.
const PERIOD_RATING = {
  winter: [0, 2, 2, 1, 1, 0],
  spring: [1, 1, 2, 2, 1, 0],
  summer: [2, 1, 0, 1, 2, 2],
  hot: [2, 1, 0, 0, 2, 2],
  autumn: [1, 2, 2, 2, 2, 1],
};


const r1 = (n) => Math.round(n * 10) / 10;
const pad = (n) => String(n).padStart(2, "0");

/** a Date (calendar pick) -> "YYYY-MM-DD" using its local calendar fields */
export function ymd(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" -> Date at local noon (safe from DST edges) */
export function fromYmd(s) {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

/**
 * Hourly series for the place: 2 days back (v6.037) + the forecast (3 days of WeatherAPI.com on the free
 * plan, then MET Norway to ~9 days), see weatherSource.js, in the LOCAL time of the place
 * (`cc` = its country code, for the time zone). Throws when there is no usable answer.
 */
export async function fetchForecast(lat, lng, cc) {
  const s = await getSeries(lat, lng, cc, { extend: true });
  return {
    times: s.times, temp: s.temp, press: s.press, speed: s.speed, dir: s.dir, rain: s.rain, pop: s.pop, thun: s.thun, offsetSec: s.offsetSec,
    lat: Number(lat), zone: s.zone, source: s.source, station: s.station, pastStation: s.pastStation, pastKm: s.pastKm,
    // the first local date whose hours come from MET Norway (the days after WeatherAPI's 3), or null
    extDate: s.extIndex != null && s.times[s.extIndex] ? String(s.times[s.extIndex]).slice(0, 10) : null,
  };
}

/** today's date and hour at the place, and the last day with data through midday (the plan needs it) */
export function forecastRange(f) {
  const iso = new Date(Date.now() + f.offsetSec * 1000).toISOString();
  let max = String(f.times[f.times.length - 1]).slice(0, 10);
  for (let i = f.times.length - 1; i >= 0; i--) {
    if (String(f.times[i]).endsWith("T12:00")) {
      max = String(f.times[i]).slice(0, 10);
      break;
    }
  }
  return { today: iso.slice(0, 10), hour: Number(iso.slice(11, 13)), max };
}

function mean(arr) {
  const v = arr.filter((x) => typeof x === "number" && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

function meanDirection(degs) {
  const v = degs.filter((x) => typeof x === "number" && Number.isFinite(x));
  if (!v.length) return null;
  let s = 0;
  let c = 0;
  for (const d of v) {
    s += Math.sin((d * Math.PI) / 180);
    c += Math.cos((d * Math.PI) / 180);
  }
  return (Math.round((Math.atan2(s, c) * 180) / Math.PI) + 360) % 360;
}

// ---- v7.019: rain and thunderstorms ----------------------------------------------------------------
// One hour of the forecast: wet = at least 0.2 mm in the hour with a chance of 35 % or more (the chance is unknown for MET Norway: then
// the amount alone decides; thunder is reported on its own); level 1 light (< 2.5 mm/h), 2 moderate (< 7.6), 3 heavy; thunder 2 = expected, 1 = possible (the provider
// says "thundery outbreaks possible", with a chance of 30 % or more where it is known). null = this hour has no precipitation data.
const RAIN_MIN_MM = 0.2;
const numOrNull = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
export function hourWx(f, i) {
  const rain = f.rain ? numOrNull(f.rain[i]) : null;
  const pop = f.pop ? numOrNull(f.pop[i]) : null;
  const th = f.thun ? numOrNull(f.thun[i]) : null;
  if (rain == null && th == null) return null;
  const thunder = th === 2 ? 2 : th === 1 && (pop == null || pop >= 30) ? 1 : 0;
  const wet = rain != null && rain >= RAIN_MIN_MM && (pop == null || pop >= 35);
  const level = !wet ? 0 : rain == null || rain < 2.5 ? 1 : rain < 7.6 ? 2 : 3;
  return { wet, level, mm: rain, pop, thunder };
}

/** the wet and thunder hours of a list of hour indexes -> { known, wet, mmMax, popMax, thunder, level } */
function wxOfHours(f, idxs) {
  let known = 0;
  const out = { known: false, wet: 0, mmMax: 0, popMax: null, thunder: 0, level: 0 };
  for (const i of idxs) {
    const x = hourWx(f, i);
    if (!x) continue;
    known++;
    if (x.wet) out.wet++;
    if (x.mm != null) out.mmMax = Math.max(out.mmMax, x.mm);
    if (x.wet && x.pop != null) out.popMax = Math.max(out.popMax == null ? 0 : out.popMax, x.pop);
    out.thunder = Math.max(out.thunder, x.thunder);
    out.level = Math.max(out.level, x.level);
  }
  out.known = known > 0;
  return out;
}

/** consecutive hours -> [{ from, to (exclusive), mmMax, level, thunder }] ; hours may run past 24 (the night) */
function spansOf(items) {
  const out = [];
  for (const it of items.slice().sort((a, b) => a.h - b.h)) {
    const last = out[out.length - 1];
    if (last && it.h === last.to) {
      last.to = it.h + 1;
      last.mmMax = Math.max(last.mmMax, it.mm || 0);
      last.level = Math.max(last.level, it.level);
      last.thunder = Math.max(last.thunder, it.thunder);
    } else out.push({ from: it.h, to: it.h + 1, mmMax: it.mm || 0, level: it.level, thunder: it.thunder });
  }
  return out;
}

const levelOf = faiLevel; // v6.037 - the five readings of the CatchCount FAI (lib/fai.js)

/**
 * The plan for one day: six periods, each rated on the forecast for its hours.
 * -> null when the day is outside the forecast.
 */
export function buildPlan({ forecast, dateStr }) {
  const f = forecast;
  const d0 = f.times.indexOf(`${dateStr}T00:00`);
  if (d0 < 0) return null;
  const range = forecastRange(f);
  const month = Number(dateStr.slice(5, 7)) - 1;
  const daysAhead = Math.round((Date.parse(dateStr) - Date.parse(range.today)) / 86400000);
  const isToday = dateStr === range.today;

  // v6.037 - the FAI of one hour of the series (the water temperature is the same estimate the chips show)
  const faiSeries = { temp: f.temp, press: f.press, speed: f.speed };
  const wRec = waterRecursive(f.temp);
  // v7.015 - ONE water temperature for the whole day (the estimate at noon). The water follows the air with a lag of days, but
  // the estimate drifts up by a few tenths of a degree through every warm afternoon; with the steps of the limiter (4, 6, 8,
  // 10 C) and of the season (8 C) that drift made the later hours of the same day look better than the morning ones (a step of
  // x1.4, or the season turning from winter to autumn in the middle of the day), and pushed the best interval to the afternoon.
  const refIdx = Math.min(d0 + 12, f.times.length - 1);
  const dayWater = estimateWaterTemp(f.temp, refIdx, { date: dateStr, lat: f.lat }) ?? wRec[refIdx];
  const hourFai = (i) => faiAt(faiSeries, i, { month, water: dayWater });
  // the percent of one hour of the plan = the FAI of that hour x the factor of the time of day for the season (the
  // rules of PERIOD_RATING: e.g. winter - midday and afternoon, summer - dawn, dusk and night). The factor is
  // multiplicative (best x1.1, weak x0.85), so a good time of day can never lift a day with ice-cold water.
  const periodOfHour = (h) => {
    for (let k = 0; k < PERIODS.length; k++) if (h >= PERIODS[k].from && h < PERIODS[k].to) return k;
    return PERIODS.length - 1; // 00:00-05:00 belongs to the night
  };
  const hourCache = new Map();
  const hourScore = (h) => {
    if (hourCache.has(h)) return hourCache.get(h);
    let out = null;
    const i = d0 + h;
    if (i < f.times.length) {
      const x = hourFai(i);
      if (x) {
        const todH = PERIOD_RATING[habitatSeason(month, x.water)][periodOfHour(h)];
        out = Math.max(0, Math.min(100, Math.round(x.score * (todH === 2 ? 1.1 : todH === 0 ? 0.85 : 1))));
      }
    }
    hourCache.set(h, out);
    return out;
  };

  const periods = PERIODS.map((p, pi) => {
    const hours = [];
    for (let h = p.from; h < p.to; h++) {
      const i = d0 + h;
      if (i < f.times.length) hours.push(i);
    }
    if (hours.length === 0) return { id: p.id, from: p.from, to: p.to, unavailable: true };
    const mid = hours[Math.floor(hours.length / 2)];
    const at = (arr, i) => (typeof arr[i] === "number" ? arr[i] : null);

    const cur = {
      air_temperature: mean(hours.map((i) => at(f.temp, i))),
      air_pressure: at(f.press, mid),
      wind_speed: mean(hours.map((i) => at(f.speed, i))),
      wind_direction: meanDirection(hours.map((i) => at(f.dir, i))),
      water_temperature: dayWater, // v7.015 - the same for every period of the day
    };
    if (cur.air_pressure != null) {
      // the change over the last 3 h; where the log does not reach back (first visit of a place) the change over the next 3 h
      if (at(f.press, mid - 3) != null) cur.pressure_trend = r1(cur.air_pressure - f.press[mid - 3]);
      else if (at(f.press, mid + 3) != null) cur.pressure_trend = r1(f.press[mid + 3] - cur.air_pressure);
    }
    if (cur.air_pressure != null && at(f.press, mid - 24) != null) cur.pressure_change_24h = r1(cur.air_pressure - f.press[mid - 24]);
    // v6.037 - the stability of the pressure over the 48 hours before this period (at least 24 readings known)
    const win48 = [];
    for (let i = Math.max(0, mid - 47); i <= mid; i++) {
      const v = at(f.press, i);
      if (v != null) win48.push(v);
    }
    if (win48.length >= 24) cur.pressure_range_48h = r1(Math.max(...win48) - Math.min(...win48));
    const airD24 = at(f.temp, mid) != null && at(f.temp, mid - 24) != null ? r1(f.temp[mid] - f.temp[mid - 24]) : null;

    const r = rateConditions(cur, { month, airD24 });
    const zone = decideZone(r, cur, month);
    const season = habitatSeason(month, cur.water_temperature);
    const tod = PERIOD_RATING[season][pi];
    // v6.037 - the percent of the period = the mean of its hourly percents (CatchCount FAI of the hour, analysing the 48
    // hours before it, x the factor of the time of day); without a FAI the simple rating with the old additive tweak
    const hv = [];
    for (let h = p.from; h < p.to; h++) {
      const v = hourScore(h);
      if (v != null) hv.push(v);
    }
    const score = hv.length
      ? Math.round(mean(hv))
      : Math.max(0, Math.min(100, r.score + (tod === 2 ? 8 : tod === 0 ? -12 : 0)));

    const hourNow = range.hour;
    const passed = isToday && (p.to <= 24 ? p.to <= hourNow : false);
    const current = isToday && (p.to <= 24 ? hourNow >= p.from && hourNow < p.to : hourNow >= p.from);
    const wx = wxOfHours(f, hours);
    return { id: p.id, from: p.from, to: p.to, cur, r, zone: zone.zone, season, tod, score, level: levelOf(score), passed, current, wx: wx.known ? wx : null };
  });

  // v7.019 - rain and thunderstorms of the day: the 24 hours, the spans still to come, and what falls into the best periods
  const hourList = [];
  let wxKnown = false;
  for (let h = 0; h < 24; h++) {
    const x = d0 + h < f.times.length ? hourWx(f, d0 + h) : null;
    if (x) wxKnown = true;
    hourList.push(x ? { h, level: x.level, thunder: x.thunder, mm: x.mm, pop: x.pop } : null);
  }
  const comingH = (h) => !(isToday && h < range.hour);
  const rainItems = hourList.filter((x) => x && x.level > 0 && comingH(x.h));
  const thunderItems = hourList.filter((x) => x && x.thunder > 0 && comingH(x.h));
  const wx = wxKnown ? { hours: hourList, rain: spansOf(rainItems), thunder: spansOf(thunderItems) } : null;

  const usable = periods.filter((p) => !p.unavailable && !p.passed);
  const ranked = usable.slice().sort((a, b) => b.score - a.score);
  const topScore = ranked.length ? ranked[0].score : 0;
  // the best periods: the strongest, plus any within 5 points of it, at most 3
  const best = ranked.filter((p) => p.score >= topScore - 5).slice(0, 3).map((p) => p.id);
  if (wx) {
    // the wet / thunder hours inside the best periods (the warning "your best time will be wet")
    const bw = [];
    const bt = [];
    for (const id of best) {
      const P = PERIODS.find((q) => q.id === id);
      for (let h = P.from; h < P.to; h++) {
        if (!comingH(h)) continue;
        const x = d0 + h < f.times.length ? hourWx(f, d0 + h) : null;
        if (!x) continue;
        if (x.level > 0) bw.push({ h, mm: x.mm, level: x.level, thunder: x.thunder });
        if (x.thunder > 0) bt.push({ h, mm: x.mm, level: x.level, thunder: x.thunder });
      }
    }
    wx.bestRain = spansOf(bw);
    wx.bestThunder = spansOf(bt);
  }
  const noon = periods.find((p) => p.id === "noon" && !p.unavailable) || periods.find((p) => !p.unavailable);
  return {
    dateStr,
    daysAhead,
    isToday,
    periods,
    best,
    bestLevel: ranked.length ? ranked[0].level : null,
    // the day line: the same hourly percents as the periods; for today only the hours that are still to come
    // v7.071 - the percent of every hour of the day (null where the forecast does not reach); saved with the plan, see planSnapshot
    hourly: Array.from({ length: 24 }, (_, h) => hourScore(h)),
    fai: faiDay(Array.from({ length: 24 }, (_, h) => (isToday && h < range.hour ? null : hourScore(h)))),
    wx,
    season: noon ? noon.season : null,
    water: noon && noon.cur ? noon.cur.water_temperature : null,
  };
}

/** all the texts of one period, from the translation function `t` */
export function describePeriod(p, t) {
  const dec = t("fa.dec") === "fa.dec" ? "." : t("fa.dec");
  const n = (v) => String(r1(v)).replace(".", dec);
  const c = p.cur;
  const chips = [];
  if (c.air_temperature != null) {
    chips.push({
      id: "temp",
      text:
        c.water_temperature != null
          ? fmt(t("fa.chip.s.temp"), { a: Math.round(c.air_temperature), w: Math.round(c.water_temperature) })
          : fmt(t("fa.chip.s.air"), { a: Math.round(c.air_temperature) }),
    });
  }
  if (c.air_pressure != null) chips.push({ id: "press", text: fmt(t("fa.chip.s.press"), { v: Math.round(c.air_pressure), s: PS_ARROW[p.r.ps] || "" }) });
  if (c.wind_speed != null) {
    const dirLabel = c.wind_direction != null ? t("compass." + compassKey(c.wind_direction)) : "";
    chips.push({ id: "wind", text: fmt(t("fa.chip.s.wind"), { v: n(c.wind_speed), dir: dirLabel && c.wind_speed >= 1 ? " " + dirLabel : "" }) });
  }
  // v7.019 - the rain and the thunder of the period
  if (p.wx && p.wx.wet > 0) {
    chips.push({
      id: "rain",
      text: p.wx.popMax != null ? fmt(t("fa.chip.s.rain"), { p: Math.round(p.wx.popMax), mm: n(p.wx.mmMax) }) : fmt(t("fa.chip.s.rainNoP"), { mm: n(p.wx.mmMax) }),
    });
  }
  if (p.wx && p.wx.thunder > 0) chips.push({ id: "thunder", text: t(p.wx.thunder === 2 ? "fa.chip.s.thunder" : "fa.chip.s.thunderMaybe") });
  let rec = t(["fa.z.near", "fa.z.mid", "fa.z.deep"][p.zone]);
  if (p.r.waves && p.zone <= 1 && c.wind_direction != null) rec += " " + fmt(t("fa.z.waveNear"), { bank: t("fa.bank." + waveBank(c.wind_direction)) });
  return {
    chips,
    rec,
    rel: t("fa.w.rel." + p.zone),
    bot: t("fa.w.bot." + p.season),
    badge: t("fa.level." + p.level) + " · " + p.score,
  };
}

// ---- the calendar, the day summary and the chart (v3.195) ----------------------

/** the best period score of every day of the forecast: { "YYYY-MM-DD": { score, level } } */
export function dayScores(forecast) {
  const out = {};
  const range = forecastRange(forecast);
  const d = fromYmd(range.today);
  for (let i = 0; i < PLAN_DAYS + 1; i++) {
    const ds = ymd(d);
    if (ds > range.max) break;
    const plan = buildPlan({ forecast, dateStr: ds });
    if (plan) {
      const usable = plan.periods.filter((p) => !p.unavailable && !p.passed);
      if (usable.length) {
        const top = usable.reduce((a, b) => (b.score > a.score ? b : a));
        out[ds] = { score: top.score, level: top.level };
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const mode = (arr, fallback) => {
  const cnt = new Map();
  for (const v of arr) cnt.set(v, (cnt.get(v) || 0) + 1);
  let best = fallback;
  let n = 0;
  for (const [v, c] of cnt) if (c > n || (c === n && v === fallback)) {
    best = v;
    n = c;
  }
  return best;
};

/**
 * The day as ONE advice instead of six repeated ones: the recommendation, the relief
 * and the bottom are written once ("for the whole day") and a period shows its own
 * text only when it differs; plus a short "why these periods" sentence.
 */
export function summarizeDay(plan, t) {
  const periods = plan.periods.filter((p) => !p.unavailable);
  const descs = {};
  for (const p of periods) descs[p.id] = describePeriod(p, t);
  const live = periods.filter((p) => !p.passed);
  const pool = live.length ? live : periods;
  const top = pool.reduce((a, b) => (b.score > a.score ? b : a), pool[0]);
  const main = {
    rec: mode(pool.map((p) => descs[p.id].rec), descs[top.id].rec),
    rel: mode(pool.map((p) => descs[p.id].rel), descs[top.id].rel),
    bot: mode(pool.map((p) => descs[p.id].bot), descs[top.id].bot),
  };
  // v6.037 - the stability of the pressure over the 48 hours before the best period (one sentence for the day)
  const r48 = top && top.cur ? top.cur.pressure_range_48h : null;
  const s48 = pressure48State(r48);
  const decSep = t("fa.dec") === "fa.dec" ? "." : t("fa.dec");
  main.p48 = s48 ? fmt(t("fa.p48." + s48), { r: String(r1(r48)).replace(".", decSep) }) : null;
  // v6.037 - the CatchCount FAI of the whole day: the mean, the highest hour and the best three-hour window
  const pad2 = (n) => String(n).padStart(2, "0");
  const fd = plan.fai;
  main.fai = fd
    ? fmt(t("plan.fai"), {
        mean: fd.mean,
        max: fd.max,
        from: fd.best3 ? `${pad2(fd.best3.from)}:00` : "—",
        to: fd.best3 ? `${pad2(fd.best3.to % 24)}:00` : "—",
      })
    : null;
  // v7.019 - rain and thunderstorms: the spans of the day still to come, and a warning when the best time is wet
  const pad2h = (h) => `${pad2(h % 24)}:00`;
  const span = (x) => `${pad2h(x.from)}–${pad2h(x.to)}`;
  main.wx = null;
  main.wxWarn = null;
  const wx = plan.wx;
  if (wx) {
    const lines = [];
    for (const x of wx.rain) lines.push({ kind: "rain", text: fmt(t("plan.rain.rain"), { h: span(x), mm: String(r1(x.mmMax)).replace(".", decSep) }) });
    for (const x of wx.thunder) lines.push({ kind: x.thunder === 2 ? "thunder" : "thunderMaybe", text: fmt(t(x.thunder === 2 ? "plan.rain.thunder" : "plan.rain.thunderMaybe"), { h: span(x) }) });
    main.wx = { lines };
    if (wx.bestThunder && wx.bestThunder.length) main.wxWarn = { kind: "thunder", text: fmt(t("plan.rain.warnBestThunder"), { h: wx.bestThunder.map(span).join(", ") }) };
    else if (wx.bestRain && wx.bestRain.length) main.wxWarn = { kind: "rain", text: fmt(t("plan.rain.warnBest"), { h: wx.bestRain.map(span).join(", ") }) };
  }
  const diff = {};
  for (const p of periods) {
    const d = descs[p.id];
    diff[p.id] = { rec: d.rec !== main.rec, rel: d.rel !== main.rel, bot: d.bot !== main.bot };
  }

  // why the best periods are the best: the time of day for the season, then the weather
  let why = null;
  const bestPeriods = plan.best.map((id) => periods.find((p) => p.id === id)).filter(Boolean);
  if (bestPeriods.length && !isWeakLevel(plan.bestLevel)) {
    const tp = bestPeriods[0];
    const reasons = [];
    if (bestPeriods.some((p) => p.tod === 2)) reasons.push(t("plan.why.t." + tp.season));
    if (tp.r.ps === "stable" || tp.r.ps === "slowFall") reasons.push(t("plan.why.w." + tp.r.ps));
    const ws = tp.cur.wind_speed;
    if (ws != null && ws >= 1.5 && ws <= 6) reasons.push(t("plan.why.w.wind"));
    const w = tp.cur.water_temperature;
    if (w != null && w >= 15 && w <= 24) reasons.push(t("plan.why.w.water"));
    const list = bestPeriods.slice().sort((a, b) => a.from - b.from).map((p) => t("plan.p." + p.id)).join(", "); // in time order
    why = reasons.length
      ? fmt(t("plan.why"), { list, reasons: reasons.slice(0, 3).join(", ") })
      : fmt(t("plan.best"), { list });
  }
  return { main, descs, diff, why };
}

const utcMs = (iso) => {
  const [d, h] = String(iso).split("T");
  const [y, m, dd] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, dd, Number((h || "0").slice(0, 2)) || 0);
};

/**
 * The weather around the chosen day for the chart: from 48 h before midday of the
 * day to 12 h after it (= to the end of that day), in the local time of the place
 * (the x values are UTC-labelled local times). `areas` mark the best periods.
 * v6.037 - for TODAY the chart starts 48 hours back from the current hour (the readings of the free
 * provider for the place - the stability of the pressure over the last 48 hours is one of the main
 * things for the activity of the fish) and runs to the end of the day; `fromNow` marks that. Taken from
 * the series that is already loaded; nothing is stored.
 */
export function forecastSeries(f, dateStr, bestIds = []) {
  const ref = f.times.indexOf(`${dateStr}T12:00`);
  if (ref < 0) return null;
  const range = forecastRange(f);
  const nowIdx = dateStr === range.today ? f.times.indexOf(`${range.today}T${pad(range.hour)}:00`) : -1;
  const fromNow = nowIdx >= 0;
  const from = Math.max(0, fromNow ? nowIdx - 47 : ref - 48);
  const to = Math.min(f.times.length - 1, ref + 12);
  const points = [];
  for (let i = from; i <= to; i++) {
    const num = (v, k) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * k) / k : null);
    points.push({ t: utcMs(f.times[i]), temp: num(f.temp[i], 10), press: num(f.press[i], 10), wind: num(f.speed[i], 10) });
  }
  const dayStart = utcMs(`${dateStr}T00:00`);
  const end = points[points.length - 1].t;
  const areas = PERIODS.filter((p) => bestIds.includes(p.id))
    .map((p) => ({ id: p.id, x1: dayStart + p.from * 3600000, x2: Math.min(dayStart + p.to * 3600000, end) }))
    .filter((a) => a.x1 < a.x2);
  // v7.052 — for today: the moment "now" (the current hour) on the chart; the part after it is the forecast for the rest of the day
  const nowT = fromNow ? utcMs(f.times[nowIdx]) : null;
  return { points, dayStart, areas, fromNow, nowT };
}

// ---- saved plans (this device only) -------------------------------------------

const PLANS_KEY = "catchcount_plans_v1";
const keyFor = (uid) => `${PLANS_KEY}_${uid || ""}`;

export function readPlans(uid) {
  try {
    const raw = localStorage.getItem(keyFor(uid));
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((p) => p && p.date && Number.isFinite(p.lat) && Number.isFinite(p.lng)) : [];
  } catch {
    return [];
  }
}

function writePlans(uid, plans) {
  try {
    localStorage.setItem(keyFor(uid), JSON.stringify(plans));
  } catch {
    // storage unavailable
  }
}

/**
 * v7.071 - what the plan SAID, kept with the saved plan: the percent and the weather of every period and the percent of every hour.
 * A saved plan used to keep only the date and the place, so when the day was over nothing was left to compare with the catches
 * (the forecast of a past day is not available any more).
 */
export function planSnapshot(plan) {
  if (!plan || !Array.isArray(plan.periods)) return null;
  const r1v = (x) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
  return {
    v: 1,
    at: Date.now(),
    best: Array.isArray(plan.best) ? plan.best.slice() : [],
    bestLevel: plan.bestLevel || null,
    periods: plan.periods.filter((p) => !p.unavailable).map((p) => ({
      id: p.id, from: p.from, to: p.to, score: p.score, level: p.level,
      air: r1v(p.cur && p.cur.air_temperature), press: r1v(p.cur && p.cur.air_pressure), trend: r1v(p.cur && p.cur.pressure_trend),
      wind: r1v(p.cur && p.cur.wind_speed), water: r1v(p.cur && p.cur.water_temperature),
    })),
    hourly: Array.isArray(plan.hourly) ? plan.hourly.map((v) => (typeof v === "number" ? v : null)) : [],
  };
}

const sameNumbers = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * v7.071 - while the day is still ahead, the forecast is updated: the snapshot of the saved plan of that day and place is replaced by the
 * newest one (so the snapshot is the last forecast before the day). Returns the new list, or null when nothing changed.
 */
export function refreshPlanSnapshot(uid, date, lat, lng, snapshot) {
  if (!snapshot) return null;
  const all = readPlans(uid);
  const i = all.findIndex((p) => p.date === date && Math.abs(p.lat - lat) < 0.01 && Math.abs(p.lng - lng) < 0.01);
  if (i < 0) return null;
  const old = all[i].snapshot;
  if (old && sameNumbers(old.periods, snapshot.periods) && sameNumbers(old.hourly, snapshot.hourly)) return null;
  all[i] = { ...all[i], snapshot };
  writePlans(uid, all);
  return all;
}

/** adds (or refreshes) a plan: the same date and place (within ~1 km) is one plan */
export function savePlan(uid, plan) {
  const all = readPlans(uid).filter((p) => !(p.date === plan.date && Math.abs(p.lat - plan.lat) < 0.01 && Math.abs(p.lng - plan.lng) < 0.01));
  all.push({ ...plan, id: `${Date.now()}`, savedAt: Date.now() });
  all.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  writePlans(uid, all);
  return all;
}

export function deletePlan(uid, id) {
  const all = readPlans(uid).filter((p) => p.id !== id);
  writePlans(uid, all);
  return all;
}
