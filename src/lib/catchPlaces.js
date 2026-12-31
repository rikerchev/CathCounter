// v3.119 — turns the raw `location` strings of catches (what Nominatim
// returned at the time, or bare coordinates when the catch was logged
// offline) into PLACES a person can recognise, and groups them by water body.
//
// Why: the location filter in Statistics used to list every distinct raw
// string — "Виадукт Писанец — Писанец", "Писанец — Ветово", "43.123456,
// 26.123456" — so one real fishing place showed up as many unrelated entries,
// some of them meaningless numbers.
//
// A catch is assigned to a place like this (v3.120 — grouping is around the
// NAME OF THE WATER BODY, never the nearest settlement: a big state-owned
// reservoir touches many villages, but the fishing happened at the reservoir):
//   1. the catch carries `water_name` = its GROUP (v3.127: a named standing
//      water — язовир, езеро, рибарник, гьол — if one is mapped near the spot,
//      else the nearest settlement; rivers are never groups); looked up from OpenStreetMap by
//      locationNames.js once online — works for ANY mapped water body,
//      registered/approved in the app or not) → the place is that water;
//   2. no water_name but coordinates: an unresolved catch within
//      SAME_WATER_RADIUS_M of a catch that has one joins it; else an approved
//      app water body within WATER_BODY_RADIUS_M; else nearby catches
//      (single-linkage, CLUSTER_RADIUS_M) form one place named after the most
//      frequent label (v3.126: whole label, e.g. "река — село", and bounded
//      clusters — a river is never a group);
//   3. no coordinates: a label that mentions an already known place joins it,
//      else the label is a place of its own;
//   4. no coordinates and no label → no place (only shows under "all").
// Water names are compared without type words/quotes ("Язовир „Ветово"",
// "яз. Ветово" and "Ветово" are the same place), and an approved app water
// body with the same name donates its official spelling.
//
// Every place has "spots" — the distinct original labels inside it — so the
// picker can show "Ветово ▸ Виадукт Писанец / Писанец" as expandable
// sub-locations. Raw coordinates are NEVER used as a displayed name: an
// unresolved spot is shown as `unnamedSpot` (supplied by the caller, i18n).

import { distanceMeters } from "@/lib/geolocation";

export const WATER_BODY_RADIUS_M = 1500;
export const SAME_WATER_RADIUS_M = 300;
export const CLUSTER_RADIUS_M = 1000;

const COORD_LABEL_RE = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

/** True when a location string is just "lat, lng" (written while offline). */
export function isCoordinateLabel(value) {
  return typeof value === "string" && COORD_LABEL_RE.test(value);
}

function parseCoordinateLabel(value) {
  const m = typeof value === "string" ? value.match(COORD_LABEL_RE) : null;
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  return isValidCoord(lat, lng) ? { lat, lng } : null;
}

