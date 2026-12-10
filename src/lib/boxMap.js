// v6.001 — the interactive MAP OF THE BOXES of a water body.
//
// The owner of the water body (or the administrator) draws the map once: a picture of the
// water (the scheme image of the water body, if there is one) with a round number on the
// place of every box. The map is then shown
//  - in the reservation of a box (the user picks / sees his box on the map);
//  - in "Състезание в реално време" (the boxes drawn for every participant, the catch).
//
// Stored on WaterBody.box_map (TEXT, JSON). Two shapes are read:
//  v2 (v6.002, the real map of OpenStreetMap):
//     {"v":2,"center":{"lat":42.1,"lng":24.7},"zoom":17,"pins":[{"label":"5","lat":42.1002,"lng":24.7001}]}
//  v1 (6.001, a picture with the pins on it; only read, it is replaced when the owner draws the map again):
//     {"v":1,"ratio":1.6,"pins":[{"label":"5","x":0.31,"y":0.62}]}   (x, y = part of the width / height, 0..1)
// `label` is the label of the box as it is stored on the reservation (SectorReservation.sector_number:
// "5", or "А-1" when the water has named sectors) - see src/lib/sectorLabels.js. A competition keeps the
// sector and the box apart (assigned_sector "А", assigned_box "1"), so findPin() tries both spellings.

export const DEFAULT_RATIO = 1.6;

export function emptyBoxMap() {
  return { v: 1, ratio: DEFAULT_RATIO, pins: [] };
}

const clamp01 = (n) => Math.min(1, Math.max(0, n));

export const isGeoMap = (map) => !!map && map.v === 2;

export function parseBoxMap(json) {
  if (!json) return null;
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.pins)) return null;
    const geo = raw.v === 2;
    const seen = new Set();
    const pins = [];
    for (const p of raw.pins) {
      if (!p || typeof p !== "object") continue;
      const label = String(p.label ?? "").trim();
      if (!label) continue;
      const key = normLabel(label);
      if (seen.has(key)) continue;
      if (geo) {
        const lat = Number(p.lat);
        const lng = Number(p.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
        pins.push({ label, lat, lng });
      } else {
        const x = Number(p.x);
        const y = Number(p.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        pins.push({ label, x: clamp01(x), y: clamp01(y) });
      }
      seen.add(key);
    }
    if (pins.length === 0) return null;
    if (geo) {
      const lat = Number(raw.center?.lat);
      const lng = Number(raw.center?.lng);
      const z = Number(raw.zoom);
      return {
        v: 2,
        center: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : { lat: pins[0].lat, lng: pins[0].lng },
        zoom: Number.isFinite(z) ? Math.min(22, Math.max(1, Math.round(z))) : 17,
        pins,
      };
    }
    const ratio = Number(raw.ratio);
    return { v: 1, ratio: Number.isFinite(ratio) && ratio > 0.2 && ratio < 6 ? ratio : DEFAULT_RATIO, pins };
  } catch {
    return null;
  }
}

const r5 = (n) => Math.round(Number(n) * 1e6) / 1e6;

export function stringifyBoxMap(map) {
  if (!map || !Array.isArray(map.pins) || map.pins.length === 0) return "";
  if (map.v === 2) {
    const pins = map.pins
      .map((p) => ({ label: String(p.label ?? "").trim(), lat: r5(p.lat), lng: r5(p.lng) }))
      .filter((p) => p.label && Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (pins.length === 0) return "";
    const c = map.center && Number.isFinite(Number(map.center.lat)) && Number.isFinite(Number(map.center.lng)) ? { lat: r5(map.center.lat), lng: r5(map.center.lng) } : { lat: pins[0].lat, lng: pins[0].lng };
    const z = Number(map.zoom);
    return JSON.stringify({ v: 2, center: c, zoom: Number.isFinite(z) ? Math.min(22, Math.max(1, Math.round(z))) : 17, pins });
  }
  const pins = map.pins
    .map((p) => ({ label: String(p.label ?? "").trim(), x: Math.round(clamp01(Number(p.x)) * 10000) / 10000, y: Math.round(clamp01(Number(p.y)) * 10000) / 10000 }))
    .filter((p) => p.label && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pins.length === 0) return "";
  const ratio = Number(map.ratio);
  return JSON.stringify({ v: 1, ratio: Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 1000) / 1000 : DEFAULT_RATIO, pins });
}

// "А - 1", "а-1" and "А-1" are the same box
export function normLabel(s) {
  return String(s ?? "").replace(/\s+/g, "").toLowerCase();
}

// the pin of a box given as a (sector, box) pair of a competition, or as a single label
export function findPin(map, sector, box) {
  if (!map || !map.pins) return null;
  const b = String(box ?? "").trim();
  const sct = String(sector ?? "").trim();
  if (!b) return null;
  const wanted = [b];
  if (sct) wanted.unshift(`${sct}-${b}`, `${sct}${b}`);
  const keys = wanted.map(normLabel);
  for (const k of keys) {
    const hit = map.pins.find((p) => normLabel(p.label) === k);
    if (hit) return hit;
  }
  return null;
}

