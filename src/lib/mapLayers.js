// v6.002 — the base layers of the maps of the boxes.
//
// "Карта" is OpenStreetMap (https://tile.openstreetmap.org) — used the way its tile policy asks: the
// attribution "© OpenStreetMap contributors" is always on the map, the tiles are not downloaded in advance
// and not kept offline (see public/sw.js, which leaves the tile requests to the browser's own cache).
//
// OpenStreetMap has no satellite pictures. "Сателит" and "Терен" are shown ONLY when a licensed tile source
// is configured at build time (Vercel → Environment Variables), so the app never uses imagery it has no
// right to use in an application with ads:
//   VITE_SATELLITE_TILE_URL, VITE_SATELLITE_ATTRIBUTION (HTML text of the credit required by the provider),
//   optional VITE_SATELLITE_MAX_ZOOM;   and the same three with TERRAIN instead of SATELLITE.
// The URL has the usual {z} {x} {y} placeholders. A layer without its attribution text is never shown.
export const OSM_LAYER = {
  id: "osm",
  labelKey: "bm.layerMap",
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  maxZoom: 19,
};

function fromEnv(id, labelKey, url, attribution, maxZoom) {
  const u = String(url || "").trim();
  const a = String(attribution || "").trim();
  if (!u || !a || !/\{z\}/.test(u) || !/\{x\}/.test(u) || !/\{y\}/.test(u)) return null;
  const mz = Number(maxZoom);
  return { id, labelKey, url: u, attribution: a, maxZoom: Number.isFinite(mz) && mz > 0 && mz <= 22 ? mz : 19 };
}

export function mapLayers(env) {
  const e = env || (typeof import.meta !== "undefined" && import.meta.env) || {};
  const layers = [OSM_LAYER];
  const sat = fromEnv("sat", "bm.layerSat", e.VITE_SATELLITE_TILE_URL, e.VITE_SATELLITE_ATTRIBUTION, e.VITE_SATELLITE_MAX_ZOOM);
  const terrain = fromEnv("terrain", "bm.layerTerrain", e.VITE_TERRAIN_TILE_URL, e.VITE_TERRAIN_ATTRIBUTION, e.VITE_TERRAIN_MAX_ZOOM);
  if (sat) layers.push(sat);
  if (terrain) layers.push(terrain);
  return layers;
}
