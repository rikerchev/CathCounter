// v3.197 — the weather source of the whole app: MET Norway "Locationforecast"
// (api.met.no) instead of Open-Meteo. Why: the free Open-Meteo API is for
// NON-COMMERCIAL use only and counts any app that shows advertising as
// commercial; MET Norway has no such clause, needs no key, is free (CC BY 4.0)
// and asks only for moderate traffic (< 20 requests/s for the whole app).
//
// What MET does NOT have: past data (only the forecast from the current hour,
// ~9 days: hourly for ~2.7 days, then every 6 hours). So the app keeps its own
// log on the device: every answer (past hours of the forecast included) is merged
// into a per-place log of hourly values (latest answer wins, last 8 days kept).
// What was a forecast a day ago is the "past" now; the pressure trend, the 24 h
// change and the water temperature estimate (7 days of air temperature) read it.
// A place visited for the first time has no past yet — see estimateWaterTemp().
//
// Requests are rare: one per place cell (~5 km) per hour at most (MET asks not to
// repeat a request before its `Expires`, a global forecast is renewed every ~6 h).

const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const TTL_MS = 60 * 60 * 1000; // an answer is reused for this long
const STALE_OK_MS = 12 * 60 * 60 * 1000; // when the request fails, an answer this young is still used
const FETCH_TIMEOUT_MS = 10000;
const LOG_KEY = "catchcount_wlog_v1";
const MAX_CELLS = 4;
const KEEP_PAST_H = 8 * 24;
const VIEW_PAST_H = 7 * 24;
const HOUR = 3600000;
const FIELDS = ["temp", "press", "speed", "dir", "cloud"];

const inflight = new Map();

const hourFloor = (ms) => Math.floor(ms / HOUR) * HOUR;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** the ~5 km cell of a place: the cache key, and the point the request is made for */
function cellOf(lat, lng) {
  const la = Math.round(Number(lat) * 20) / 20;
  const ln = Math.round(Number(lng) * 20) / 20;
  return { key: `${la.toFixed(2)},${ln.toFixed(2)}`, lat: la, lng: ln };
}

/**
 * UTC offset (seconds) used for the local time of a place. There is no time-zone
 * database here: when the device's own zone is plausible for the place (within
 * 2 h of its solar time) the device offset is used, otherwise the solar time
 * rounded to whole hours.
 */
export function placeOffsetSec(lng) {
  const dev = -new Date().getTimezoneOffset() * 60;
  const solarH = Number(lng) / 15;
  return Math.abs(dev / 3600 - solarH) <= 2 ? dev : Math.round(solarH) * 3600;
}

function readLog() {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    const o = raw ? JSON.parse(raw) : {};
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

function writeLog(log) {
  // keep the most recently fetched cells only
  const keys = Object.keys(log).sort((a, b) => (log[b].fetched || 0) - (log[a].fetched || 0));
  const out = {};
  for (const k of keys.slice(0, MAX_CELLS)) out[k] = log[k];
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(out));
  } catch {
    // storage unavailable or full: the weather still works, just without a log
  }
}

/** MET timeseries -> hourly arrays (linear between the entries; the wind direction through its vector) */
function parseMet(json) {
  const ts = json && json.properties && json.properties.timeseries;
  if (!Array.isArray(ts) || ts.length < 3) throw new Error("weather_no_data");
  const pts = [];
  for (const e of ts) {
    const d = e && e.data && e.data.instant && e.data.instant.details;
    const t = Date.parse(e && e.time);
    if (!d || !isNum(t) || !isNum(d.air_temperature)) continue;
    pts.push({
      t,
      temp: d.air_temperature,
      press: isNum(d.air_pressure_at_sea_level) ? d.air_pressure_at_sea_level : null,
      speed: isNum(d.wind_speed) ? d.wind_speed : null,
      dir: isNum(d.wind_from_direction) ? d.wind_from_direction : null,
      cloud: isNum(d.cloud_area_fraction) ? d.cloud_area_fraction : null,
    });
  }
  if (pts.length < 3) throw new Error("weather_no_data");
  const start = hourFloor(pts[0].t);
  const end = hourFloor(pts[pts.length - 1].t);
  const n = Math.round((end - start) / HOUR) + 1;
  const out = { start, temp: [], press: [], speed: [], dir: [], cloud: [] };
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = start + i * HOUR;
    while (j < pts.length - 2 && pts[j + 1].t <= t) j++;
    const a = pts[j];
    const b = pts[j + 1];
    const f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    const lin = (k) => (a[k] == null || b[k] == null ? (a[k] ?? b[k]) : a[k] + (b[k] - a[k]) * f);
    out.temp.push(lin("temp"));
    out.press.push(lin("press"));
    out.speed.push(lin("speed"));
    out.cloud.push(lin("cloud"));
    if (a.dir == null || b.dir == null) out.dir.push(a.dir ?? b.dir);
    else {
      const rad = (x) => (x * Math.PI) / 180;
      const s = Math.sin(rad(a.dir)) * (1 - f) + Math.sin(rad(b.dir)) * f;
      const c = Math.cos(rad(a.dir)) * (1 - f) + Math.cos(rad(b.dir)) * f;
      out.dir.push((Math.round((Math.atan2(s, c) * 180) / Math.PI) + 360) % 360);
    }
  }
  return out;
}

