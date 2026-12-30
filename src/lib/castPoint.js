// v7.060 - the place where the bait landed ("мястото на хвърляне"), marked on the map: catch.cast_lat / cast_lng.
// A session sets it once per spot and it is written into all the catches of that spot (SessionTackleDialog); the map of
// a catch shows it with a line from the angler's own position (catch.latitude / longitude).

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
const num = (v) => (v === "" || v == null ? NaN : Number(v));
const ok = (p) => p && Number.isFinite(num(p.lat)) && Number.isFinite(num(p.lng));

/** straight-line distance in metres between two { lat, lng } points */
export function distanceMeters(a, b) {
  if (!ok(a) || !ok(b)) return null;
  const la1 = rad(num(a.lat)), la2 = rad(num(b.lat));
  const dLa = la2 - la1, dLo = rad(num(b.lng) - num(a.lng));
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** { lat, lng } -> "lat,lng" (6 decimals, ~10 cm) or "" */
export function castToString(lat, lng) {
  if (!ok({ lat, lng })) return "";
  return `${num(lat).toFixed(6)},${num(lng).toFixed(6)}`;
}

/** "lat,lng" -> { lat, lng } or null */
export function parseCast(s) {
  if (typeof s !== "string") return null;
  const m = s.split(",");
  if (m.length !== 2) return null;
  const p = { lat: Number(m[0]), lng: Number(m[1]) };
  return ok(p) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? p : null;
}

function pointOf(c, latKey, lngKey) {
  const p = { lat: c && c[latKey], lng: c && c[lngKey] };
  return c && c[latKey] != null && c[lngKey] != null && ok(p) ? { lat: num(p.lat), lng: num(p.lng) } : null;
}

/** the cast point of a catch as { lat, lng } or null */
export function castOf(c) {
  return pointOf(c, "cast_lat", "cast_lng");
}

/** v7.062 - the place the angler marked as his own on the map (stand_lat / stand_lng): the GPS is often 5-10 m off */
export function standOf(c) {
  return pointOf(c, "stand_lat", "stand_lng");
}

/** where the angler stood: the marked place when there is one, otherwise the GPS of the catch */
export function originOf(c) {
  return standOf(c) || pointOf(c, "latitude", "longitude");
}

/** the places the angler stood on (the GPS of the catches), without near duplicates (~10 m) */
export function anglerPoints(catches) {
  const seen = new Set();
  const out = [];
  for (const c of catches || []) {
    const p = { lat: c && c.latitude, lng: c && c.longitude };
    if (c && c.latitude != null && c.longitude != null && ok(p)) {
      const key = `${num(p.lat).toFixed(4)},${num(p.lng).toFixed(4)}`;
      if (!seen.has(key)) { seen.add(key); out.push({ lat: num(p.lat), lng: num(p.lng) }); }
    }
  }
  return out;
}

/** the point of `points` nearest to `p` (null when there is none) */
export function nearestPoint(points, p) {
  let best = null, bestD = Infinity;
  for (const q of points || []) {
    const d = distanceMeters(q, p);
    if (d != null && d < bestD) { best = q; bestD = d; }
  }
  return best;
}

/** moves a { lat, lng } point by metres to the north / east (for the fine adjustment of a marked place) */
export function moveMeters(p, northM, eastM) {
  if (!ok(p)) return null;
  const lat = num(p.lat), lng = num(p.lng);
  const dLat = (northM || 0) / 111320;
  const dLng = (eastM || 0) / (111320 * Math.max(0.01, Math.cos(rad(lat))));
  return { lat: lat + dLat, lng: lng + dLng };
}

/** 52 -> "52 m", 1530 -> "1.53 km" */
export function formatMeters(m) {
  if (m == null || !Number.isFinite(m)) return "";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
}
