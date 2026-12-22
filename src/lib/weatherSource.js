// v7.005 — WeatherAPI's free plan has ONE past day: the hours before it come (through the same server route) from the
// observations of the nearest weather station (Iowa Environmental Mesonet), so the last 48 hours are known again.
// v3.199 — the weather source of the whole app: WeatherAPI.com (free plan: 100 000
// calls/month, commercial use allowed, ads are no problem), asked through OUR server
// route /api/weather (server/routes/weather.ts), because their terms forbid the key
// in a browser. A point forecast for the exact coordinates, hourly:
//
//   past      2 days back (v6.037: the whole last 48 hours, at any hour of the day)
//   forecast  3 days (today + 2) — what the free plan gives; the limits are set by the
//             server (env WEATHERAPI_FORECAST_DAYS / WEATHERAPI_HISTORY_DAYS), so a
//             bigger plan or a premium-only longer calendar changes no code here.
//
// Nothing is stored (the server passes the answer on, the CDN keeps it 15 min; here it
// lives in memory for 15 min). Fallback when the server route is not set up, the monthly
// quota is used up, or it does not answer: MET Norway (api.met.no, CC BY 4.0, forecast
// for the point, ~9 days, no past). The place's time zone is the one WeatherAPI answers
// (tz_id), else lib/timeZone.js from the country.

import { zoneFor, offsetSecAt, zoneOk } from "@/lib/timeZone";

const API_BASE = (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_API_URL) || "";
const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const TTL_MS = 15 * 60 * 1000; // an answer is reused for this long
const STALE_OK_MS = 6 * 60 * 60 * 1000; // when nothing answers, an answer this young is still used
const FETCH_TIMEOUT_MS = 12000;
const MAX_GAP_H = 6; // gaps between two readings up to this are bridged by interpolation
const VIEW_PAST_H = 7 * 24;
const HOUR = 3600000;
// v7.019 - rain (mm in the hour), pop (chance of rain/snow, %), thun (0 none, 1 thunder possible, 2 thunder expected)
const FIELDS = ["temp", "press", "speed", "dir", "cloud", "rain", "pop", "thun"];

const memory = new Map(); // cell key -> { fetched, start, temp, press, speed, dir, cloud, source }
const inflight = new Map();

const hourFloor = (ms) => Math.floor(ms / HOUR) * HOUR;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** the ~5 km cell of a place: the cache key, and the point the request is made for */
function cellOf(lat, lng) {
  const la = Math.round(Number(lat) * 20) / 20;
  const ln = Math.round(Number(lng) * 20) / 20;
  return { key: `${la.toFixed(2)},${ln.toFixed(2)}`, lat: la, lng: ln };
}

async function getJson(url) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error("weather_fetch_failed");
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** readings [{t, temp, press, speed, dir, cloud}] -> hourly arrays (linear between readings; the wind direction through its vector) */
function toHourly(pts, source) {
  pts.sort((a, b) => a.t - b.t);
  if (pts.length < 3) throw new Error("weather_no_data");
  const start = hourFloor(pts[0].t);
  const end = hourFloor(pts[pts.length - 1].t);
  const n = Math.round((end - start) / HOUR) + 1;
  const out = { start, source, temp: [], press: [], speed: [], dir: [], cloud: [], rain: [], pop: [], thun: [] };
  const rad = (x) => (x * Math.PI) / 180;
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = start + i * HOUR;
    while (j < pts.length - 2 && pts[j + 1].t <= t) j++;
    const a = pts[j];
    const b = pts[j + 1];
    const gapOk = (b.t - a.t) / HOUR <= MAX_GAP_H;
    const f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    const inside = t >= a.t && t <= b.t;
    const lin = (k) => {
      if (a.t === t && a[k] != null) return a[k];
      if (b.t === t && b[k] != null) return b[k];
      if (!gapOk || !inside || a[k] == null || b[k] == null) return null;
      return a[k] + (b[k] - a[k]) * f;
    };
    out.temp.push(lin("temp"));
    out.press.push(lin("press"));
    out.speed.push(lin("speed"));
    out.cloud.push(lin("cloud"));
    // precipitation belongs to ONE hour: only a reading made exactly at that hour counts (never interpolated)
    const exact = (k) => (a.t === t && a[k] != null ? a[k] : b.t === t && b[k] != null ? b[k] : null);
    out.rain.push(exact("rain"));
    out.pop.push(exact("pop"));
    out.thun.push(exact("thun"));
    if (a.t === t && a.dir != null) out.dir.push(a.dir);
    else if (b.t === t && b.dir != null) out.dir.push(b.dir);
    else if (!gapOk || !inside || a.dir == null || b.dir == null) out.dir.push(null);
    else {
      const s = Math.sin(rad(a.dir)) * (1 - f) + Math.sin(rad(b.dir)) * f;
      const c = Math.cos(rad(a.dir)) * (1 - f) + Math.cos(rad(b.dir)) * f;
      out.dir.push((Math.round((Math.atan2(s, c) * 180) / Math.PI) + 360) % 360);
    }
  }
  return out;
}