function isValidCoord(lat, lng) {
  return (
    Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/** Coordinates of a catch: its own fields first, else a coordinate label. */
export function catchCoords(c) {
  const lat = typeof c.latitude === "number" ? c.latitude : parseFloat(c.latitude);
  const lng = typeof c.longitude === "number" ? c.longitude : parseFloat(c.longitude);
  if (isValidCoord(lat, lng)) return { lat, lng };
  return parseCoordinateLabel(c.location);
}

/** The human-readable label of a catch, or "" if it only has coordinates. */
export function catchLabel(c) {
  const loc = typeof c.location === "string" ? c.location.trim() : "";
  return loc && !isCoordinateLabel(loc) ? loc : "";
}

const norm = (s) => String(s || "").trim().toLocaleLowerCase();
const segmentsOf = (label) =>
  String(label).split("—").map((s) => s.trim()).filter(Boolean);

const WATER_TYPE_WORDS = new Set([
  "язовир", "яз", "яз.", "микроязовир", "езеро", "река", "р.", "канал", "бент", "водоем", "дига", "залив",
  "lake", "reservoir", "river", "dam", "canal", "pond", "lac", "see", "lago", "jezero", "tó", "озеро", "водохранилище",
]);

/** Comparable form of a water name: no quotes, no type words, lower case. */
export function normalizeWaterName(name) {
  const cleaned = String(name || "")
    .replace(/[„“”"«»'`‘’()]/g, " ")
    .replace(/[,;:]/g, " ")
    .trim()
    .toLocaleLowerCase();
  const words = cleaned.split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !WATER_TYPE_WORDS.has(w));
  return (kept.length ? kept : words).join(" ");
}

// v3.132 — names of RIVERS the lookups have come across (OpenStreetMap said
// "this is a river"), kept in localStorage by locationNames.js. Catches saved
// by v3.120–v3.125 still carry such a river as `water_name` (back then rivers
// were groups); until the catch is re-resolved (needs the lookup service) it
// must neither be grouped by it nor pull its neighbours into a "river" group.
export const KNOWN_RIVERS_KEY = "knownRiverNames";
const RIVER_PREFIX_RE = /^\s*(?:река|р\.|river)\s/i;
// v3.139 — rivers that are known from the start (checked against OpenStreetMap:
// waterway=river). A river is never a place to group by or to show as a
// sub-location; the learned list below grows from the lookups.
const SEED_RIVERS = [
  "Бели Лом", "Черни Лом", "Русенски Лом", "Дунав", "Янтра", "Искър", "Осъм",
  "Огоста", "Марица", "Тунджа", "Арда", "Струма", "Места", "Камчия", "Росица",
];

export function readKnownRiverNames() {
  const set = new Set(SEED_RIVERS.map((r) => normalizeWaterName(r)));
  try {
    const parsed = JSON.parse(localStorage.getItem(KNOWN_RIVERS_KEY) || "[]");
    if (Array.isArray(parsed)) for (const x of parsed) if (typeof x === "string") set.add(x);
  } catch { /* ignore */ }
  return set;
}

export function rememberRiverName(name) {
  const nk = normalizeWaterName(name);
  if (!nk) return;
  try {
    const set = readKnownRiverNames();
    if (set.has(nk)) return;
    set.add(nk);
    localStorage.setItem(KNOWN_RIVERS_KEY, JSON.stringify([...set]));
  } catch { /* ignore */ }
}

// v3.138 — a sub-location that is just one word-group ("Бели Лом", a river
// label left by older versions) says nothing on its own under the place it is
// listed in; when it does not mention the place, the place is appended:
// "Бели Лом" under "Писанец" → "Бели Лом — Писанец". Display only — the
// filter still uses the original label.
function spotDisplayName(label, placeName, rivers) {
  const l = norm(label);
  const p = norm(placeName);
  if (!l || !p) return label;
  // v3.139 — a river is not a sub-location: "Бели Лом" → the place itself,
  // "Бели Лом — Писанец" → "Писанец"
  const segs = segmentsOf(label);
  const kept = segs.filter((x) => !rivers.has(normalizeWaterName(x)));
  if (kept.length < segs.length) return kept.length ? kept.join(" — ") : placeName;
  if (label.includes("—")) return label;
  if (l.includes(p) || p.includes(l)) return label;
  return `${label} — ${placeName}`;
}

// v7.065 - the settlement written at the end of a label ("мостче — Костанденец" → "Костанденец"); rivers do not count.
function labelSettlement(c, rivers) {
  const segs = segmentsOf(catchLabel(c));
  if (segs.length < 2) return "";
  const last = segs[segs.length - 1];
  return rivers.has(normalizeWaterName(last)) ? "" : last;
}

function nearestWaterBody(coords, waterBodies) {
  let best = null;
  let bestDist = Infinity;
  for (const wb of waterBodies) {
    const d = distanceMeters(coords.lat, coords.lng, wb.lat, wb.lng);
    if (d < bestDist) { bestDist = d; best = wb; }
  }
  return best && bestDist <= WATER_BODY_RADIUS_M ? best : null;
}

// v3.126 — the most frequent whole label (ties: the first seen).
function dominantLabel(labels) {
  const counts = new Map();
  for (const label of labels) {
    const k = norm(label);
    const cur = counts.get(k);
    if (cur) cur.n += 1; else counts.set(k, { n: 1, text: label });
  }
  let best = null;
  for (const v of counts.values()) if (!best || v.n > best.n) best = v;
  return best ? best.text : "";
}

/**
 * @param catches      array of catch records
 * @param waterBodies  [{ id, name, lat, lng }] (approved ones with coordinates)
 * @param unnamed      { place: string, spot: string } fallback display names
 * @param opts         v7.065 - { settlementOf(coords) -> nearest settlement name | "" } (the spot answers kept by locationNames.js)
 * @returns {{
 *   places: Array<{ key, name, count, spots: Array<{ key, name, count }> }>,
 *   placeKeyOf: (c) => string,
 *   matches: (c, filterValue) => boolean,
 *   labelFor: (c) => string,
 * }}
 */
export function buildPlaceIndex(catches, waterBodies = [], unnamed = {}, opts = {}) {
  const unnamedPlace = unnamed.place || "—";
  const unnamedSpot = unnamed.spot || "—";
  const wbs = (waterBodies || []).filter((w) => isValidCoord(w.lat, w.lng));
  const knownRivers = readKnownRiverNames();
  // a stale river group name (see readKnownRiverNames) counts as "no water_name"
  const isRiverName = (wn) => RIVER_PREFIX_RE.test(wn) || knownRivers.has(normalizeWaterName(wn));

  // catch id → { placeKey, spotKey }
  const assignment = new Map();
  const placeInfo = new Map(); // placeKey → { name, spots: Map(spotKey → {name,count}), count }

  const ensurePlace = (key, name) => {
    let p = placeInfo.get(key);
    if (!p) { p = { key, name, count: 0, spots: new Map() }; placeInfo.set(key, p); }
    return p;
  };
  const addToPlace = (c, placeKey, placeName) => {
    const label = catchLabel(c);
    const spotKey = label || "";
    const p = ensurePlace(placeKey, placeName);
    p.count += 1;
    const co = catchCoords(c); // v7.054 — one point per ~110 m, for "near me"
    if (co) { if (!p.pts) p.pts = new Map(); p.pts.set(`${co.lat.toFixed(3)},${co.lng.toFixed(3)}`, co); }
    const s = p.spots.get(spotKey);
    if (s) s.count += 1; else p.spots.set(spotKey, { key: spotKey, name: label ? spotDisplayName(label, placeName, knownRivers) : unnamedSpot, count: 1 });
    assignment.set(c, { placeKey, spotKey });
  };

  // --- 1. the water body's own name -------------------------------------
  // Official spellings from approved app water bodies.
  const officialByNorm = new Map();
  for (const wb of wbs) officialByNorm.set(normalizeWaterName(wb.name), wb.name);

  // Water groups: normalized name → { names: Map(name → n), items: [catch] }
  const waterGroups = new Map();
  const resolvedSpots = new Map(); // ~110 m grid → water key (for step 2)
  const withCoords = [];
  const withoutCoords = [];
  const unresolved = [];
  for (const c of catches) {
    let wn = typeof c.water_name === "string" ? c.water_name.trim() : "";
    if (wn && isRiverName(wn)) wn = "";
    const coords = catchCoords(c);
    if (wn) {
      const nk = normalizeWaterName(wn);
      let g = waterGroups.get(nk);
      if (!g) { g = { names: new Map(), items: [] }; waterGroups.set(nk, g); }
      g.names.set(wn, (g.names.get(wn) || 0) + 1);
      g.items.push(c);
      if (coords) resolvedSpots.set(`${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}`, { nk, coords });
    } else if (coords) {
      unresolved.push({ c, coords });
    } else {
      withoutCoords.push(c);
    }
  }
  const waterKey = (nk) => `w:${nk}`;
  const displayOfWater = (nk) => {
    if (officialByNorm.has(nk)) return officialByNorm.get(nk);
    const g = waterGroups.get(nk);
    let best = ""; let bestN = -1;
    for (const [name, n] of g.names) if (n > bestN) { best = name; bestN = n; }
    return best;
  };
  for (const [nk, g] of waterGroups) {
    for (const c of g.items) addToPlace(c, waterKey(nk), displayOfWater(nk));
  }

  // --- 1b. coordinates only: join a nearby already-named water, else an
  //         approved app water body, else fall through to clustering -------
  const resolvedList = [...resolvedSpots.values()];
  for (const item of unresolved) {
    const { c, coords } = item;
    let joined = null; let bestD = SAME_WATER_RADIUS_M;
    for (const r of resolvedList) {
      const d = distanceMeters(coords.lat, coords.lng, r.coords.lat, r.coords.lng);
      if (d <= bestD) { bestD = d; joined = r.nk; }
    }
    if (joined) { addToPlace(c, waterKey(joined), displayOfWater(joined)); continue; }
    const wb = nearestWaterBody(coords, wbs);
    if (wb) {
      const nk = normalizeWaterName(wb.name);
      addToPlace(c, waterKey(nk), waterGroups.has(nk) ? displayOfWater(nk) : wb.name);
      continue;
    }
    withCoords.push(item);
  }

  // --- 2. remaining coordinates → proximity clusters ------------------------
  // v3.126 — these are the catches with no standing water around them (typically
  // river fishing). They must NOT chain into one long strip along a river, so
  // clusters are "leader" clusters: a catch joins the first cluster whose first
  // catch is within CLUSTER_RADIUS_M, else it starts a new one (diameter stays
  // bounded). A cluster is named after its most frequent FULL label, e.g.
  // "Бели лом — Дряново" (river + settlement), never after the river alone.
  const leaders = [];
  for (const item of withCoords) {
    let home = null;
    for (const cl of leaders) {
      const a = cl.items[0].coords;
      if (distanceMeters(a.lat, a.lng, item.coords.lat, item.coords.lng) <= CLUSTER_RADIUS_M) { home = cl; break; }
    }
    if (home) home.items.push(item); else leaders.push({ items: [item] });
  }
  const usedNames = new Map(); // normalized name → how many places already use it
  let unnamedCounter = 0;
  for (const { items } of leaders) {
    const name = dominantLabel(
      items.map((x) => segmentsOf(catchLabel(x.c)).filter((seg) => !knownRivers.has(normalizeWaterName(seg))).join(" — ")).filter(Boolean)
    );
    let displayName = name;
    if (!displayName) {
      unnamedCounter += 1;
      displayName = unnamedCounter === 1 ? unnamedPlace : `${unnamedPlace} ${unnamedCounter}`;
    }
    const nk = norm(displayName);
    const seen = usedNames.get(nk) || 0;
    usedNames.set(nk, seen + 1);
    const key = `c:${nk}${seen ? `#${seen}` : ""}`;
    for (const x of items) addToPlace(x.c, key, displayName);
  }

  // --- 3/4. no coordinates ----------------------------------------------
  const knownByName = new Map(); // normalized place name → placeKey
  for (const p of placeInfo.values()) knownByName.set(norm(p.name), p.key);
  for (const c of withoutCoords) {
    const label = catchLabel(c);
    if (!label) { assignment.set(c, { placeKey: "", spotKey: "" }); continue; }
    const segs = segmentsOf(label);
    const hit = segs
      .map((s) => {
        const wk = waterKey(normalizeWaterName(s));
        return placeInfo.has(wk) ? wk : knownByName.get(norm(s));
      })
      .find(Boolean);
    if (hit) { addToPlace(c, hit, placeInfo.get(hit).name); continue; }
    addToPlace(c, `l:${norm(label)}`, label);
  }

  // --- v7.065: the SETTLEMENT of every place ("Костанденец"), so the water bodies, bridges and spots around one
  // settlement can be found and chosen together. The settlement of a catch is the nearest settlement OpenStreetMap
  // gave for its spot (opts.settlementOf), else the last part of its label ("мостче — Костанденец"). A place
  // takes the settlement most of its catches have; a place that is itself named like a settlement belongs to it.
  const settlementOf = typeof opts.settlementOf === "function" ? opts.settlementOf : null;
  const votes = new Map(); // placeKey → Map(norm name → { n, text })
  for (const [c, a] of assignment) {
    if (!a || !a.placeKey) continue;
    let name = "";
    const co = catchCoords(c);
    if (settlementOf && co) { try { name = String(settlementOf(co) || "").trim(); } catch { name = ""; } }
    if (!name) name = labelSettlement(c, knownRivers);
    if (!name) continue;
    let m = votes.get(a.placeKey);
    if (!m) { m = new Map(); votes.set(a.placeKey, m); }
    const k = norm(name);
    const cur = m.get(k);
    if (cur) cur.n += 1; else m.set(k, { n: 1, text: name });
  }
  const areaOfPlace = new Map(); // placeKey → { key, name }
  const areaNames = new Map(); // norm → display text (the most voted spelling)
  for (const [pk, m] of votes) {
    let best = null;
    for (const [k, v] of m) if (!best || v.n > best.n) best = { key: k, name: v.text, n: v.n };
    if (best) { areaOfPlace.set(pk, { key: best.key, name: best.name }); if (!areaNames.has(best.key)) areaNames.set(best.key, best.name); }
  }
  for (const p of placeInfo.values()) { // a place named like a settlement IS that settlement
    const own = norm(p.name);
    if (areaNames.has(own)) areaOfPlace.set(p.key, { key: own, name: areaNames.get(own) });
  }
  const placesOfArea = new Map(); // area key → [placeKey]
  for (const [pk, a] of areaOfPlace) {
    const list = placesOfArea.get(a.key) || [];
    list.push(pk);
    placesOfArea.set(a.key, list);
  }
  const groupedArea = (pk) => { const a = areaOfPlace.get(pk); return a && (placesOfArea.get(a.key) || []).length >= 2 ? a : null; };

  const places = [...placeInfo.values()]
    .map((p) => {
      const area = areaOfPlace.get(p.key) || null;
      return {
        key: p.key,
        name: p.name,
        count: p.count,
        pts: p.pts ? [...p.pts.values()] : [],
        spots: [...p.spots.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
        areaKey: area ? area.key : "",
        areaName: area ? area.name : "",
        areaGrouped: !!groupedArea(p.key),
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  // top level of the picker: a settlement with 2+ places is one entry that opens into its places; the rest stay single
  const areas = [];
  const items = [];
  const doneAreas = new Set();
  for (const place of places) {
    if (!place.areaGrouped) { items.push({ type: "place", key: place.key, count: place.count, name: place.name, place }); continue; }
    if (doneAreas.has(place.areaKey)) continue;
    doneAreas.add(place.areaKey);
    const inside = places.filter((x) => x.areaGrouped && x.areaKey === place.areaKey);
    const area = { key: place.areaKey, name: place.areaName, count: inside.reduce((s, x) => s + x.count, 0), places: inside, pts: inside.flatMap((x) => x.pts) };
    areas.push(area);
    items.push({ type: "area", key: `a:${area.key}`, count: area.count, name: area.name, area });
  }
  items.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const areaKeyOfPlace = new Map(places.filter((x) => x.areaGrouped).map((x) => [x.key, x.areaKey]));

  const placeKeyOf = (c) => assignment.get(c)?.placeKey || "";
  const spotKeyOf = (c) => assignment.get(c)?.spotKey || "";
  const labelFor = (c) => {
    const a = assignment.get(c);
    return a && a.placeKey ? placeInfo.get(a.placeKey).name : "";
  };

  // v7.054 — catches that belong to no place (no coordinates and no label)
  let unplacedCount = 0;
  for (const c of catches) if (!placeKeyOf(c)) unplacedCount += 1;

  // filter value: "" (all) | "p:<placeKey>" | "s:<placeKey>::<spotKey>" | "n:" (no place)
  const matches = (c, filterValue) => {
    if (!filterValue) return true;
    const a = assignment.get(c);
    if (filterValue === NO_PLACE_FILTER) return !a || !a.placeKey;
    if (!a || !a.placeKey) return false;
    if (filterValue.startsWith("a:")) return areaKeyOfPlace.get(a.placeKey) === filterValue.slice(2);
    if (filterValue.startsWith("p:")) return a.placeKey === filterValue.slice(2);
    if (filterValue.startsWith("s:")) {
      const rest = filterValue.slice(2);
      const idx = rest.indexOf("::");
      return a.placeKey === rest.slice(0, idx) && a.spotKey === rest.slice(idx + 2);
    }
    return false;
  };

  return { places, areas, items, placeKeyOf, spotKeyOf, labelFor, matches, unplacedCount };
}

export const NO_PLACE_FILTER = "n:";
export const placeFilterValue = (placeKey) => `p:${placeKey}`;
export const areaFilterValue = (areaKey) => `a:${areaKey}`;
export const spotFilterValue = (placeKey, spotKey) => `s:${placeKey}::${spotKey}`;

/**
 * v7.054 — the one sub-location of a place that has only one, when its name adds
 * something to the place name ("Рибарник с яхта" → "мостче — Костанденец"); else "".
 * Without it the sub-location would stay hidden: the arrow only shows for 2+.
 */
export function singleSpotName(place) {
  if (!place || place.spots.length !== 1) return "";
  const s = place.spots[0];
  if (!s.key || !s.name) return "";
  return norm(s.name) === norm(place.name) ? "" : s.name;
}

/**
 * v7.054 — text search in the place picker: the sub-locations of `place` that
 * match `query` (all of them when the place name itself matches), or null when
 * neither the place nor any of its sub-locations match. Case-insensitive.
 */
export function searchPlace(place, query) {
  const q = norm(query);
  if (!q) return place.spots;
  if (norm(place.name).includes(q)) return place.spots;
  if (place.areaName && norm(place.areaName).includes(q)) return place.spots; // v7.065 - "Костанденец" finds the places around it
  const hit = place.spots.filter((s) => norm(s.name).includes(q) || norm(s.key).includes(q));
  return hit.length ? hit : null;
}

/** v7.054 — "near me": places with a catch spot within `radiusM` of the point, nearest first. */
export function placesNear(places, lat, lng, radiusM = 5000) {
  const out = [];
  for (const place of places) {
    let best = Infinity;
    for (const p of place.pts || []) {
      const d = distanceMeters(lat, lng, p.lat, p.lng);
      if (d < best) best = d;
    }
    if (best <= radiusM) out.push({ place, distance: best });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/** Display text for the current filter value (used on the trigger button). */
export function describeFilter(index, filterValue) {
  if (!filterValue) return "";
  if (filterValue.startsWith("p:")) {
    return index.places.find((p) => p.key === filterValue.slice(2))?.name || "";
  }
  if (filterValue.startsWith("a:")) {
    return (index.areas || []).find((a) => a.key === filterValue.slice(2))?.name || "";
  }
  if (filterValue.startsWith("s:")) {
    const rest = filterValue.slice(2);
    const idx = rest.indexOf("::");
    const place = index.places.find((p) => p.key === rest.slice(0, idx));
    const spot = place?.spots.find((s) => s.key === rest.slice(idx + 2));
    return place && spot ? `${place.name} ▸ ${spot.name}` : "";
  }
  return "";
}
