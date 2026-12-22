import { env } from "../env.js";

// v7.019 — every hour also carries the precipitation (r, mm), its chance (q, %) and thunder (x) for the rain and thunderstorm warning of "Бъди подготвен".
//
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
// v7.005 — the free plan gives ONE past day only (history.json, and that day is archived after midnight),
// so the app saw ~12-36 hours back instead of the 48 it needs for the pressure stability. The missing
// hours before the first one WeatherAPI gave are now filled with the real OBSERVATIONS of the nearest
// weather station (an airport, <= 150 km, ACROSS THE BORDER too: Ruse is nearer to Bucharest than to Gorna Oryahovitsa) from the Iowa Environmental Mesonet (IEM) archive: public domain,
// "free for any lawful purpose (including commercial)" - https://mesonet.agron.iastate.edu/disclaimer.php.
// Nothing is stored in our database: the station list is kept 24 h and an observation list 15 min in the
// memory of the function, and the Vercel CDN keeps the whole answer 15 min. No station / no answer: the
// answer is exactly what it was (the past is optional). The pressure of the station is shifted to the level
// of WeatherAPI's pressure (the median difference over the hours both know) so there is no jump at the join.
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

// r = precipitation of the hour (mm), q = chance of rain or snow (%), x = thunder (0 none, 1 possible, 2 expected) - v7.019;
// the rows of the station observations (the past) carry none of the three
type Hour = { e: number; t: number | null; p: number | null; s: number | null; d: number | null; c: number | null; r?: number | null; q?: number | null; x?: number | null };

// WeatherAPI condition codes with thunder: 1087 "thundery outbreaks possible"; 1273 / 1276 rain with thunder, 1279 / 1282 snow with thunder
const THUNDER_POSSIBLE = 1087;
const THUNDER_EXPECTED = new Set([1273, 1276, 1279, 1282]);

