// v6.037 - CatchCount Fishing Activity Index (FAI): 0..100, "how favourable the conditions are for the feeding
// activity of the carp family" (NOT the probability of a catch). Built from the analysis the app's author supplied:
//
//   A = a*T + b*P + c*W      T, P, W = the temperature, pressure and wind indices (0..100)
//   FAI = A * K_T            K_T = the limiter by the water temperature (ice-cold or boiling water caps the index)
//
//  - the weights (a, b, c) depend on the season: spring 60/25/15, summer 40/35/25, autumn 55/30/15, winter 65/30/5;
//  - T = 60% water-temperature curve + 30% trend of the last 48 h (mean of the last 24 h against the 24 h before it)
//        + 10% stability of the last 24 h;
//  - P = 40% change in 6 h + 35% change in 24 h + 20% stability over 48 h (range) + 5% absolute value;
//  - W = 60% mean of the last 6 h + 25% mean of the last 24 h + 15% maximum hourly speed of the last 6 h (season table);
//  - for every hour the 48 hours BEFORE it are analysed (history + forecast), so a forecast hour of Friday 12:00 uses
//    Wednesday 12:00 .. Friday 12:00; the forecast of the days AFTER an hour never changes that hour.
//
// All thresholds and coefficients are the author's starting assumptions (not validated with CatchCount catches, and
// the pressure part has the weakest scientific support): they live in the tables below, so they can be calibrated
// later against the real catches (CPUE) without touching the logic. Two details the analysis left open are marked
// "(assumption)": the stability of the last 24 h and the score of the 48 h pressure range.
// Pure functions: arrays of HOURLY readings (temp °C, press hPa at sea level, speed m/s), null where unknown.

export const FAI_WEIGHTS = {
  spring: { t: 0.6, p: 0.25, w: 0.15 },
  summer: { t: 0.4, p: 0.35, w: 0.25 },
  autumn: { t: 0.55, p: 0.3, w: 0.15 },
  winter: { t: 0.65, p: 0.3, w: 0.05 },
};
const SEASON_COL = { spring: 0, summer: 1, autumn: 2, winter: 3 };

/** month 0..11 -> "spring" (Mar-May) | "summer" (Jun-Aug) | "autumn" (Sep-Nov) | "winter" (Dec-Feb) */
export function faiSeason(month) {
  if (month >= 2 && month <= 4) return "spring";
  if (month >= 5 && month <= 7) return "summer";
  if (month >= 8 && month <= 10) return "autumn";
  return "winter";
}

// 3.1 - the feeding curve of the water temperature (linear between the points)
export const WATER_CURVE = [[0, 2], [4, 5], [6, 10], [10, 25], [14, 50], [18, 75], [22, 95], [26, 100], [28, 95], [30, 80], [32, 50], [34, 25], [36, 10]];
export function waterScore(w) {
  if (w == null || !Number.isFinite(w)) return null;
  const c = WATER_CURVE;
  if (w <= c[0][0]) return c[0][1];
  if (w >= c[c.length - 1][0]) return c[c.length - 1][1];
  for (let i = 1; i < c.length; i++) {
    if (w <= c[i][0]) {
      const [x0, y0] = c[i - 1];
      const [x1, y1] = c[i];
      return y0 + ((y1 - y0) * (w - x0)) / (x1 - x0);
    }
  }
  return c[c.length - 1][1];
}

// 3.2 - the temperature trend: rows = change of the 24 h mean against the 24 h before; columns = spring, summer, autumn, winter
const TREND_TABLE = [
  [75, 35, 75, 85], // warming above 4 C
  [100, 60, 90, 100], // 2..4
  [95, 80, 95, 95], // 0.5..2
  [85, 95, 90, 75], // stable +-0.5
  [60, 100, 80, 45], // cooling 0.5..2
  [35, 80, 50, 25], // 2..4
  [15, 40, 25, 10], // above 4
];
export function trendScore(delta, season) {
  const row = delta > 4 ? 0 : delta > 2 ? 1 : delta > 0.5 ? 2 : delta >= -0.5 ? 3 : delta >= -2 ? 4 : delta >= -4 ? 5 : 6;
  return TREND_TABLE[row][SEASON_COL[season]];
}