/** WeatherAPI.com through our route: hourly rows { e: epoch s, t °C, p hPa, s km/h, d °, c % }; wind km/h -> m/s */
async function loadWeatherApi(lat, lng, cc) {
  const ccq = typeof cc === "string" && /^[A-Za-z]{2}$/.test(cc) ? `&cc=${cc.toUpperCase()}` : "";
  const json = await getJson(`${API_BASE}/api/weather?lat=${lat.toFixed(2)}&lon=${lng.toFixed(2)}${ccq}`);
  const rows = json && Array.isArray(json.hours) ? json.hours : [];
  const pts = [];
  for (const r of rows) {
    if (!r || !isNum(r.e) || !isNum(r.t)) continue;
    pts.push({
      t: r.e * 1000,
      temp: r.t,
      press: isNum(r.p) ? r.p : null,
      speed: isNum(r.s) ? r.s / 3.6 : null,
      dir: isNum(r.d) ? r.d : null,
      cloud: isNum(r.c) ? r.c : null,
      rain: isNum(r.r) ? Math.max(0, r.r) : null,
      pop: isNum(r.q) ? Math.max(0, Math.min(100, r.q)) : null,
      thun: r.x === 1 || r.x === 2 ? r.x : isNum(r.x) ? 0 : null,
    });
  }
  const o = toHourly(pts, "weatherapi");
  o.station = [json.name, json.country].filter(Boolean).join(", ");
  o.tz = typeof json.tz === "string" ? json.tz : "";
  // v7.005 - the hours before WeatherAPI's one past day are the observations of the nearest station (the server says which)
  o.pastStation = json.past && typeof json.past.station === "string" ? `${json.past.name || json.past.station} (${json.past.station})` : "";
  o.pastKm = json.past && isNum(json.past.km) ? json.past.km : null;
  return o;
}

/** MET Norway: forecast only (hourly ~2.7 days, then every 6 h), no past */
async function loadMet(lat, lng) {
  const json = await getJson(`${MET_URL}?lat=${lat.toFixed(2)}&lon=${lng.toFixed(2)}`);
  const ts = json && json.properties && json.properties.timeseries;
  if (!Array.isArray(ts) || ts.length < 3) throw new Error("weather_no_data");
  const pts = [];
  const spread = []; // the 6-hour readings of the later days: precipitation of the next 6 hours
  for (const e of ts) {
    const d = e && e.data && e.data.instant && e.data.instant.details;
    const t = Date.parse(e && e.time);
    if (!d || !isNum(t) || !isNum(d.air_temperature)) continue;
    const n1 = e.data.next_1_hours;
    const n6 = e.data.next_6_hours;
    const thunderOf = (blk, mm) => {
      const sym = blk && blk.summary && typeof blk.summary.symbol_code === "string" ? blk.summary.symbol_code : "";
      return /thunder/.test(sym) ? (mm != null && mm >= 0.1 ? 2 : 1) : 0;
    };
    const mm1 = n1 && n1.details && isNum(n1.details.precipitation_amount) ? n1.details.precipitation_amount : null;
    if (!n1 && n6) {
      const mm6 = n6.details && isNum(n6.details.precipitation_amount) ? n6.details.precipitation_amount : null;
      if (mm6 != null) spread.push({ t, mm: mm6 / 6, th: thunderOf(n6, mm6) });
    }
    pts.push({
      rain: mm1,
      thun: n1 ? thunderOf(n1, mm1) : null,
      t,
      temp: d.air_temperature,
      press: isNum(d.air_pressure_at_sea_level) ? d.air_pressure_at_sea_level : null,
      speed: isNum(d.wind_speed) ? d.wind_speed : null,
      dir: isNum(d.wind_from_direction) ? d.wind_from_direction : null,
      cloud: isNum(d.cloud_area_fraction) ? d.cloud_area_fraction : null,
    });
  }
  const out = toHourly(pts, "met"); // the entries are at most 6 h apart: MAX_GAP_H bridges them
  for (const sp of spread) {
    const i0 = Math.round((hourFloor(sp.t) - out.start) / HOUR);
    for (let k = 0; k < 6; k++) {
      const i = i0 + k;
      if (i < 0 || i >= out.rain.length || out.rain[i] != null) continue;
      out.rain[i] = sp.mm;
      out.thun[i] = sp.th;
    }
  }
  return out;
}

