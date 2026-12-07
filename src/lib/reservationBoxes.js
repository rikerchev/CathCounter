// v6.063 — the boxes of a reservation period are drawn on the interactive map of the water body (the same map as
// "Състезание в реално време"). This module is the logic behind the editor in the dialog "Места" of the owner:
//
//  - a ROW of the form is a sector: { name, boxCount, boxes: [number of every box], orig: [the label the box had when the
//    dialog was opened, or null for a new box], pos: [{lat,lng} on the map, or null] }. `orig` and `pos` run parallel to `boxes`
//    (the other editors of the form only know name / boxCount / boxes; everything here keeps the three arrays in step);
//  - the LABEL of a box is what is stored on the reservation (SectorReservation.sector_number): "А-3" when the sector has a
//    name, "3" otherwise (see sectorLabels.js);
//  - comparing `orig` with the new label tells which boxes were renamed, and the old labels nobody has any more are the removed
//    boxes — the reservations of those must be moved to another box (or cancelled) before the change is saved.

import { parseSectorsConfig } from "./competitionSectors";
import { boxLabelsFor } from "./sectorLabels";
import { normLabel } from "./boxMap";

export const MOVE_NOTIFY_M = 8;

const trim = (s) => String(s ?? "").trim();
export const effLabel = (sectorName, box) => (sectorName ? `${sectorName}-${box}` : box);

const pad2 = (n) => String(n).padStart(2, "0");
export function localDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function todayLocal() {
  return localDay(new Date());
}

// ---- the rows of the form

export function emptyRow() {
  return { name: "", boxCount: "10", boxes: Array.from({ length: 10 }, (_, i) => String(i + 1)), orig: Array(10).fill(null), pos: Array(10).fill(null) };
}

// makes sure orig / pos exist and are as long as boxes (rows made by older code of the form, or by a count change)
export function fitRow(row) {
  const boxes = row.boxes || [];
  const orig = (row.orig || []).slice(0, boxes.length);
  const pos = (row.pos || []).slice(0, boxes.length);
  while (orig.length < boxes.length) orig.push(null);
  while (pos.length < boxes.length) pos.push(null);
  return { ...row, boxes, orig, pos };
}

// rows from groups [{name, boxes}] ; `markOrig`: the labels are the ones of an existing period (edit), `pinOf(label)` gives {lat,lng}|null
export function rowsFromGroups(groups, { markOrig = false, pinOf = null } = {}) {
  return (groups || []).map((g) => {
    const name = trim(g.name);
    const boxes = [...(g.boxes || [])];
    return {
      name: g.name || "",
      boxCount: String(boxes.length),
      boxes,
      orig: boxes.map((b, i) => (markOrig ? effLabel(name, trim(b) || String(i + 1)) : null)),
      pos: boxes.map((b, i) => (pinOf ? pinOf(effLabel(name, trim(b) || String(i + 1))) || null : null)),
    };
  });
}

// every box of the form with its label, as it will be after saving (a row without a name is dropped when other rows have names:
// the same rule as stringifySectorsConfig)
export function formBoxes(sectors) {
  const rows = sectors || [];
  const anyNamed = rows.some((r) => trim(r.name));
  const out = [];
  rows.forEach((r, si) => {
    const name = trim(r.name);
    if (anyNamed && !name) return;
    (r.boxes || []).forEach((b, bi) => {
      const box = trim(b) || String(bi + 1);
      out.push({ si, bi, sector: name, box, label: effLabel(name, box), orig: (r.orig || [])[bi] ?? null, pos: (r.pos || [])[bi] ?? null });
    });
  });
  return out;
}

export function duplicateLabels(list) {
  const seen = new Map();
  const dup = new Set();
  for (const b of list) {
    const k = normLabel(b.label);
    if (seen.has(k)) dup.add(seen.get(k));
    else seen.set(k, b.label);
  }
  return [...dup];
}

// ---- editing the rows

const withBoxCount = (row) => ({ ...row, boxCount: String(row.boxes.length) });

export function setBoxCount(sectors, index, value) {
  const rows = sectors.slice();
  const row = fitRow(rows[index]);
  const n = Math.max(0, Number(value) || 0);
  const boxes = row.boxes.slice(0, n);
  const orig = row.orig.slice(0, n);
  const pos = row.pos.slice(0, n);
  for (let i = boxes.length; i < n; i++) { boxes.push(String(i + 1)); orig.push(null); pos.push(null); }
  rows[index] = { ...row, boxCount: value, boxes, orig, pos };
  return rows;
}

export function setBoxLabel(sectors, si, bi, value) {
  const rows = sectors.slice();
  const row = fitRow(rows[si]);
  const boxes = row.boxes.slice();
  boxes[bi] = value;
  rows[si] = { ...row, boxes };
  return rows;
}

export function setBoxPos(sectors, si, bi, pos) {
  const rows = sectors.slice();
  const row = fitRow(rows[si]);
  const arr = row.pos.slice();
  arr[bi] = pos ? { lat: pos.lat, lng: pos.lng } : null;
  rows[si] = { ...row, pos: arr };
  return rows;
}

export function removeBox(sectors, si, bi) {
  const rows = sectors.slice();
  const row = fitRow(rows[si]);
  rows[si] = withBoxCount({
    ...row,
    boxes: row.boxes.filter((_, i) => i !== bi),
    orig: row.orig.filter((_, i) => i !== bi),
    pos: row.pos.filter((_, i) => i !== bi),
  });
  return rows;
}

