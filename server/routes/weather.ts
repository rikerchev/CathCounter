import { env } from "../env.js";

// v3.199 — GET /api/weather?lat=..&lon=.. : the weather of one place from WeatherAPI.com
// (free plan: 100 000 calls/month, 3 days of forecast, 1 day of past, commercial use
// allowed — https://www.weatherapi.com/pricing, /terms). The key must NOT be in the
// browser (their terms), so the app asks THIS route and the route asks WeatherAPI.
//
// Nothing is stored here: the answer is passed on and the Vercel CDN keeps it for 15
// minutes (their terms allow caching forecasts for up to 24 h), so the same place
// asked by many users costs one WeatherAPI call per 15 minutes.
//
// Public on purpose (the weather of a place is not a secret); no database, no user.
//
// How far the free plan reaches is set by two env vars, so a bigger plan (or a
// premium-only longer calendar) is a settings change, not a code change:
//   WEATHERAPI_FORECAST_DAYS  days of forecast incl. today (default 3 = the free plan)
//   WEATHERAPI_HISTORY_DAYS   past days (default 2 since v6.037: yesterday and the day before,
//                             i.e. always the full last 48 hours; a plan that allows only 1 day
//                             still works - the older day is optional and just stays empty)

const BASE = "https://api.weatherapi.com/v1";
const STEP_TIMEOUT_MS = 3500; // the router gives a read 9 s in all: the two steps must fit

function json(body: unknown, status = 200, cache = "no-store"): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache },
  });
}

async function call(url: string): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), STEP_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.error) {
      const code = body && body.error ? body.error.code : res.status;
      throw new Error(`weatherapi_${code}`);
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

type Hour = { e: number; t: number | null; p: number | null; s: number | null; d: number | null; c: number | null };

// WeatherAPI hours -> compact rows; units as delivered: °C, hPa (mb), km/h, degrees, %
function rows(day: any): Hour[] {
  const hours: any[] = (day && Array.isArray(day.hour) && day.hour) || [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return hours
    .filter((h) => typeof h.time_epoch === "number")
    .map((h) => ({ e: h.time_epoch, t: num(h.temp_c), p: num(h.pressure_mb), s: num(h.wind_kph), d: num(h.wind_degree), c: num(h.cloud) }));
}

export async function handleWeatherRoute(req: Request, _path: string[]): Promise<Response> {
  if (req.method !== "GET") return json({ error: "Not found" }, 404);
  const key = env.WEATHERAPI_KEY;
  if (!key) return json({ error: "weather_not_configured" }, 503);

  const q = new URL(req.url, "http://x").searchParams;
  const lat = Number(q.get("lat"));
  const lon = Number(q.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return json({ error: "bad_coordinates" }, 400);
  }
  // 2 decimals (~1 km): fewer distinct addresses for the CDN cache to remember
  const point = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const days = Math.max(1, Math.min(14, Math.floor(Number(env.WEATHERAPI_FORECAST_DAYS) || 3)));
  const past = Math.max(0, Math.min(7, Math.floor(Number(env.WEATHERAPI_HISTORY_DAYS) || 2)));

  try {
    const fc = await call(`${BASE}/forecast.json?key=${encodeURIComponent(key)}&q=${point}&days=${days}&aqi=no&alerts=no`);
    const loc = fc.location || {};
    let hours: Hour[] = [];

    // the past days: "dt" is the LOCAL date of the place (from the answer above)
    const localDate = String(loc.localtime || "").slice(0, 10);
    if (past > 0 && /^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
      const base = Date.parse(`${localDate}T12:00:00Z`);
      const dts = Array.from({ length: past }, (_, k) => new Date(base - (past - k) * 86400000).toISOString().slice(0, 10));
      const got = await Promise.all(
        dts.map((dt) => call(`${BASE}/history.json?key=${encodeURIComponent(key)}&q=${point}&dt=${dt}`).catch(() => null)), // the past is optional
      );
      for (const h of got) hours = hours.concat(rows(h && h.forecast && h.forecast.forecastday && h.forecast.forecastday[0]));
    }
    for (const day of (fc.forecast && fc.forecast.forecastday) || []) hours = hours.concat(rows(day));
    hours.sort((a, b) => a.e - b.e);
    if (hours.length < 12) return json({ error: "weather_no_data" }, 502);

    return json(
      { source: "weatherapi", name: String(loc.name || ""), region: String(loc.region || ""), country: String(loc.country || ""), tz: String(loc.tz_id || ""), hours },
      200,
      "public, s-maxage=900, stale-while-revalidate=900",
    );
  } catch (e) {
    // quota used up, bad key, timeout ...: the app falls back to its second source
    console.warn("[weather]", e instanceof Error ? e.message : e);
    return json({ error: "weather_unavailable" }, 502);
  }
}
