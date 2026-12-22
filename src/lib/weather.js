/**
 * Weather for a catch — WeatherAPI.com through our /api/weather route, MET Norway as
 * the fallback (v3.199, see lib/weatherSource.js — it replaced Open-Meteo, whose free
 * plan excludes apps with ads).
 *
 * v3.171 — the last successful reading is remembered on the device (with where
 * and when it was taken). A catch made while the device is OFFLINE (or whose
 * request failed / was too slow) gets that last known reading, i.e. the weather
 * from the moment the device was last online, instead of no weather at all.
 */

import { getSeries, estimateWaterTemp } from "@/lib/weatherSource";

// v3.172 — "_v2": readings remembered by v3.171 hold the wind in km/h; the new
// key keeps them from being mixed with the m/s ones.
const CACHE_KEY = "catchcount_last_weather_v2"; // v3.173: readings now also carry air_pressure
const MAX_AGE_MS = 24 * 60 * 60 * 1000;        // older than this is no longer "the weather around now"
const MAX_DISTANCE_KM = 100;                    // a reading from another region is not used
const REFRESH_MIN_INTERVAL_MS = 10 * 60 * 1000; // refreshWeatherCache() at most this often
const REFRESH_SAME_PLACE_KM = 5;
const HISTORY_KEY = "catchcount_weather_history_v1"; // v3.176: last 48 h (temperature, pressure, wind) for the chart
const HISTORY_HOURS = 48;
const WATER_MANUAL_KEY = "catchcount_water_temp_manual";
const WATER_MANUAL_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const ADVICE_BASELINE_KEY = "catchcount_advice_baseline";
const ADVICE_BASELINE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    return c && c.w && typeof c.t === "number" ? c : null;
  } catch {
    return null;
  }
}

function writeCache(lat, lng, w) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), lat, lng, w }));
  } catch {
    // storage unavailable — the weather just is not remembered
  }
}

function writeHistory(lat, lng, points) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ t: Date.now(), lat, lng, points }));
  } catch {
    // storage unavailable — the chart just has no data
  }
}

/**
 * v3.176 — hourly readings of the last 48 hours [{ t (ms), temp (°C), press (hPa),
 * wind (m/s) }] remembered with the last successful weather request, or null.
 */
export function getWeatherHistory(lat, lng) {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return null;
    const h = JSON.parse(raw);
    if (!h || !Array.isArray(h.points) || h.points.length < 2 || Date.now() - h.t > MAX_AGE_MS) return null;
    if (lat != null && lng != null && h.lat != null && h.lng != null && distanceKm(lat, lng, h.lat, h.lng) > MAX_DISTANCE_KM) return null;
    return h.points;
  } catch {
    return null;
  }
}

/** The water temperature the angler measured himself (valid for 12 h), or null. */
export function getManualWaterTemp() {
  try {
    const raw = localStorage.getItem(WATER_MANUAL_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw);
    if (!m || typeof m.v !== "number" || Date.now() - m.t > WATER_MANUAL_MAX_AGE_MS) return null;
    return m.v;
  } catch {
    return null;
  }
}

/** Remembers a measured water temperature (null clears it). */
export function setManualWaterTemp(v) {
  try {
    if (v == null || Number.isNaN(Number(v))) localStorage.removeItem(WATER_MANUAL_KEY);
    else localStorage.setItem(WATER_MANUAL_KEY, JSON.stringify({ v: Number(v), t: Date.now() }));
  } catch {
    // storage unavailable
  }
}

/** The reading the last fish-activity advice was based on (valid for 12 h), or null. */
export function getAdviceBaseline() {
  try {
    const raw = localStorage.getItem(ADVICE_BASELINE_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw);
    return b && b.w && Date.now() - b.t <= ADVICE_BASELINE_MAX_AGE_MS ? b.w : null;
  } catch {
    return null;
  }
}

export function setAdviceBaseline(w) {
  try {
    localStorage.setItem(ADVICE_BASELINE_KEY, JSON.stringify({ t: Date.now(), w }));
  } catch {
    // storage unavailable
  }
}

/**
 * Current weather for the given coordinates (WeatherAPI.com, via lib/weatherSource.js).
 * Returns { air_temperature, cloudiness, wind_speed, air_pressure, wind_direction,
 * pressure_trend (hPa over the last 3 h), pressure_change_24h, water_temperature
 * (ESTIMATED from the last 7 days of air temperature), water_temperature_estimated }
 * and remembers it. Throws when there is no usable answer (network, timeout, empty data).
 *
 * v3.199 — the answer holds 1 day back plus the forecast, so the 3 h trend and the 24 h
 * change come from the source itself. Only when the fallback service (no past data)
 * answered, the pressure trend is the change over the NEXT 3 h — the pressure moves
 * smoothly, so the direction is the same; the 24 h change is left out.
 */