// v6.097 — the sectors of a league round may be regrouped / renamed for the competition (the box numbers never change), so the pin of "Б-4" is
// asked as "A-4": when there is no pin by sector and box, the ONE pin whose box part is the same number is taken (none when it is not unique).
export function findPinLoose(map, sector, box) {
  const hit = findPin(map, sector, box);
  if (hit || !map || !map.pins) return hit;
  const b = normLabel(box);
  if (!b) return null;
  const same = map.pins.filter((p) => { const l = normLabel(p.label); return l === b || l.endsWith(`-${b}`) || (l.length > b.length && l.endsWith(b) && !/\d/.test(l.charAt(l.length - b.length - 1))); });
  return same.length === 1 ? same[0] : null;
}

export function hasPin(map, label) {
  return !!findPin(map, "", label);
}

// "7" -> "8", "А-3" -> "А-4"; anything without a number at the end stays as it is
export function nextLabel(label) {
  const m = String(label ?? "").match(/^(.*?)(\d+)(\D*)$/);
  if (!m) return String(label ?? "");
  const n = String(Number(m[2]) + 1).padStart(m[2].length, "0");
  return `${m[1]}${n}${m[3]}`;
}

// places the labels that have no pin yet on a regular grid over the picture
export function autoLayout(map, labels) {
  const base = map ? { ...map, pins: [...map.pins] } : emptyBoxMap();
  const have = new Set(base.pins.map((p) => normLabel(p.label)));
  const todo = [];
  for (const l of labels || []) {
    const k = normLabel(l);
    if (!k || have.has(k)) continue;
    have.add(k);
    todo.push(String(l).trim());
  }
  if (todo.length === 0) return base;
  const ratio = base.ratio || DEFAULT_RATIO;
  const cols = Math.max(1, Math.min(todo.length, Math.round(Math.sqrt(todo.length * ratio))));
  const rows = Math.ceil(todo.length / cols);
  todo.forEach((label, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    base.pins.push({ label, x: clamp01((c + 0.5) / cols), y: clamp01((r + 0.5) / Math.max(rows, 1)) });
  });
  return base;
}

// the same on the real map: the labels without a pin go on a grid around the centre of the view
// (about 34 screen pixels apart at the zoom the map is shown at)
export function autoLayoutGeo(map, labels, view) {
  const center = view?.center || map?.center || { lat: 42.7, lng: 25.3 };
  const zoom = Number(view?.zoom ?? map?.zoom) || 17;
  const base = { v: 2, center, zoom, pins: map ? [...map.pins] : [] };
  const have = new Set(base.pins.map((p) => normLabel(p.label)));
  const todo = [];
  for (const l of labels || []) {
    const k = normLabel(l);
    if (!k || have.has(k)) continue;
    have.add(k);
    todo.push(String(l).trim());
  }
  if (todo.length === 0) return base;
  const degPerPx = 360 / (256 * Math.pow(2, zoom));
  const stepLng = degPerPx * 34;
  const stepLat = stepLng * Math.cos((center.lat * Math.PI) / 180);
  const cols = Math.max(1, Math.min(todo.length, 8));
  const rows = Math.ceil(todo.length / cols);
  todo.forEach((label, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    base.pins.push({
      label,
      lat: Math.max(-85, Math.min(85, center.lat - (r - (rows - 1) / 2) * stepLat)),
      lng: center.lng + (c - (cols - 1) / 2) * stepLng,
    });
  });
  return base;
}

// every label a water body can have boxes with: the last used layout, the opened periods, the competitions
export function suggestedLabels(waterBody, availabilities, groupsOf, parseConfig, competitions = []) {
  const out = [];
  const seen = new Set();
  const add = (l) => {
    const s = String(l ?? "").trim();
    const k = normLabel(s);
    if (s && !seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  };
  for (const g of parseConfig(waterBody?.default_sectors_config)) {
    for (const b of g.boxes || []) add(g.name ? `${g.name}-${b}` : b);
  }
  for (const a of availabilities || []) {
    if (a.water_body_id !== waterBody?.id) continue;
    for (const g of groupsOf(a)) for (const b of g.boxes || []) add(g.name ? `${g.name}-${b}` : b);
  }
  // the boxes of the competitions on this water: with several sectors the box is told by its sector too
  for (const c of competitions || []) {
    if (c.water_body_id !== waterBody?.id) continue;
    const groups = parseConfig(c.sectors_config);
    for (const g of groups) for (const b of g.boxes || []) add(groups.length > 1 && g.name ? `${g.name}-${b}` : b);
  }
  return out;
}
