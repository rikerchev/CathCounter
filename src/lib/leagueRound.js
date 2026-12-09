// v6.081 — the request of a league to a water body (client side helpers). The same limits as server/lib/leagueRound.ts.
import { parseSectorsConfig, stringifySectorsConfig } from "@/lib/competitionSectors";

export const MAX_ROUND_PARTICIPANTS = 500;
export const MAX_ROUND_SECTORS = 60;
export const MAX_ROUND_BOXES = 600;
export const MAX_LABEL = 40;

/** "2026-12-10" -> "10.12.2026" (anything else is returned as it is). */
export function fmtDay(iso) {
  const s = String(iso || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : s;
}

/** "10.12.2026" for one day, "10.12.2026 – 12.12.2026" for a period, "" when there is no date. */
export function periodText(from, to) {
  const a = fmtDay(from);
  const b = fmtDay(to);
  if (!a) return "";
  return !b || b === a ? a : `${a} – ${b}`;
}

/** The sectors of a saved offer (JSON text) as [{ name, boxes: [labels] }] ([] when it is not usable). */
export function offerSectors(raw) {
  return parseSectorsConfig(typeof raw === "string" ? raw : raw ? JSON.stringify(raw) : "");
}

/** { sectors, boxes } of the sectors list. */
export function countsOf(sectors) {
  const list = (sectors || []).filter((s) => String(s.name || "").trim() && (s.boxes || []).length > 0);
  return { sectors: list.length, boxes: list.reduce((n, s) => n + s.boxes.length, 0) };
}

/** The list of box labels of one sector with `n` boxes: the labels that exist are kept, new ones are numbers that are not used yet. */
export function resizeBoxes(labels, n) {
  const want = Math.max(0, Math.min(MAX_ROUND_BOXES, Math.round(Number(n)) || 0));
  const out = (labels || []).slice(0, want).map(String);
  const used = new Set(out.map((x) => x.toLowerCase()));
  let next = 1;
  while (out.length < want) {
    while (used.has(String(next))) next++;
    out.push(String(next));
    used.add(String(next));
  }
  return out;
}

/** The first sectors of the owner's form: the sectors of his latest competition on this water that has some, else one empty sector. */
export function defaultOfferSectors(comps, waterBodyId) {
  const withSectors = (comps || [])
    .filter((c) => c.water_body_id === waterBodyId && parseSectorsConfig(c.sectors_config).length > 0)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (withSectors.length > 0) return parseSectorsConfig(withSectors[0].sectors_config);
  return [{ name: "A", boxes: resizeBoxes([], 10) }];
}

/** The check of the form of the owner: an error key (lg.ans.*) or null. */
export function offerError(sectors) {
  const list = (sectors || []).filter((s) => String(s.name || "").trim() && (s.boxes || []).length > 0);
  if (list.length === 0 || list.length > MAX_ROUND_SECTORS) return "lg.ans.sectorsNeeded";
  const names = new Set();
  let boxes = 0;
  for (const s of list) {
    const key = String(s.name).trim().toLowerCase();
    if (names.has(key) || String(s.name).trim().length > MAX_LABEL) return "lg.ans.sectorsBad";
    names.add(key);
    const seen = new Set();
    for (const b of s.boxes) {
      const label = String(b).trim();
      if (!label || label.length > MAX_LABEL || seen.has(label.toLowerCase())) return "lg.ans.sectorsBad";
      seen.add(label.toLowerCase());
      boxes++;
    }
  }
  return boxes > MAX_ROUND_BOXES ? "lg.ans.sectorsBad" : null;
}

/** The sectors as the JSON text that is saved (the same shape as Competition.sectors_config). */
export function offerText(sectors) {
  return stringifySectorsConfig((sectors || []).map((s) => ({ name: String(s.name || "").trim(), boxes: (s.boxes || []).map((b) => String(b).trim()) })));
}

/** The first day of an offered / requested period of a round (the offer wins). */
export function roundStart(r) {
  return r.offer_date_from || r.date_from || "";
}

/** The date of the competition (a datetime-local value) for a day, 09:00 by default. */
export function localStart(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) ? `${day}T09:00` : "";
}

// ---- v6.084 — the organizer reserves the boxes (like an ordinary reservation); the owner only confirms the places and the date ----
export const MAX_ROUND_DAYS = 7;

/** The label a box has in the ordinary reservations: "<sector>-<box>" (the same as src/lib/sectorLabels.js). */
export const boxLabel = (sector, box) => `${String(sector || "").trim()}-${String(box || "").trim()}`;

/** The scheme of a water body (the sectors and boxes its owner defined): [{ name, boxes }], [] when there is none. */
export function schemeOf(waterBody) {
  return parseSectorsConfig(waterBody && waterBody.default_sectors_config);
}

/** Every day from `from` to `to` (inclusive, "YYYY-MM-DD"); [] when a date is missing / not a day, backwards or more than MAX_ROUND_DAYS days. */
export function daysBetween(from, to) {
  const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
  if (!ok(from)) return [];
  const end = to || from;
  if (!ok(end) || end < from) return [];
  const out = [];
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); ; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    out.push(d);
    if (d === end) break;
    if (out.length > MAX_ROUND_DAYS) return [];
  }
  return out;
}

/** The "day|label" cells that active reservations hold on a water body (the reservations the visitor may read: only that a box is taken). */
export function takenCells(reservations, waterBodyId) {
  const set = new Set();
  (reservations || []).forEach((r) => {
    if (r.status !== "active" || String(r.water_body_id) !== String(waterBodyId)) return;
    set.add(`${String(r.date || "").slice(0, 10)}|${String(r.sector_number ?? "").trim()}`);
  });
  return set;
}

/** The sectors that are chosen: `picked` is a Set of "<sector>|<box>" keys over the scheme; sectors with no chosen box are left out. */
export function pickedSectors(scheme, picked) {
  return (scheme || []).map((s) => ({ name: s.name, boxes: s.boxes.filter((b) => picked.has(`${s.name}|${b}`)) })).filter((s) => s.boxes.length > 0);
}