export async function fetchWeather(lat, lng) {
  const s = await getSeries(lat, lng);
  const idx = s.nowIndex;
  const num = (arr, i) => (typeof arr[i] === "number" && Number.isFinite(arr[i]) ? arr[i] : null);
  const r1 = (v) => Math.round(v * 10) / 10;
  // v3.171 — an answer without a temperature used to be turned into
  // "0 degrees, clear sky"; that is not a reading, so it is an error now.
  const temp = num(s.temp, idx);
  if (temp == null) throw new Error("weather_no_data");
  const cloudCover = num(s.cloud, idx) ?? 0;
  let cloudiness = "clear";
  if (cloudCover > 75) cloudiness = "overcast";
  else if (cloudCover > 50) cloudiness = "cloudy";
  else if (cloudCover > 25) cloudiness = "partly_cloudy";
  // the wind is in m/s (the unit of the weather sites people compare with)
  const result = {
    air_temperature: r1(temp),
    cloudiness,
    wind_speed: r1(num(s.speed, idx) ?? 0),
  };
  // v3.173 — atmospheric pressure, hPa, reduced to sea level: what weather sites
  // and barometers show. Optional: no pressure in the answer just leaves it out.
  const press = num(s.press, idx);
  if (press != null) result.air_pressure = r1(press);
  const dir = num(s.dir, idx);
  if (dir != null) result.wind_direction = Math.round(dir);

  if (press != null) {
    const back3 = num(s.press, idx - 3);
    const ahead3 = num(s.press, idx + 3);
    if (back3 != null) result.pressure_trend = r1(press - back3);
    else if (ahead3 != null) result.pressure_trend = r1(ahead3 - press);
    const back24 = num(s.press, idx - 24);
    if (back24 != null) result.pressure_change_24h = r1(press - back24);
    // v6.037 - the stability of the pressure over the last 48 hours (range of the hourly readings; at least 24 known)
    const win = [];
    for (let i = Math.max(0, idx - 47); i <= idx; i++) {
      const v = num(s.press, i);
      if (v != null) win.push(v);
    }
    if (win.length >= 24) result.pressure_range_48h = r1(Math.max(...win) - Math.min(...win));
  }
  // v3.176 — the water temperature is always the ESTIMATE (nobody measures it)
  const water = estimateWaterTemp(s.temp, idx, { date: s.times && s.times[idx] ? String(s.times[idx]).slice(0, 10) : undefined, lat });
  if (water != null) {
    result.water_temperature = water;
    result.water_temperature_estimated = true;
  }
  // v3.176 — the last 48 hours, for the chart on the advice card
  const from = Math.max(0, idx - (HISTORY_HOURS - 1));
  const pts = [];
  for (let i = from; i <= idx; i++) {
    const t = num(s.temp, i);
    const p = num(s.press, i);
    const w = num(s.speed, i);
    if (t == null && p == null && w == null) continue;
    const rd = (v) => (v == null ? null : r1(v));
    pts.push({ t: s.t0 + i * 3600000, temp: rd(t), press: rd(p), wind: rd(w) });
  }
  if (pts.length >= 2) writeHistory(lat, lng, pts);
  writeCache(lat, lng, result);
  return result;
}

/**
 * The weather from the moment this device last had a connection (null when
 * there is none, it is too old, or it was taken far from lat/lng). Without
 * coordinates the age check alone applies.
 */
export function getLastKnownWeather(lat, lng) {
  const c = readCache();
  if (!c || Date.now() - c.t > MAX_AGE_MS) return null;
  if (lat != null && lng != null && c.lat != null && c.lng != null && distanceKm(lat, lng, c.lat, c.lng) > MAX_DISTANCE_KM) {
    return null;
  }
  return { ...c.w, last_known_at: c.t };
}

/**
 * Weather for a catch: live when online and the request works, otherwise the
 * last known reading. Resolves to null only when there is nothing at all.
 */
export async function getWeatherForCatch(lat, lng) {
  if (lat != null && lng != null && (typeof navigator === "undefined" || navigator.onLine !== false)) {
    try {
      return await fetchWeather(lat, lng);
    } catch {
      // fall through to the last known reading
    }
  }
  return getLastKnownWeather(lat, lng);
}

/**
 * Best-effort refresh of the remembered reading while the device is online
 * (called during an active session), so that an offline catch later in the
 * session has a recent one to fall back to. Cheap: skipped when the last
 * reading is under 10 minutes old and from the same place.
 */
export async function refreshWeatherCache(lat, lng) {
  if (lat == null || lng == null) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const c = readCache();
  if (c && Date.now() - c.t < REFRESH_MIN_INTERVAL_MS && c.lat != null && c.lng != null && distanceKm(lat, lng, c.lat, c.lng) < REFRESH_SAME_PLACE_KM) {
    return;
  }
  try {
    await fetchWeather(lat, lng);
  } catch {
    // best-effort
  }
}