/** merges a new series into the stored log of the cell (the newer values win), trims the old past */
function merge(entry, series, nowMs) {
  const minStart = hourFloor(nowMs) - KEEP_PAST_H * HOUR;
  const sEnd = series.start + (series.temp.length - 1) * HOUR;
  if (!entry || !Array.isArray(entry.temp) || !entry.temp.length) {
    const cut = Math.max(0, Math.round((minStart - series.start) / HOUR));
    const o = { start: series.start + cut * HOUR };
    for (const k of FIELDS) o[k] = series[k].slice(cut);
    return o;
  }
  const eEnd = entry.start + (entry.temp.length - 1) * HOUR;
  const start = Math.max(Math.min(entry.start, series.start), minStart);
  const end = Math.max(eEnd, sEnd);
  const n = Math.round((end - start) / HOUR) + 1;
  const o = { start };
  for (const k of FIELDS) {
    const arr = new Array(n).fill(null);
    const put = (src, srcStart) => {
      for (let i = 0; i < src.length; i++) {
        const idx = Math.round((srcStart + i * HOUR - start) / HOUR);
        if (idx >= 0 && idx < n && src[i] != null) arr[idx] = src[i];
      }
    };
    put(entry[k] || [], entry.start);
    put(series[k], series.start);
    o[k] = arr;
  }
  return o;
}

/**
 * The series the callers get: the last 7 days + the forecast, with local time strings.
 * It always reaches back to the start of the day before yesterday at the place (empty
 * values where the log has nothing yet), so "today" always exists as a whole day.
 */
function view(entry, nowMs) {
  const off = entry.off;
  const nowH = hourFloor(nowMs);
  const dayMs = 24 * HOUR;
  const midnight = Math.floor((nowH + off * 1000) / dayMs) * dayMs - off * 1000; // local midnight today, as a UTC instant
  const from = Math.min(Math.max(entry.start, nowH - VIEW_PAST_H * HOUR), midnight - 2 * dayMs);
  const end = entry.start + (entry.temp.length - 1) * HOUR;
  const n = Math.round((end - from) / HOUR) + 1;
  const out = { t0: from, offsetSec: off, fetchedAt: entry.fetched, times: [] };
  for (const k of FIELDS) {
    const arr = new Array(n);
    for (let i = 0; i < n; i++) {
      const j = Math.round((from + i * HOUR - entry.start) / HOUR);
      arr[i] = j >= 0 && j < entry[k].length ? entry[k][j] : null;
    }
    out[k] = arr;
  }
  for (let i = 0; i < n; i++) out.times.push(new Date(from + i * HOUR + off * 1000).toISOString().slice(0, 13) + ":00");
  out.nowIndex = Math.round((nowH - from) / HOUR);
  return out;
}

const coversNow = (entry, nowMs) => {
  const end = entry.start + (entry.temp.length - 1) * HOUR;
  return entry.start <= hourFloor(nowMs) && end > nowMs + 24 * HOUR;
};

/**
 * Hourly series around now for a place: { t0 (ms of index 0), offsetSec, times
 * (local "YYYY-MM-DDTHH:00"), temp (°C), press (hPa, sea level), speed (m/s),
 * dir (° the wind blows FROM), cloud (%), nowIndex, fetchedAt }. Values may be null.
 * Throws when there is neither an answer nor a young enough stored one.
 */
export async function getSeries(lat, lng) {
  const cell = cellOf(lat, lng);
  const now = Date.now();
  const log = readLog();
  const entry = log[cell.key];
  if (entry && now - entry.fetched < TTL_MS && coversNow(entry, now)) return view(entry, now);
  if (inflight.has(cell.key)) return inflight.get(cell.key);

  const job = (async () => {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
    try {
      const res = await fetch(`${MET_URL}?lat=${cell.lat.toFixed(2)}&lon=${cell.lng.toFixed(2)}`, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res.ok) throw new Error("weather_fetch_failed");
      const series = parseMet(await res.json());
      const t = Date.now();
      const fresh = readLog();
      const merged = merge(fresh[cell.key], series, t);
      merged.lat = cell.lat;
      merged.lng = cell.lng;
      merged.fetched = t;
      merged.off = placeOffsetSec(cell.lng);
      fresh[cell.key] = merged;
      writeLog(fresh);
      return view(merged, t);
    } catch (e) {
      // the service did not answer: an answer from the last hours is better than none
      if (entry && now - entry.fetched < STALE_OK_MS && coversNow(entry, now)) return view(entry, now);
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();
  inflight.set(cell.key, job);
  try {
    return await job;
  } finally {
    inflight.delete(cell.key);
  }
}

/**
 * The water temperature estimate (°C, 0.5 steps, 0..32) at hour `idx`: the air
 * temperature of the last 7 days, averaged with a lag of ~3 days (the water
 * follows the air slowly). Where less than 2 days of the past are known (a place
 * seen for the first time) the average starts from the air temperature of the
 * surrounding 2 days instead — a rougher estimate that improves by itself as the
 * log fills.
 */
export function estimateWaterTemp(temp, idx) {
  const alpha = 1 - Math.exp(-1 / 72);
  const lo = Math.max(0, idx - 167);
  let count = 0;
  for (let i = lo; i <= idx; i++) if (isNum(temp[i])) count++;
  let ew = null;
  if (count < 48) {
    let s = 0;
    let n = 0;
    for (let i = Math.max(0, idx - 24); i <= Math.min(temp.length - 1, idx + 24); i++) {
      if (isNum(temp[i])) {
        s += temp[i];
        n++;
      }
    }
    if (n) ew = s / n;
  }
  for (let i = lo; i <= idx; i++) {
    const v = temp[i];
    if (!isNum(v)) continue;
    ew = ew == null ? v : ew + alpha * (v - ew);
  }
  return ew == null ? null : Math.round(Math.max(0, Math.min(32, ew)) * 2) / 2;
}