// (assumption) 3.2 stability of the last 24 h: the range of the air temperature over the day (the daily swing)
function stabilityScore(range) {
  return range <= 6 ? 100 : range <= 10 ? 85 : range <= 14 ? 65 : range <= 18 ? 45 : 25;
}

// 4.1 - the absolute pressure (sea level)
function pressAbsScore(p) {
  return p < 990 ? 50 : p < 1000 ? 65 : p < 1010 ? 80 : p < 1020 ? 90 : p < 1030 ? 80 : p < 1040 ? 65 : 50;
}
// 4.2 - the change over 24 h (the 6 h change uses the same table with the thresholds divided by 4)
function pressChangeScore(d, k) {
  const a = 3 / k;
  const b = 6 / k;
  const c = 8 / k;
  const e = 10 / k;
  return d > c ? 35 : d > a ? 65 : d >= -a ? 95 : d >= -b ? 85 : d >= -e ? 60 : 30;
}
// (assumption) 4.2 stability over 48 h: the range between the lowest and the highest pressure
function pressRangeScore(range) {
  return range <= 5 ? 100 : range <= 8 ? 85 : range <= 12 ? 65 : range <= 16 ? 45 : 25;
}

// 5 - the wind (km/h), rows = 0-3, 3-8, 8-15, 15-25, 25-35, 35-50, 50+; columns = spring, summer, autumn, winter
const WIND_TABLE = [
  [70, 50, 75, 95],
  [90, 80, 90, 85],
  [100, 100, 100, 65],
  [75, 90, 75, 40],
  [45, 55, 45, 20],
  [20, 25, 20, 10],
  [5, 5, 5, 5],
];
export function windScore(kmh, season) {
  const row = kmh < 3 ? 0 : kmh < 8 ? 1 : kmh < 15 ? 2 : kmh < 25 ? 3 : kmh < 35 ? 4 : kmh < 50 ? 5 : 6;
  return WIND_TABLE[row][SEASON_COL[season]];
}

// 7 - the limiter by the water temperature
export function tempLimiter(w) {
  if (w == null || !Number.isFinite(w)) return 1;
  return w < 4 ? 0.15 : w < 6 ? 0.3 : w < 8 ? 0.5 : w < 10 ? 0.7 : w < 14 ? 0.85 : w <= 30 ? 1 : w <= 32 ? 0.85 : w <= 34 ? 0.65 : 0.4;
}

// 10 - the reading of the index
export function faiLevel(score) {
  return score >= 85 ? "excellent" : score >= 70 ? "high" : score >= 50 ? "medium" : score >= 30 ? "low" : "veryLow";
}
export const isWeakLevel = (level) => level === "low" || level === "veryLow";

