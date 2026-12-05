// v6.001 — what "Състезание в реално време" shows: the participants of one announced competition, where
// the draw (жребий) put them and how much they have caught so far. Pure functions over the same
// Competition / CompetitionRegistration rows the rest of the app already uses (nothing is stored here).
import { parseSectorsConfig } from "./competitionSectors";
import {
  combinedResults, totalCatchWeight, hasAnyResult, rankByPenaltyAndWeight, totalPenaltyPoints,
} from "./competitionResults";
import { findPin, normLabel } from "./boxMap";
import { parseLiveCatch, matchRegistrations } from "./competitionLink";

export function fmtKg(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toFixed(2);
}

// one row per active registration of the competition
export function buildRows(comp, regs, userId) {
  if (!comp) return [];
  const roundsCount = Math.max(1, comp.rounds_count || 1);
  const active = (regs || []).filter((r) => r.competition_id === comp.id && r.status === "active");
  const penalty = totalPenaltyPoints(active, roundsCount);
  const place = new Map(rankByPenaltyAndWeight(active, roundsCount).map((r) => [r.id, r.rank]));
  return active.map((r, i) => {
    const results = combinedResults(r);
    // v6.003 — the catch the participant reports from Competition mode (unofficial). The official result of the
    // organizer is what counts as soon as there is one; until then the live one is shown (marked as live).
    const official = hasAnyResult(results);
    const live = parseLiveCatch(r.live_catch);
    const liveOnly = !official && !!live && live.fish > 0;
    return {
      id: r.id,
      name: String(r.participant_name || "").trim() || "—",
      sector: String(r.assigned_sector || "").trim(),
      box: r.assigned_box == null ? "" : String(r.assigned_box).trim(),
      results,
      total: official ? totalCatchWeight(results) : liveOnly ? live.total : 0,
      hasCatch: official || liveOnly,
      official,
      live,
      liveOnly,
      // v6.011 — what was landed while the race was paused (counted, but marked)
      pauseFish: live ? live.pf || 0 : 0,
      pauseKg: live ? live.pw || 0 : 0,
      penalty: penalty.has(r.id) ? penalty.get(r.id) : null,
      place: place.get(r.id) || null,
      reserve: r.slot_type === "reserve",
      mine: !!userId && r.created_by_id === userId,
      order: i,
    };
  });
}

// v6.006 — who may follow a competition live: the administrator, the organizer (the owner of the competition /
// of the water body) and the participants registered in it
export function canFollow(comp, waterBody, regs, user, isAdmin) {
  if (!comp || !user) return false;
  if (isAdmin) return true;
  if (user.id && (comp.created_by_id === user.id || (waterBody && waterBody.created_by_id === user.id))) return true;
  return matchRegistrations(regs, comp.id, user).length > 0;
}

export const isAssigned = (row) => !!row.box;
export function isDrawn(rows) {
  return (rows || []).some(isAssigned);
}

const boxKey = (sector, box) => `${normLabel(sector)}|${normLabel(box)}`;

// [{ name, boxes: [{ box, row|null }] }] in the order of the competition's sectors; a participant whose
// sector / box is not in the configuration (typed by hand) goes to an extra group at the end
export function groupBySector(comp, rows) {
  const groups = [];
  const used = new Set();
  const byKey = new Map();
  for (const r of rows) if (isAssigned(r)) byKey.set(boxKey(r.sector, r.box), r);
  for (const s of parseSectorsConfig(comp?.sectors_config)) {
    const boxes = s.boxes.map((b) => {
      const k = boxKey(s.name, b);
      const row = byKey.get(k) || null;
      if (row) used.add(row.id);
      return { box: b, row };
    });
    groups.push({ name: s.name, boxes });
  }
  const rest = rows.filter((r) => isAssigned(r) && !used.has(r.id));
  if (rest.length > 0) {
    const names = [...new Set(rest.map((r) => r.sector))];
    for (const n of names) {
      groups.push({ name: n, boxes: rest.filter((r) => r.sector === n).map((r) => ({ box: r.box, row: r })) });
    }
  }
  return groups;
}

// heaviest catch first, ties share the place; those without a catch yet follow, by name
export function byCatch(rows) {
  const withCatch = rows.filter((r) => r.hasCatch).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const ranked = withCatch.map((r, i) => ({
    ...r,
    rank: i > 0 && withCatch[i - 1].total === r.total ? null : i + 1,
  }));
  for (let i = 0; i < ranked.length; i++) if (ranked[i].rank == null) ranked[i].rank = ranked[i - 1].rank;
  const without = rows.filter((r) => !r.hasCatch).sort((a, b) => a.name.localeCompare(b.name));
  return { ranked, without };
}

// normLabel(pin.label) -> the participant drawn on that pin of the map
export function rowsByPin(map, rows) {
  const out = new Map();
  if (!map) return out;
  for (const r of rows) {
    if (!isAssigned(r)) continue;
    const pin = findPin(map, r.sector, r.box);
    if (pin) out.set(normLabel(pin.label), r);
  }
  return out;
}

// the competition to open first: the one of the user that is closest in time, else the closest one
export function pickDefault(comps, regs, userId, now = Date.now()) {
  if (!comps || comps.length === 0) return null;
  const mineIds = new Set((regs || []).filter((r) => r.status === "active" && r.created_by_id === userId).map((r) => r.competition_id));
  const dist = (c) => (c.date ? Math.abs(new Date(c.date).getTime() - now) : Number.MAX_SAFE_INTEGER);
  const sorted = [...comps].sort((a, b) => {
    const am = mineIds.has(a.id) ? 0 : 1;
    const bm = mineIds.has(b.id) ? 0 : 1;
    const nearA = dist(a) <= 3 * 86400000 ? 0 : 1;
    const nearB = dist(b) <= 3 * 86400000 ? 0 : 1;
    return nearA - nearB || am - bm || dist(a) - dist(b);
  });
  return sorted[0];
}
