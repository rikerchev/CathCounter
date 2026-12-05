// v6.001 — the interactive MAP OF THE BOXES of a water body.
//
// The owner of the water body (or the administrator) draws the map once: a picture of the
// water (the scheme image of the water body, if there is one) with a round number on the
// place of every box. The map is then shown
//  - in the reservation of a box (the user picks / sees his box on the map);
//  - in "Състезание в реално време" (the boxes drawn for every participant, the catch).
//
// Stored on WaterBody.box_map (TEXT, JSON):  {"v":1,"ratio":1.6,"pins":[{"label":"5","x":0.31,"y":0.62}]}
//   x, y  - the place of the box as a part of the width / height of the picture (0..1), so the map
//           looks the same on every screen;
//   ratio - width / height of the picture the pins were placed on.
// `label` is the label of the box as it is stored on the reservation (SectorReservation.sector_number:
// "5", or "А-1" when the water has named sectors) - see src/lib/sectorLabels.js. A competition keeps the
// sector and the box apart (assigned_sector "А", assigned_box "1"), so findPin() tries both spellings.

export const DEFAULT_RATIO = 1.6;

export function emptyBoxMap() {
  return { v: 1, ratio: DEFAULT_RATIO, pins: [] };
}

const clamp01 = (n) => Math.min(1, Math.max(0, n));

export function parseBoxMap(json) {
  if (!json) return null;
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.pins)) return null;
    const seen = new Set();
    const pins = [];
    for (const p of raw.pins) {
      if (!p || typeof p !== "object") continue;
      const label = String(p.label ?? "").trim();
      const x = Number(p.x);
      const y = Number(p.y);
      if (!label || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      const key = normLabel(label);
      if (seen.has(key)) continue;
      seen.add(key);
      pins.push({ label, x: clamp01(x), y: clamp01(y) });
    }
    if (pins.length === 0) return null;
    const ratio = Number(raw.ratio);
    return { v: 1, ratio: Number.isFinite(ratio) && ratio > 0.2 && ratio < 6 ? ratio : DEFAULT_RATIO, pins };
  } catch {
    return null;
  }
}

export function stringifyBoxMap(map) {
  if (!map || !Array.isArray(map.pins) || map.pins.length === 0) return "";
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