/**
 * "Be prepared" needs more days than WeatherAPI's free plan gives (3). The days after its
 * last hour are taken from MET Norway (the same point, ~9 days) and appended AS THEY ARE —
 * nothing is blended or recalculated. `extFrom` marks where the second source starts.
 */
async function extendWithMet(entry, lat, lng) {
  try {
    const met = await loadMet(lat, lng);
    const end = entry.start + (entry.temp.length - 1) * HOUR;
    const metEnd = met.start + (met.temp.length - 1) * HOUR;
    if (metEnd <= end) return entry;
    const from = end + HOUR;
    const out = { ...entry };
    for (const k of FIELDS) out[k] = entry[k].slice();
    for (let t = from; t <= metEnd; t += HOUR) {
      const j = Math.round((t - met.start) / HOUR);
      for (const k of FIELDS) out[k].push(j >= 0 && j < met[k].length ? met[k][j] : null);
    }
    out.extFrom = from;
    return out;
  } catch {
    return entry; // MET did not answer: the days of the first source alone
  }
}

/**
 * The series the callers get: the last days + the forecast, with local time strings of the
 * place's zone. It always reaches back to the start of the day before yesterday at the
 * place (empty values where nothing is known), so "today" always exists as a whole day.
 */
function view(entry, nowMs, zoneGuess) {
  const zone = entry.tz && zoneOk(entry.tz) ? entry.tz : zoneGuess;
  const off = offsetSecAt(zone, nowMs);
  const nowH = hourFloor(nowMs);
  const dayMs = 24 * HOUR;
  const midnight = Math.floor((nowH + off * 1000) / dayMs) * dayMs - off * 1000; // local midnight today, as a UTC instant
  const from = Math.min(Math.max(entry.start, nowH - VIEW_PAST_H * HOUR), midnight - 2 * dayMs);
  const end = entry.start + (entry.temp.length - 1) * HOUR;
  const n = Math.round((end - from) / HOUR) + 1;
  const out = {
    t0: from, offsetSec: off, zone, source: entry.source, station: entry.station || "", stationKm: null,
    fetchedAt: entry.fetched, times: [],
    pastStation: entry.pastStation || "", pastKm: entry.pastKm == null ? null : entry.pastKm,
  };
  for (const k of FIELDS) {
    const arr = new Array(n);
    for (let i = 0; i < n; i++) {
      const j = Math.round((from + i * HOUR - entry.start) / HOUR);
      arr[i] = j >= 0 && j < entry[k].length ? entry[k][j] : null;
    }
    out[k] = arr;
  }
  for (let i = 0; i < n; i++) {
    const t = from + i * HOUR;
    out.times.push(new Date(t + offsetSecAt(zone, t) * 1000).toISOString().slice(0, 13) + ":00");
  }
  out.nowIndex = Math.round((nowH - from) / HOUR);
  out.extIndex = entry.extFrom ? Math.round((entry.extFrom - from) / HOUR) : null; // first hour taken from MET Norway
  return out;
}

const coversNow = (entry, nowMs) => {
  const end = entry.start + (entry.temp.length - 1) * HOUR;
  return entry.start <= hourFloor(nowMs) && end > nowMs + 24 * HOUR;
};

/**
 * Hourly series around now for a place: { t0 (ms of index 0), offsetSec, zone, times
 * (local "YYYY-MM-DDTHH:00"), temp (°C), press (hPa, sea level), speed (m/s),
 * dir (° the wind blows FROM), cloud (%), nowIndex, fetchedAt, source ("weatherapi"|"met"),
 * station (the place name WeatherAPI answered), extIndex (index of the first hour taken from
 * MET Norway, or null) }. Values may be null. `cc` = ISO country code of the place when
 * known (it gives the time zone). `opts.extend`: append MET Norway's later days to a WeatherAPI
 * answer (the planner). Throws when there is no answer at all.
 */
