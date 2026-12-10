// v6.001 — what "Състезание в реално време" shows: the participants of one announced competition, where
// the draw (жребий) put them and how much they have caught so far. Pure functions over the same
// Competition / CompetitionRegistration rows the rest of the app already uses (nothing is stored here).
import { parseSectorsConfig } from "./competitionSectors";
import {
  combinedResults, totalCatchWeight, hasAnyResult, rankByPenaltyAndWeight,
} from "./competitionResults";
import { findPinLoose, normLabel } from "./boxMap";
import { parseLiveCatch, parseAck, parseAckMan, matchRegistrations } from "./competitionLink";
import { parseOut } from "./compInbox";

export function fmtKg(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toFixed(2);
}

// v6.032 — the registrations as the TEMPORARY ranking sees them: what the organizer has weighed is official; for a
// round without an official result the catch the participant has reported from his device counts (it goes to the
// first round after the last round that has official results, i.e. the round that is being fished). Same rules as the
// final ranking then: sector points first (fewer is better), the weight only decides ties.
export function effectiveRegs(active, roundsCount) {
  const off = active.map((r) => combinedResults(r));
  let liveRound = 0;
  for (let i = 0; i < roundsCount; i++) if (off.some((o) => typeof o[i] === "number")) liveRound = i + 1;
  liveRound = Math.min(liveRound, roundsCount - 1);
  return active.map((r, k) => {
    const results = off[k].slice(0, roundsCount);
    while (results.length < roundsCount) results.push(null);
    const live = parseLiveCatch(r.live_catch);
    if (live && live.fish > 0 && typeof results[liveRound] !== "number") results[liveRound] = live.total;
    return { ...r, catch_results: JSON.stringify(results), catch_results_scale: null };
  });
}

// { id -> { rank, penalty } } of the temporary ranking: first those that are in the penalty ranking (a box is drawn),
// then the ones with a weight but without a box, by weight
export function temporaryStanding(active, roundsCount, comp) {
  const eff = effectiveRegs(active, roundsCount);
  const ranked = rankByPenaltyAndWeight(eff, roundsCount, comp);
  const out = new Map(ranked.map((r) => [r.id, { rank: r.rank, penalty: r.penalty, total: r.total }]));
  const loose = eff
    .filter((r) => !out.has(r.id) && hasAnyResult(combinedResults(r)))
    .map((r) => ({ id: r.id, total: totalCatchWeight(combinedResults(r)) }))
    .sort((a, b) => b.total - a.total);
  let rank = ranked.length > 0 ? ranked[ranked.length - 1].rank : 0;
  let count = ranked.length;
  loose.forEach((r, i) => {
    count += 1;
    if (!(i > 0 && loose[i - 1].total === r.total)) rank = count;
    out.set(r.id, { rank, penalty: null, total: r.total });
  });
  return out;
}

// one row per active registration of the competition
export function buildRows(comp, regs, userId) {
  if (!comp) return [];
  const roundsCount = Math.max(1, comp.rounds_count || 1);
  const active = (regs || []).filter((r) => r.competition_id === comp.id && r.status === "active");
  // v6.032 — the place and the points are those of the temporary ranking (official results, else the reported catch)
  const standing = temporaryStanding(active, roundsCount, comp);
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
      // (the reported catch of a round that is not weighed yet is added to the official results of the others)
      total: official || liveOnly ? (standing.has(r.id) ? standing.get(r.id).total : official ? totalCatchWeight(results) : live.total) : 0,
      hasCatch: official || liveOnly,
      official,
      live,
      liveOnly,
      // v6.011 — what was landed while the race was paused (counted, but marked)
      pauseFish: live ? live.pf || 0 : 0,
      pauseKg: live ? live.pw || 0 : 0,
      // v6.025 — what was landed before the start / after the end of the race (counted, marked; the organizers decide)
      beforeFish: live ? live.bf || 0 : 0,
      beforeKg: live ? live.bw || 0 : 0,
      afterFish: live ? live.af || 0 : 0,
      afterKg: live ? live.aw || 0 : 0,
      penalty: standing.has(r.id) ? standing.get(r.id).penalty : null,
      place: standing.has(r.id) ? standing.get(r.id).rank : null,
      reserve: r.slot_type === "reserve",
      // v6.018 — which messages of the organizer the participant confirmed with "Разбрах" ({id: time})
      ack: parseAck(r.ack_state),
      // v6.027 — the ids the organizer marked as read in person
      ackMan: parseAckMan(r.ack_state),
      // v6.020 — what the participant sent to the organizer (messages and "scale fish" alerts)
      out: parseOut(r.msg_out),
      mine: !!userId && r.created_by_id === userId,
      order: i,
    };
  });
}