// WeatherAPI hours -> compact rows; units as delivered: °C, hPa (mb), km/h, degrees, %, mm
function rows(day: any): Hour[] {
  const hours: any[] = (day && Array.isArray(day.hour) && day.hour) || [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return hours
    .filter((h) => typeof h.time_epoch === "number")
    .map((h) => {
      const rain = num(h.chance_of_rain);
      const snow = num(h.chance_of_snow);
      const code = h.condition && typeof h.condition.code === "number" ? h.condition.code : null;
      return {
        e: h.time_epoch, t: num(h.temp_c), p: num(h.pressure_mb), s: num(h.wind_kph), d: num(h.wind_degree), c: num(h.cloud),
        r: num(h.precip_mm),
        q: rain == null && snow == null ? null : Math.max(rain ?? 0, snow ?? 0),
        x: code == null ? null : THUNDER_EXPECTED.has(code) ? 2 : code === THUNDER_POSSIBLE ? 1 : 0,
      };
    });
}


// ---- v7.005: the hours before WeatherAPI's past day, from the nearest station of the IEM archive ----
const IEM = "https://mesonet.agron.iastate.edu";
const IEM_UA = "CatchCount/1.0 (+https://catchcount.app)";
const IEM_TIMEOUT_MS = 3500;
const IEM_MAX_KM = 150;
const IEM_STATIONS_TTL_MS = 24 * 3600 * 1000;
const IEM_OBS_TTL_MS = 15 * 60 * 1000;
type Station = { id: string; name: string; lat: number; lon: number };
const stationsMem = new Map<string, { at: number; list: Station[]; ttl: number }>();
const obsMem = new Map<string, { at: number; obs: Hour[] }>();

async function iemGet(path: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), IEM_TIMEOUT_MS);
  try {
    const res = await fetch(IEM + path, { signal: ctrl.signal, headers: { "user-agent": IEM_UA } });
    if (!res.ok) throw new Error(`iem_${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function distKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLon = (bLon - aLon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** the neighbours whose stations may be nearer than the own country's (the IEM network of a country is named XX__ASOS) */
const NEIGHBOURS: Record<string, string[]> = {
  BG: ["RO", "RS", "MK", "GR", "TR"],
  RO: ["BG", "RS", "HU", "MD", "UA"],
  GR: ["BG", "MK", "TR", "AL"],
  RS: ["BG", "RO", "MK", "HU", "HR", "BA", "ME"],
  MK: ["BG", "RS", "GR", "AL"],
};

/** the country code the IEM network is named after (BG__ASOS ...): the app's own, else Bulgaria by its box; plus the neighbours */
function networkCodes(raw: string | null, lat: number, lon: number): string[] {
  let c = String(raw || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) c = lat >= 41.2 && lat <= 44.3 && lon >= 22.3 && lon <= 28.7 ? "BG" : "";
  return c ? [c, ...(NEIGHBOURS[c] || [])] : [];
}

async function networkStations(cc: string): Promise<Station[]> {
  let hit = stationsMem.get(cc);
  if (!hit || Date.now() - hit.at > hit.ttl) {
    let body: any;
    try {
      body = JSON.parse(await iemGet(`/geojson/network/${cc}__ASOS.geojson`));
    } catch (e) {
      stationsMem.set(cc, { at: Date.now(), list: [], ttl: 10 * 60 * 1000 }); // a network that does not answer is not asked again for 10 min
      throw e;
    }
    const list: Station[] = [];
    for (const f of (body && body.features) || []) {
      const p = (f && f.properties) || {};
      const c = f && f.geometry && f.geometry.coordinates;
      if (!/^[A-Z0-9]{3,5}$/.test(String(p.sid || "")) || p.archive_end || !Array.isArray(c)) continue;
      const lo = Number(c[0]);
      const la = Number(c[1]);
      if (Number.isFinite(la) && Number.isFinite(lo)) list.push({ id: String(p.sid), name: String(p.sname || p.sid), lat: la, lon: lo });
    }
    hit = { at: Date.now(), list, ttl: IEM_STATIONS_TTL_MS };
    stationsMem.set(cc, hit);
  }
  return hit.list;
}

/** the 3 nearest stations (<= 150 km) of the country's network and its neighbours' networks, nearest first */
async function nearestStations(ccs: string[], lat: number, lon: number): Promise<(Station & { km: number })[]> {
  const lists = await Promise.all(
    ccs.map((cc, i) => networkStations(cc).catch((e) => { if (i === 0) console.warn("[weather] stations", cc, e instanceof Error ? e.message : e); return [] as Station[]; })),
  );
  const all: (Station & { km: number })[] = [];
  for (const l of lists) for (const st of l) all.push({ ...st, km: distKm(lat, lon, st.lat, st.lon) });
  return all.filter((s) => s.km <= IEM_MAX_KM).sort((a, b) => a.km - b.km).slice(0, 3);
}

/** the observations of the nearest station that has some (a defunct one is skipped); at most ~5 s in all */
async function firstStationWithObs(cands: (Station & { km: number })[]): Promise<{ station: Station & { km: number }; obs: Hour[] } | null> {
  const t0 = Date.now();
  for (const st of cands) {
    if (Date.now() - t0 > 5000) break;
    try {
      const obs = await stationObs(st.id);
      if (obs.length >= 12) return { station: st, obs };
    } catch (e) {
      console.warn("[weather] observations", st.id, e instanceof Error ? e.message : e);
    }
  }
  return null;
}

const SKY: Record<string, number> = { CLR: 0, SKC: 0, NSC: 0, NCD: 0, FEW: 19, SCT: 44, BKN: 75, OVC: 100, VV: 100 };

/** IEM asos.py CSV (data=all, UTC) -> the same compact rows as above: °C, hPa, km/h, degrees, % */
function parseObs(csv: string): Hour[] {
  const lines = csv.split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
  if (lines.length < 2) return [];
  const head = lines[0].split(",");
  const ix = (n: string) => head.indexOf(n);
  const iv = ix("valid");
  if (iv < 0 || ix("tmpf") < 0) return [];
  const get = (c: string[], n: string): number | null => {
    const i = ix(n);
    if (i < 0) return null;
    const v = (c[i] || "").trim();
    if (!v || v === "M") return null;
    const x = Number(v);
    return Number.isFinite(x) ? x : null;
  };
  const press = (v: number | null): number | null => {
    if (v == null) return null;
    const hpa = v < 50 ? v * 33.8639 : v; // alti is inches of mercury; mslp is hPa
    return hpa >= 850 && hpa <= 1100 ? Math.round(hpa * 10) / 10 : null;
  };
  const out: Hour[] = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(c[iv] || "");
    if (!m) continue;
    const ms = Date.parse(`${m[1]}T${m[2]}:00Z`);
    const f = get(c, "tmpf");
    if (!Number.isFinite(ms) || f == null) continue;
    const kt = get(c, "sknt");
    let cover: number | null = null;
    for (const k of ["skyc1", "skyc2", "skyc3", "skyc4"]) {
      const code = ix(k) >= 0 ? (c[ix(k)] || "").trim().toUpperCase() : "";
      if (code in SKY) cover = Math.max(cover == null ? 0 : cover, SKY[code]);
    }
    const dir = get(c, "drct");
    out.push({
      e: Math.round(ms / 1000),
      t: Math.round(((f - 32) / 1.8) * 10) / 10,
      p: press(get(c, "mslp")) ?? press(get(c, "alti")),
      s: kt == null ? null : Math.round(kt * 1.852 * 10) / 10,
      d: dir == null || kt === 0 ? null : dir,
      c: cover,
    });
  }
  return out.sort((a, b) => a.e - b.e);
}

async function stationObs(id: string): Promise<Hour[]> {
  const hit = obsMem.get(id);
  if (hit && Date.now() - hit.at < IEM_OBS_TTL_MS) return hit.obs;
  const csv = await iemGet(`/cgi-bin/request/asos.py?station=${encodeURIComponent(id)}&data=all&hours=49&tz=Etc%2FUTC&format=onlycomma`);
  const obs = parseObs(csv);
  obsMem.set(id, { at: Date.now(), obs });
  if (obsMem.size > 40) obsMem.delete(obsMem.keys().next().value as string);
  return obs;
}

/** the observations that lie BEFORE the first hour WeatherAPI gave (pressure moved to WeatherAPI's level) */
function pastBefore(hours: Hour[], obs: Hour[], nowS: number): Hour[] {
  if (!obs.length) return [];
  const first = hours.length ? hours[0].e : Infinity;
  if (first <= nowS - 47 * 3600) return []; // WeatherAPI already reaches back ~48 h
  const diffs: number[] = [];
  for (const o of obs) {
    if (o.e < first || o.p == null) continue;
    let near: Hour | null = null;
    for (const h of hours) if (h.p != null && Math.abs(h.e - o.e) <= 1800 && (!near || Math.abs(h.e - o.e) < Math.abs(near.e - o.e))) near = h;
    if (near && near.p != null) diffs.push(near.p - o.p);
  }
  diffs.sort((a, b) => a - b);
  const shift = diffs.length >= 3 ? diffs[Math.floor(diffs.length / 2)] : 0;
  return obs
    .filter((o) => o.e < first && o.e >= nowS - 49 * 3600)
    .map((o) => ({ ...o, p: o.p == null ? null : Math.round((o.p + shift) * 10) / 10 }));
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

  const ccs = networkCodes(q.get("cc"), lat, lon);

  try {
    // the nearest station of the archive is looked for at the same time as the forecast (optional: never fails the answer)
    const [fc, cands] = await Promise.all([
      call(`${BASE}/forecast.json?key=${encodeURIComponent(key)}&q=${point}&days=${days}&aqi=no&alerts=no`),
      ccs.length ? nearestStations(ccs, lat, lon).catch(() => [] as (Station & { km: number })[]) : Promise.resolve([] as (Station & { km: number })[]),
    ]);
    const loc = fc.location || {};
    let hours: Hour[] = [];
    const obsP = cands.length ? firstStationWithObs(cands) : Promise.resolve(null);

    // the past days: "dt" is the LOCAL date of the place (from the answer above)
    const localDate = String(loc.localtime || "").slice(0, 10);
    if (past > 0 && /^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
      const base = Date.parse(`${localDate}T12:00:00Z`);
      const dts = Array.from({ length: past }, (_, k) => new Date(base - (past - k) * 86400000).toISOString().slice(0, 10));
      const got = await Promise.all(
        dts.map((dt) =>
          call(`${BASE}/history.json?key=${encodeURIComponent(key)}&q=${point}&dt=${dt}`).catch((e) => {
            console.warn("[weather] history", dt, e instanceof Error ? e.message : e); // the past is optional, but not silent any more
            return null;
          }),
        ),
      );
      for (const h of got) hours = hours.concat(rows(h && h.forecast && h.forecast.forecastday && h.forecast.forecastday[0]));
    }
    for (const day of (fc.forecast && fc.forecast.forecastday) || []) hours = hours.concat(rows(day));
    hours.sort((a, b) => a.e - b.e);
    let pastInfo: { station: string; name: string; km: number; n: number } | null = null;
    const got = await obsP;
    const fill = got ? pastBefore(hours, got.obs, Math.floor(Date.now() / 1000)) : [];
    if (got && fill.length) {
      hours = fill.concat(hours);
      pastInfo = { station: got.station.id, name: got.station.name, km: Math.round(got.station.km), n: fill.length };
    }
    if (hours.length < 12) return json({ error: "weather_no_data" }, 502);

    return json(
      { source: "weatherapi", name: String(loc.name || ""), region: String(loc.region || ""), country: String(loc.country || ""), tz: String(loc.tz_id || ""), hours, ...(pastInfo ? { past: pastInfo } : {}) },
      200,
      "public, s-maxage=900, stale-while-revalidate=900",
    );
  } catch (e) {
    // quota used up, bad key, timeout ...: the app falls back to its second source
    console.warn("[weather]", e instanceof Error ? e.message : e);
    return json({ error: "weather_unavailable" }, 502);
  }
}