export async function getSeries(lat, lng, cc, opts = {}) {
  const extend = !!opts.extend;
  const cell = cellOf(lat, lng);
  const zone = zoneFor(lat, lng, cc);
  const now = Date.now();
  const key = extend ? `${cell.key}|x` : cell.key;
  const hit = memory.get(key);
  if (hit && now - hit.fetched < TTL_MS && coversNow(hit, now)) return view(hit, now, zone);
  if (inflight.has(key)) return view(await inflight.get(key), Date.now(), zone);

  const job = (async () => {
    let entry = null;
    try {
      entry = await loadWeatherApi(cell.lat, cell.lng, cc);
      if (extend) entry = await extendWithMet(entry, cell.lat, cell.lng);
    } catch {
      entry = null; // not set up / quota used up / no answer: the second source
    }
    if (!entry || !coversNow(entry, Date.now())) {
      try {
        entry = await loadMet(cell.lat, cell.lng);
      } catch (e) {
        // nothing answered: an answer from the last hours is better than none
        if (hit && now - hit.fetched < STALE_OK_MS && coversNow(hit, now)) return hit;
        throw e;
      }
    }
    entry.fetched = Date.now();
    memory.set(key, entry);
    if (memory.size > 12) memory.delete(memory.keys().next().value);
    return entry;
  })();
  inflight.set(key, job);
  try {
    return view(await job, Date.now(), zone);
  } finally {
    inflight.delete(key);
  }
}

/**
 * v7.019 - the typical water temperature (°C) of a still or slow water of the temperate zone on a day of the
 * year: a yearly wave with the minimum at the end of January and the maximum at the end of July (the water lags the
 * air by about a month). `lat` sets the mean and the amplitude (the cold half of the year is colder away from the
 * equator); a southern latitude shifts the wave by half a year. Examples at 44 N: 22 Dec 4.3, end Jan 2.7, 10 Apr 10,
 * end Jul 23, 10 Oct 15.6. It is only the anchor of the estimate below: with two days of known weather nobody can
 * tell from the air alone what a lake has been doing for weeks.
 */
export function waterClimatology(dateStr, lat) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ""));
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : new Date();
  const doy = Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
  const la = isNum(lat) ? lat : 43;
  const a = Math.abs(la);
  const mean = Math.min(30, Math.max(8, 12.5 + (45 - a) * 0.4));
  const amp = 10.5 * Math.max(0.2, Math.min(1.2, a / 45));
  const shift = la < 0 ? 182.5 : 0;
  return mean + amp * Math.sin((2 * Math.PI * (doy - 116 - shift)) / 365);
}

/**
 * The water temperature estimate (°C, 0.5 steps, 0..32) at hour `idx`.
 * v7.019 - it is no longer "the average of the air of the last days". Water follows the air with a lag of days and weeks, and
 * the app knows only ~2 days of the past, so the estimate starts from the typical water temperature of that day of the year
 * (waterClimatology) and moves from it towards the air with a time constant of 5 days (an hourly low-pass: the cold night
 * counts as much as the warm noon, a warm afternoon moves the water by tenths of a degree). However warm the days are, the
 * result stays within 3 C (cold half of the year) or 5 C of the typical value: a warm spell of two days cannot turn a
 * 4 C lake into an 11 C one (it did: 11.5 C on 22 Dec for water of 3-4 C).
 * opts: { date: "YYYY-MM-DD" of hour idx (default: today), lat }.
 */
export function estimateWaterTemp(temp, idx, opts = {}) {
  const alpha = 1 - Math.exp(-1 / 120);
  const lo = Math.max(0, idx - 335);
  let first = -1;
  for (let i = lo; i <= idx; i++) {
    if (isNum(temp[i])) {
      first = i;
      break;
    }
  }
  if (first < 0) return null;
  const dateIdx = opts.date ? Date.parse(`${String(opts.date).slice(0, 10)}T12:00:00Z`) : Date.now();
  const shiftDays = (k) => new Date(dateIdx - (k / 24) * 86400000).toISOString().slice(0, 10);
  let ew = waterClimatology(shiftDays(idx - first), opts.lat);
  for (let i = first; i <= idx; i++) {
    const v = temp[i];
    if (isNum(v)) ew += alpha * (v - ew);
  }
  const typical = waterClimatology(shiftDays(0), opts.lat);
  const band = typical < 10 ? 3 : 5;
  ew = Math.max(typical - band, Math.min(typical + band, ew));
  return Math.round(Math.max(0, Math.min(32, ew)) * 2) / 2;
}