// v6.038 — the two switches of the organizer (set when the competition is created): visible for all the users of the
// app (an old competition has no value = visible) and "Състезание в реално време" open for all the users (no value = no)
export const isVisibleAll = (comp) => !comp || comp.visible_all !== false;
export const isLiveAll = (comp) => !!comp && comp.live_all === true;

export function isOrganizer(comp, waterBody, user, isAdmin) {
  if (!comp || !user) return false;
  if (isAdmin) return true;
  return !!user.id && (comp.created_by_id === user.id || (!!waterBody && waterBody.created_by_id === user.id));
}

// v6.038 — who sees a competition at all (the search of the competitions): everybody when it is visible for all, else
// only the administrator, the organizer and the participants registered in it
export function canSee(comp, waterBody, regs, user, isAdmin) {
  if (!comp) return false;
  if (isVisibleAll(comp)) return true;
  if (!user) return false;
  return isOrganizer(comp, waterBody, user, isAdmin) || matchRegistrations(regs, comp.id, user).length > 0;
}

// v6.006 — who may follow a competition live: the administrator, the organizer (the owner of the competition /
// of the water body) and the participants registered in it
// v6.038 — and everybody when the organizer switched "live for all" on
export function canFollow(comp, waterBody, regs, user, isAdmin) {
  if (!comp || !user) return false;
  if (isAdmin) return true;
  if (isLiveAll(comp)) return true;
  if (isOrganizer(comp, waterBody, user, false)) return true;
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

// v6.032 — by the place of the temporary ranking (sector points first, then the weight - see temporaryStanding); those
// without a catch yet follow, by name
export function byCatch(rows) {
  const withCatch = rows
    .filter((r) => r.hasCatch)
    .sort((a, b) => (a.place == null ? 1e9 : a.place) - (b.place == null ? 1e9 : b.place) || b.total - a.total || a.name.localeCompare(b.name));
  const ranked = withCatch.map((r, i) => ({ ...r, rank: r.place != null ? r.place : i + 1 }));
  const without = rows.filter((r) => !r.hasCatch).sort((a, b) => a.name.localeCompare(b.name));
  return { ranked, without };
}

// normLabel(pin.label) -> the participant drawn on that pin of the map
export function rowsByPin(map, rows) {
  const out = new Map();
  if (!map) return out;
  for (const r of rows) {
    if (!isAssigned(r)) continue;
    const pin = findPinLoose(map, r.sector, r.box); // v6.097 - a regrouped sector of a league round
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

// v6.013 — the provisional place of one participant in the overall ranking (the heaviest catch first, ties share
// the place), with the participant just before him and the one just after him. `ownTotal` is what the angler has
// landed according to his own device (it is ahead of what the server knows by a few seconds); it is used for
// him unless the organizer has already entered the official result. Reserves without a catch are not counted.
export function computeStanding(comp, regs, regId, ownTotal) {
  if (!comp || !regId) return null;
  const rows = buildRows(comp, regs, null);
  const meRow = rows.find((r) => r.id === regId);
  if (!meRow) return null;
  const own = Number(ownTotal);
  const myTotal = !meRow.official && Number.isFinite(own) ? Math.max(meRow.total, own) : meRow.total;
  const myHas = meRow.official || myTotal > 0 || meRow.hasCatch;
  const list = rows
    .filter((r) => r.id === regId || !r.reserve || r.hasCatch)
    .filter((r) => r.id !== regId || !r.reserve || myHas)
    .map((r) => (r.id === regId ? { ...r, total: myTotal } : r));
  const round = (x) => Math.round(x * 100) / 100;
  const others = list.filter((r) => r.id !== regId);
  const better = others.filter((r) => round(r.total) > round(myTotal));
  const worse = others.filter((r) => round(r.total) < round(myTotal));
  // the one right before: the smallest total above mine; right after: the largest total below mine
  better.sort((a, b) => a.total - b.total || a.name.localeCompare(b.name));
  worse.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const pick = (r) => (r ? { name: r.name, total: round(r.total), diff: round(Math.abs(r.total - myTotal)), sector: r.sector, box: r.box } : null);
  return {
    rank: better.length + 1,
    of: list.length,
    total: round(myTotal),
    tied: others.some((r) => round(r.total) === round(myTotal)),
    prev: pick(better[0]),
    next: pick(worse[0]),
    at: Date.now(),
  };
}