// the number a NEW box of a sector gets: one more than the biggest number in the sector (or its count + 1), and never one that
// already exists in the form
export function nextBoxNumber(sectors, si) {
  const row = sectors[si];
  const name = trim(row?.name);
  const nums = (row?.boxes || []).map((b) => Number(trim(b))).filter((n) => Number.isFinite(n));
  let n = (nums.length ? Math.max(...nums) : (row?.boxes || []).length) + 1;
  const have = new Set(formBoxes(sectors).map((b) => normLabel(b.label)));
  while (have.has(normLabel(effLabel(name, String(n))))) n += 1;
  return String(n);
}

export function addBox(sectors, si, pos) {
  const rows = sectors.slice();
  const row = fitRow(rows[si]);
  const number = nextBoxNumber(sectors, si);
  rows[si] = withBoxCount({
    ...row,
    boxes: [...row.boxes, number],
    orig: [...row.orig, null],
    pos: [...row.pos, pos ? { lat: pos.lat, lng: pos.lng } : null],
  });
  return rows;
}

// ---- what changes against the saved period

export function diffPeriod(avail, sectors) {
  const list = formBoxes(sectors);
  const oldLabels = avail ? boxLabelsFor(avail) : [];
  const kept = new Set(list.filter((b) => b.orig != null).map((b) => b.orig));
  const removed = oldLabels.filter((l) => !kept.has(l));
  const renames = list.filter((b) => b.orig != null && b.orig !== b.label).map((b) => ({ from: b.orig, to: b.label }));
  return { list, newLabels: list.map((b) => b.label), removed, renames, oldLabels };
}

// the active reservations of the period (today or later) whose box is removed: they need a new box or a cancellation
export function affectedReservations(removed, reservations, today) {
  const gone = new Set(removed);
  return (reservations || []).filter((r) => r.status !== "cancelled" && r.date >= today && gone.has(String(r.sector_number)));
}

// reservations that will be told about a change (rename of their box) — for the preview before saving
export function renamedReservations(renames, reservations, today) {
  const map = new Map(renames.map((r) => [r.from, r.to]));
  return (reservations || []).filter((r) => r.status !== "cancelled" && r.date >= today && map.has(String(r.sector_number)));
}

// ---- boxes that belong to a competition on that day are not offered for reservation

export function competitionBlocks(competitions, waterBodyId) {
  const out = [];
  for (const c of competitions || []) {
    if (!c || c.water_body_id !== waterBodyId || c.status === "cancelled") continue;
    const day = localDay(c.date);
    if (!day) continue;
    const groups = parseSectorsConfig(c.sectors_config);
    if (groups.length === 0) continue;
    const multi = groups.length > 1;
    const keys = new Set();
    for (const g of groups) {
      const sct = trim(g.name);
      for (const b of g.boxes) {
        const box = trim(b);
        if (!box) continue;
        keys.add(normLabel(`${sct}-${box}`));
        keys.add(normLabel(`${sct}${box}`));
        if (!multi) keys.add(normLabel(box));
      }
    }
    if (keys.size > 0) out.push({ day, keys, title: c.title || "" });
  }
  return out;
}

export function blockedKeysOn(blocks, day) {
  const keys = new Set();
  for (const b of blocks || []) if (b.day === day) for (const k of b.keys) keys.add(k);
  return keys;
}

export const isLabelBlocked = (label, keys) => !!keys && keys.has(normLabel(label));

// ---- the pins of the map

const R = 6371000;
export function distanceM(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// pins that are not boxes of this period (boxes of other periods, of competitions): kept on the map, grey, not editable here
export function extraPinsOf(savedPins, list) {
  const own = new Set(list.map((b) => normLabel(b.label)));
  return (savedPins || []).filter((p) => !own.has(normLabel(p.label)));
}

// the pins to store after saving: the placed boxes of the period + the pins of everything else. The pin of a label this period
// no longer has (renamed / removed) is dropped unless another period of the water still uses that label.
export function mergePins({ savedPins, list, oldLabels, usedElsewhere }) {
  const saved = new Map((savedPins || []).map((p) => [normLabel(p.label), p]));
  const listKeys = new Set(list.map((b) => normLabel(b.label)));
  const oldKeys = new Set((oldLabels || []).map(normLabel));
  const out = [];
  for (const b of list) {
    const pos = b.pos || (saved.get(normLabel(b.label)) ? { lat: saved.get(normLabel(b.label)).lat, lng: saved.get(normLabel(b.label)).lng } : null);
    if (pos) out.push({ label: b.label, lat: pos.lat, lng: pos.lng });
  }
  for (const p of savedPins || []) {
    const k = normLabel(p.label);
    if (listKeys.has(k)) continue;
    if (oldKeys.has(k) && !(usedElsewhere && usedElsewhere.has(k))) continue;
    out.push(p);
  }
  return out;
}

// the labels of the other periods of the water that are still running (their pins stay on the map)
export function labelsUsedElsewhere(availabilities, waterBodyId, exceptId, today) {
  const keys = new Set();
  for (const a of availabilities || []) {
    if (a.water_body_id !== waterBodyId || a.id === exceptId || a.status === "closed") continue;
    if ((a.end_date || a.date) < today) continue;
    for (const l of boxLabelsFor(a)) keys.add(normLabel(l));
  }
  return keys;
}
