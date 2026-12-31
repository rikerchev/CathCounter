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
import { groupCatchesIntoSessions } from "@/lib/sessions";
import { parseCatchDate } from "@/lib/dateUtils";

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

// v7.065/7.067 - the settlement written at the end of a label ("мостче — Костанденец" → "Костанденец"); rivers do not count.
// Only a second choice: the settlement OpenStreetMap gave for the spot (the device's spot answers) comes first.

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
  const addToPlace = (c, placeKey, placeName, spotOverride) => {
    const label = spotOverride ? spotOverride.key : catchLabel(c);
    const spotKey = label || "";
    const p = ensurePlace(placeKey, placeName);
    p.count += 1;
    const co = catchCoords(c); // v7.054 — one point per ~110 m, for "near me"
    if (co) { if (!p.pts) p.pts = new Map(); p.pts.set(`${co.lat.toFixed(3)},${co.lng.toFixed(3)}`, co); }
    const s = p.spots.get(spotKey);
    if (s) s.count += 1; else p.spots.set(spotKey, { key: spotKey, name: label ? (spotOverride ? spotOverride.name : spotDisplayName(label, placeName, knownRivers)) : unnamedSpot, count: 1 });
    assignment.set(c, { placeKey, spotKey });
  };

  const officialByNorm = new Map();
  for (const wb of wbs) officialByNorm.set(normalizeWaterName(wb.name), wb.name);
  const officialWaterName = (wn) => officialByNorm.get(normalizeWaterName(wn)) || wn;

  // --- 0. v7.068 - THE NEAREST SETTLEMENT FROM THE COORDINATES. A catch with a point is put under the settlement that is nearest to
  // that point (opts.settlementOf: the list of the settlements of Bulgaria, else the answer kept for the spot). The names written in
  // the label of the catch or on the map are NOT used for that. The water body (or the label) is only the sub-location inside it.
  // Catches without a point, or with no settlement near it, go on to the old rules below.
  const settlementOf = typeof opts.settlementOf === "function" ? opts.settlementOf : null;
  const aliasOf = typeof opts.aliasOf === "function" ? opts.aliasOf : null;
  const settlementPlaces = new Map(); // placeKey → { name, municipality }
  const rest = [];
  for (const c of catches) {
    let s = null;
    const co = catchCoords(c);
    if (settlementOf && co) {
      try { s = settlementOf(co); } catch { s = null; }
      if (typeof s === "string") s = s.trim() ? { key: `n${norm(s)}`, name: s.trim(), municipality: "" } : null;
    }
    if (!s || !s.key || !s.name) { rest.push(c); continue; }
    const placeKey = `t:${s.key}`;
    if (!settlementPlaces.has(placeKey)) settlementPlaces.set(placeKey, { name: s.name, municipality: s.municipality || "", cs: [] });
    settlementPlaces.get(placeKey).cs.push(c);
  }
  {
    // two different settlements with one name ("Николово") are told apart by their municipality
    const sameName = new Map();
    for (const v of settlementPlaces.values()) sameName.set(norm(v.name), (sameName.get(norm(v.name)) || 0) + 1);
    for (const [placeKey, v] of settlementPlaces) {
      const shown = sameName.get(norm(v.name)) > 1 && v.municipality ? `${v.name} (${v.municipality})` : v.name;
      for (const c of v.cs) {
        let wn = typeof c.water_name === "string" ? c.water_name.trim() : "";
        if (wn && (isRiverName(wn) || norm(wn) === norm(v.name))) wn = "";
        addToPlace(c, placeKey, shown, wn ? { key: normalizeWaterName(wn), name: officialWaterName(wn) } : undefined);
      }
    }
  }

  // --- 1. the water body's own name -------------------------------------
  // Official spellings from approved app water bodies.

  // Water groups: normalized name → { names: Map(name → n), items: [catch] }
  const waterGroups = new Map();
  const resolvedSpots = new Map(); // ~110 m grid → water key (for step 2)
  const withCoords = [];
  const withoutCoords = [];
  const unresolved = [];
  for (const c of rest) {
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

  // --- v7.068 - A CATCH WITHOUT A PLACE FOLLOWS ITS SESSION. A session is one fishing trip (catches less than 4 hours apart, the same
  // rule as in the Sessions page). A catch of the session that has no coordinates and no usable label (the GPS had no fix, a catch added
  // later by hand) has no place of its own; it belongs where the rest of its session is, so the catches of a place add up to the catches
  // of its sessions. A catch that has a place of its own is never moved.
  const sessionGroups = []; // [[catch]] per session, per angler
  {
    const byOwner = new Map();
    for (const c of catches) {
      let t = NaN;
      try { t = parseCatchDate(c).getTime(); } catch { t = NaN; }
      if (!Number.isFinite(t) || t <= 0) continue; // no date: not a part of any session
      const owner = c._community ? `c:${c.created_by_id || c.created_by || ""}` : "own";
      if (!byOwner.has(owner)) byOwner.set(owner, []);
      byOwner.get(owner).push(c);
    }
    for (const [owner, list] of byOwner) {
      for (const g of groupCatchesIntoSessions(list)) sessionGroups.push({ own: owner === "own", catches: g });
    }
  }
  for (const { catches: g } of sessionGroups) {
    const orphans = g.filter((c) => !assignment.get(c)?.placeKey);
    if (!orphans.length || orphans.length === g.length) continue;
    const tally = new Map();
    for (const c of g) { const k = assignment.get(c)?.placeKey; if (k) tally.set(k, (tally.get(k) || 0) + 1); }
    let home = ""; let best = 0;
    for (const [k, n] of tally) if (n > best) { home = k; best = n; }
    if (home) for (const c of orphans) addToPlace(c, home, placeInfo.get(home).name);
  }

  // --- the settlement of every place. v7.068 - it comes from the coordinates only (step 0): a place under a settlement IS that
  // settlement. The names written in labels are not used any more. The angler's own name for a place (opts.aliasOf, v7.067) puts
  // places under one group name, e.g. two settlements around one water body.
  const areaOfPlace = new Map(); // placeKey → { key, name }
  for (const p of placeInfo.values()) {
    if (settlementPlaces.has(p.key)) areaOfPlace.set(p.key, { key: p.key, name: p.name });
  }
  if (aliasOf) {
    for (const p of placeInfo.values()) {
      let al = "";
      try { al = String(aliasOf(p.key) || "").trim(); } catch { al = ""; }
      if (al) areaOfPlace.set(p.key, { key: `g:${norm(al)}`, name: al, own: true });
    }
  }
  { // one spelling per group name
    const spelled = new Map();
    for (const a of areaOfPlace.values()) if (a.own) { if (!spelled.has(a.key)) spelled.set(a.key, a.name); a.name = spelled.get(a.key); }
  }
  const placesOfArea = new Map(); // area key → [placeKey]
  for (const [pk, a] of areaOfPlace) {
    const list = placesOfArea.get(a.key) || [];
    list.push(pk);
    placesOfArea.set(a.key, list);
  }
  const groupedArea = (pk) => { const a = areaOfPlace.get(pk); return a && (placesOfArea.get(a.key) || []).length >= 2 ? a : null; };

  // v7.067 - a place that is alone in its settlement is NAMED after the settlement ("Костанденец"), the name of the
  // water or of the POI on the map ("Рибарник с яхта") stays under it (baseName); with the angler's own name always
  const displayName = (p) => {
    const a = areaOfPlace.get(p.key);
    if (!a || groupedArea(p.key)) return p.name;
    if (norm(a.name) === norm(p.name)) return p.name;
    if (!a.own && (norm(p.name).includes(norm(a.name)) || norm(a.name).includes(norm(p.name)))) return p.name; // "яз. Николово" in Николово
    return a.name;
  };
  const places = [...placeInfo.values()]
    .map((p) => {
      const area = areaOfPlace.get(p.key) || null;
      const shown = displayName(p);
      return {
        key: p.key,
        name: shown,
        baseName: shown !== p.name ? p.name : "",
        alias: !!(area && area.own),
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
    return a && a.placeKey ? (placeByKey.get(a.placeKey)?.name || placeInfo.get(a.placeKey).name) : "";
  };
  const placeByKey = new Map(places.map((x) => [x.key, x]));

  // v7.054 — catches that belong to no place (no coordinates and no label)
  let unplacedCount = 0;
  for (const c of catches) if (!placeKeyOf(c)) unplacedCount += 1;

  // v7.067 - when the unplaced catches were made (the dates help to recognise them)
  let unplacedFrom = ""; let unplacedTo = "";
  for (const c of catches) {
    if (placeKeyOf(c)) continue;
    const d = String(c.date || c.created_date || "").slice(0, 10);
    if (!d) continue;
    if (!unplacedFrom || d < unplacedFrom) unplacedFrom = d;
    if (!unplacedTo || d > unplacedTo) unplacedTo = d;
  }
  // v7.067 - where do the catches whose label (or water name) contains `query` belong? [{ placeKey, name, count }]
  const labelHits = (query) => {
    const q = norm(query);
    if (q.length < 2) return [];
    const by = new Map();
    for (const c of catches) {
      const text = `${norm(c.location)} ${norm(c.water_name)}`;
      if (!text.includes(q)) continue;
      const pk = placeKeyOf(c);
      const cur = by.get(pk) || { placeKey: pk, name: pk ? (placeByKey.get(pk)?.name || "") : "", count: 0 };
      cur.count += 1;
      by.set(pk, cur);
    }
    return [...by.values()].sort((a, b) => b.count - a.count);
  };

  // v7.068 - the check by sessions: for a filter value, the sessions (of the angler's own catches) that have catches in it, and
  // where the other catches of the session went. Only sessions that are NOT completely in the filter are listed.
  const sessionReport = (filterValue) => {
    if (!filterValue) return [];
    const out = [];
    const own = sessionGroups.filter((x) => x.own);
    own.forEach((x, i) => {
      const inside = x.catches.filter((c) => matches(c, filterValue));
      if (!inside.length || inside.length === x.catches.length) return;
      const elsewhere = new Map();
      for (const c of x.catches) {
        if (matches(c, filterValue)) continue;
        const pk = placeKeyOf(c);
        const nm = pk ? (placeByKey.get(pk)?.name || "") : "";
        elsewhere.set(nm, (elsewhere.get(nm) || 0) + 1);
      }
      const first = x.catches[0];
      out.push({
        number: i + 1,
        date: String(first.date || first.created_date || "").slice(0, 10),
        total: x.catches.length,
        inside: inside.length,
        elsewhere: [...elsewhere.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      });
    });
    return out;
  };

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

  return { places, areas, items, placeKeyOf, spotKeyOf, labelFor, matches, unplacedCount, unplacedFrom, unplacedTo, labelHits, sessionReport };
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
  if (place.baseName && norm(place.baseName).includes(q)) return place.spots; // v7.067 - and the name on the map still finds the place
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