const ok = (v) => typeof v === "number" && Number.isFinite(v);
function known(arr, from, to) {
  const out = [];
  for (let i = Math.max(0, from); i <= Math.min(arr.length - 1, to); i++) if (ok(arr[i])) out.push(arr[i]);
  return out;
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/** weighted mean of [score, weight] pairs, the missing parts left out (their weight is shared out); null when nothing is known */
function combine(parts) {
  let sw = 0;
  let s = 0;
  for (const [v, w] of parts) {
    if (v == null) continue;
    s += v * w;
    sw += w;
  }
  return sw > 0 ? s / sw : null;
}

/**
 * 3.3 - the water temperature from the air temperature (when it is neither measured nor estimated elsewhere):
 * T_w(t) = T_w(t-1) + k * (T_air(t) - T_w(t-1)), started from the mean air temperature of the first 48 h.
 * k per hour: shallow 0.06, medium 0.03 (default), deep reservoir 0.01.
 */
export function waterRecursive(temp, k = 0.03) {
  const first = known(temp, 0, 47);
  const out = new Array(temp.length).fill(null);
  if (!first.length) return out;
  let w = mean(first);
  for (let i = 0; i < temp.length; i++) {
    if (ok(temp[i])) w += k * (temp[i] - w);
    out[i] = Math.round(w * 10) / 10;
  }
  return out;
}

/**
 * The index for hour `i` of the series { temp, press, speed (m/s) } (each an array of hourly readings).
 * opts: { month (0..11, default now), water (°C at that hour; default = the recursive estimate) }
 * -> { score 0..100, level, season, T, P, W (0..100 or null), K, water, A } or null when nothing can be rated.
 */
export function faiAt(series, i, opts = {}) {
  const month = opts.month ?? new Date().getMonth();
  const season = faiSeason(month);
  const temp = series.temp || [];
  const press = series.press || [];
  const speed = series.speed || [];

  let water = opts.water;
  if (!ok(water)) water = ok(series._water && series._water[i]) ? series._water[i] : null;

  // temperature index
  const cur24 = known(temp, i - 23, i);
  const prev24 = known(temp, i - 47, i - 24);
  const wScore = waterScore(water);
  let T = null;
  if (wScore != null) {
    const trend = cur24.length >= 12 && prev24.length >= 12 ? trendScore(mean(cur24) - mean(prev24), season) : null;
    const stab = cur24.length >= 18 ? stabilityScore(Math.max(...cur24) - Math.min(...cur24)) : null;
    T = combine([[wScore, 0.6], [trend, 0.3], [stab, 0.1]]);
  }

  // pressure index (needs at least one dynamic part: the absolute value alone says too little)
  let P = null;
  if (ok(press[i])) {
    const c6 = ok(press[i - 6]) ? pressChangeScore(press[i] - press[i - 6], 4) : null;
    const c24 = ok(press[i - 24]) ? pressChangeScore(press[i] - press[i - 24], 1) : null;
    const w48 = known(press, i - 47, i);
    const st = w48.length >= 24 ? pressRangeScore(Math.max(...w48) - Math.min(...w48)) : null;
    if (c6 != null || c24 != null || st != null) P = combine([[c6, 0.4], [c24, 0.35], [st, 0.2], [pressAbsScore(press[i]), 0.05]]);
  }

  // wind index (km/h)
  let W = null;
  const w6 = known(speed, i - 5, i);
  if (w6.length >= 3) {
    const w24 = known(speed, i - 23, i);
    W = combine([
      [windScore(mean(w6) * 3.6, season), 0.6],
      [w24.length >= 12 ? windScore(mean(w24) * 3.6, season) : null, 0.25],
      [windScore(Math.max(...w6) * 3.6, season), 0.15],
    ]);
  }

  const ws = FAI_WEIGHTS[season];
  const A = combine([[T, ws.t], [P, ws.p], [W, ws.w]]);
  if (A == null) return null;
  const K = tempLimiter(water);
  const score = Math.max(0, Math.min(100, Math.round(A * K)));
  return { score, level: faiLevel(score), season, T, P, W, K, water: ok(water) ? water : null, A: Math.round(A * 10) / 10 };
}

/** the day: the mean, the maximum and the best three-hour window of 24 hourly scores (null = no data) */
export function faiDay(scores) {
  const v = scores.filter((s) => s != null);
  if (!v.length) return null;
  let best = null;
  for (let h = 0; h + 2 < scores.length; h++) {
    if (scores[h] == null || scores[h + 1] == null || scores[h + 2] == null) continue;
    const m = (scores[h] + scores[h + 1] + scores[h + 2]) / 3;
    if (!best || m > best.score) best = { from: h, to: h + 3, score: Math.round(m) };
  }
  return { mean: Math.round(mean(v)), max: Math.max(...v), best3: best };
}

/**
 * The index NOW for the active session: `history` = the hourly readings of the last 48 h [{ t (ms), temp, press, wind (m/s) }]
 * (lib/weather.js getWeatherHistory), `cur` = the current reading (its water temperature is the measured or estimated one).
 * null when the history is too short (fewer than 24 hours): the caller then keeps the simple rating.
 */
export function faiFromHistory(history, cur, month) {
  if (!Array.isArray(history) || history.length < 24) return null;
  const H = 3600000;
  const t0 = history[0].t;
  const n = Math.round((history[history.length - 1].t - t0) / H) + 1;
  if (!(n >= 24 && n <= 200)) return null;
  const series = { temp: new Array(n).fill(null), press: new Array(n).fill(null), speed: new Array(n).fill(null) };
  for (const p of history) {
    const i = Math.round((p.t - t0) / H);
    if (i < 0 || i >= n) continue;
    series.temp[i] = ok(p.temp) ? p.temp : null;
    series.press[i] = ok(p.press) ? p.press : null;
    series.speed[i] = ok(p.wind) ? p.wind : null;
  }
  series._water = waterRecursive(series.temp);
  const water = cur && ok(cur.water_temperature) ? cur.water_temperature : null;
  return faiAt(series, n - 1, { month, water });
}
