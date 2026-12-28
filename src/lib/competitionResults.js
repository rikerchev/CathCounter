import { frenchRoundPoints } from "./frenchScoring";
import { placeOf } from "./competitionRounds";
import { parseSectorsConfig } from "./competitionSectors";

// v6.039 — the system of scoring of a competition: "classic" (the default, also for the old competitions) or "french"
// (see frenchScoring.js). The functions below take the competition as an optional last argument.
export const SCORING_CLASSIC = "classic";
export const SCORING_FRENCH = "french";
export const isFrench = (comp) => !!comp && comp.scoring_system === SCORING_FRENCH;
// v7.050 — the FIPSed system (the rules of the world championships of CIPS/FIPSed): in a sector the heaviest catch is 1 point; equal
// weights share the AVERAGE of their places (two on the 5th place: 5.5 each); no fish = the points of the last place (several without
// fish: the average of the free places); disqualified = the number of competitors in the sector + 1. Fewer points is better.
export const SCORING_FIPSED = "fipsed";
export const isFipsed = (comp) => !!comp && comp.scoring_system === SCORING_FIPSED;
/** What is saved in Competition.scoring_system: "french" / "fipsed", everything else (also old competitions) = "classic". */
export const normalizeScoring = (v) => (v === SCORING_FRENCH ? SCORING_FRENCH : v === SCORING_FIPSED ? SCORING_FIPSED : SCORING_CLASSIC);

// v7.050 — the STATUS of a participant in a round (CompetitionRegistration.round_status, a JSON array with one entry per round):
//   ""    = fished (or not weighed yet) - the weight decides;
//   "dns" = did not start ("не се явил"): FIPSed - counts as no fish (the points of the last place); classic - no result, no points
//           (like a round that is not weighed); French - no result;
//   "dsq" = disqualified: the weight of the round is void; classic and FIPSed - the number of competitors in the sector + 1 points;
//           French - no result.
// Only the organizer / the administrator writes it (server: REGISTRATION_ORGANIZER_FIELDS).
export const ROUND_DNS = "dns";
export const ROUND_DSQ = "dsq";
const ROUND_STATUSES = ["", ROUND_DNS, ROUND_DSQ];

/** The statuses of a registration as an array of "" / "dns" / "dsq" (never throws; a bad value reads as "fished"). */
export function parseRoundStatus(json) {
  if (!json) return [];
  try {
    const parsed = typeof json === "string" ? JSON.parse(json) : json;
    return Array.isArray(parsed) ? parsed.map((x) => (ROUND_STATUSES.includes(x) ? x : "")) : [];
  } catch {
    return [];
  }
}

/** The text for the database column: null when no round has a status (the column is cleared). */
export function stringifyRoundStatus(values) {
  const clean = (values || []).map((x) => (ROUND_STATUSES.includes(x) ? x : ""));
  while (clean.length > 0 && clean[clean.length - 1] === "") clean.pop();
  return clean.length === 0 ? null : JSON.stringify(clean);
}

export function roundStatusOf(reg, roundIndex) {
  return parseRoundStatus(reg && reg.round_status)[roundIndex] || "";
}

// src/lib/competitionResults.js — v2.87, extended v2.89
//
// Multi-round ("манш") catch-weight results for a competition. A competition
// now declares how many rounds it has (Competition.rounds_count); each
// registration stores its own per-round weights as a JSON-encoded array on
// CompetitionRegistration.catch_results, e.g. "[12.5,null,8.3]" for a
// 3-round competition whose round 2 hasn't been weighed in yet. Same
// "structured data in a TEXT column" pattern as sectors_config (see
// src/lib/competitionSectors.js) — this app's generic entity columns have no
// native JSON/array ColumnType (see server/schema/entities.generated.ts).
//
// Editing catch_results goes through the SAME CompetitionRegistration.update
// call (and therefore the SAME authorization rule) already used for
// name/phone/slot/payment edits — see entities.generated.ts:
// owner_or_relation(created_by_id, competition_id -> competitions). That
// rule already grants exactly the three groups this feature was asked to
// support: the user who registered that participant, the competition's
// organizer, and admins (global bypass) — so no new access-rule plumbing
// was needed here.
//
// v2.89 — added sector "zone points" (наказателни точки) and
// rankByPenaltyAndWeight, the app's real standings ranking from here on:
// penalty points first (fewer is better), total weight only as the
// tie-break. Everything needed to compute this (assigned_sector/
// assigned_box from src/lib/competitionSectors.js's drawBoxes, plus
// catch_results already covered above) already existed — no new stored
// field, this is pure derived data computed fresh every render.

// Parses Competition.sectors_config-style JSON into an array of numbers/
// nulls. Never throws — a bad/legacy value just reads as "no rounds weighed
// in yet". A null entry means that round hasn't been recorded, and is kept
// distinct from a 0 kg (real, recorded) catch.
export function parseCatchResults(json) {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((w) => (typeof w === "number" && !Number.isNaN(w) ? w : null));
  } catch {
    return [];
  }
}

// `values` is an array of raw form-input strings, one per round ("" = not
// weighed in yet). Blank/invalid entries become null, not 0 — a round with
// no result yet must never silently count as a zero-weight catch.
export function stringifyCatchResults(values) {
  const clean = (values || []).map((v) => {
    if (v === "" || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
  });
  return JSON.stringify(clean);
}

export function totalCatchWeight(results) {
  return (results || []).reduce((sum, w) => sum + (typeof w === "number" ? w : 0), 0);
}

export function hasAnyResult(results) {
  return (results || []).some((w) => typeof w === "number");
}

// v3.69 — a registration's catch is now split into two separately-tracked
// per-round categories, both JSON-encoded arrays with the exact same shape
// as catch_results always had: catch_results itself ("Улов" — the keep-net
// catch, weighed at the end) and the new catch_results_scale ("Кантарни
// риби" — fish weighed on the scale immediately after the catch and
// released right away, never held in the keep-net). Requested so the
// xlsx export/import (src/lib/competitionExcel.js) can show and accept
// both numbers separately, with their sum ("Общ улов") feeding the exact
// same scoring this module already had — nothing about the ranking RULES
// changed, only what a single round's "weight" is built from.
//
// Returns one combined per-round weight array, same shape/semantics as
// parseCatchResults's own return value (null = nothing recorded for that
// round in EITHER category; a number = the sum of whichever of the two
// categories has something recorded for that round, missing side treated
// as 0). Every ranking/points function below reads through this instead of
// parseCatchResults(reg.catch_results) directly, so a round only counted
// via one category before now counts the same when split into two.
export function combinedResults(reg) {
  const keep = parseCatchResults(reg?.catch_results);
  const scale = parseCatchResults(reg?.catch_results_scale);
  const statuses = parseRoundStatus(reg?.round_status);
  const len = Math.max(keep.length, scale.length, statuses.length);
  const out = [];
  for (let i = 0; i < len; i++) {
    const k = keep[i];
    const s = scale[i];
    // v7.050 — a disqualified round has no weight (it is void); a round that was not started has none either
    out.push(statuses[i] || (k == null && s == null) ? null : (k || 0) + (s || 0));
  }
  return out;
}

// Standings, descending by total weight — heaviest total catch first,
// lightest last. Superseded as the STANDINGS ranking by
// rankByPenaltyAndWeight below (v2.89 — sector penalty points became the
// primary criterion, weight only the tie-break), kept here since it's still
// a simple, useful "total weight only" ranking on its own. `rank` is
// 1-based. Ties keep their relative registration order (stable sort).
export function rankByTotalWeight(registrations) {
  return (registrations || [])
    .map((r) => {
      const results = combinedResults(r); // v3.69 — кантарни риби + улов combined, see above
      return { ...r, results, total: totalCatchWeight(results) };
    })
    .filter((r) => hasAnyResult(r.results))
    .sort((a, b) => b.total - a.total)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// v2.89 — sector "zone points" (наказателни точки / penalty points), the
// classic match-fishing scoring system: for one round, every participant is
// ranked AGAINST THE OTHERS IN THEIR OWN SECTOR ONLY, by that round's catch
// weight. The heaviest catch in the sector scores 1 point (best); the
// lightest scores N points, where N is how many of that sector's
// competitors actually have a recorded weight for this round — which
// equals the sector's full box count once everyone in it has weighed in
// (exactly "сектор със 7 бокса → последният получава 7 точки"), and is
// simply lower than that while some of the sector's boxes haven't reported
// yet for this round (self-corrects as more weights are entered — nothing
// here waits for the whole sector to be complete first).
//
// v3.86 — two (or more) competitors with the exact same weight now SHARE
// the better (lower/1-based) of their tied positions — standard "1,2,2,4"
// competition ranking — instead of the fractional average used before
// (e.g. tied for what would be places 6 and 7 → both now get 6, not 6.5).
// The site owner pointed out the old averaging produced confusing
// fractional points (18th/19th place both showing "6.5") for what was
// really an exact tie that should read as "both 6th in their sector",
// which matters directly for any league that accumulates points across
// several competitions. The next distinct competitor after a tied block
// still starts counting from the position right after the whole block
// (unchanged — see `i = j + 1` below), so the usual "gap" a tie leaves
// behind (1,2,2,4 — no one gets "3") is preserved.
//
// A registration with no assigned sector/box yet (жребий not drawn), or
// with no recorded weight for THIS round, simply isn't in the returned map
// for this round — it contributes nothing to that round's points (not a
// bad instant last place) and is picked up automatically once it does have
// a weight.
//
// Returns Map<registrationId, points> for this one round.
export function roundSectorPoints(registrations, roundIndex, comp) {
  // v6.039 — the French system: every participant is compared with his four neighbours in the sector
  if (isFrench(comp)) {
    // v6.045 — the place of the participant in THIS round (a team competition has a draw for every round)
    const entries = (registrations || [])
      .filter((r) => r.status !== "cancelled" && placeOf(r, roundIndex, comp))
      .map((r) => {
        const w = combinedResults(r)[roundIndex]; // (v7.050: null for a round with a status)
        const p = placeOf(r, roundIndex, comp);
        return { id: r.id, sector: p.sector, box: p.box, weight: typeof w === "number" ? w : null };
      });
    return frenchRoundPoints(entries, parseSectorsConfig(comp.sectors_config));
  }
  const fipsed = isFipsed(comp);
  const bySector = new Map();
  const sizeOf = new Map(); // v7.050 — how many competitors the sector has in this round (the points of a disqualified one)
  const disqualified = [];
  for (const r of registrations || []) {
    const place = placeOf(r, roundIndex, comp); // v6.045 — the place in THIS round
    if (!place) continue;
    if (r.status !== "cancelled") sizeOf.set(place.sector, (sizeOf.get(place.sector) || 0) + 1);
    const status = roundStatusOf(r, roundIndex);
    if (status === ROUND_DSQ) { disqualified.push({ id: r.id, sector: place.sector }); continue; }
    let w = combinedResults(r)[roundIndex]; // v3.69 — кантарни риби + улов combined, see above
    if (status === ROUND_DNS) {
      if (!fipsed) continue; // classic: did not start = no result (like a round that is not weighed)
      w = 0; // FIPSed: did not start = no fish
    }
    if (typeof w !== "number") continue;
    if (!bySector.has(place.sector)) bySector.set(place.sector, []);
    bySector.get(place.sector).push({ id: r.id, weight: w });
  }
  const points = new Map();
  for (const entries of bySector.values()) {
    entries.sort((a, b) => b.weight - a.weight); // heaviest first = rank 1
    let i = 0;
    while (i < entries.length) {
      let j = i;
      while (j + 1 < entries.length && entries[j + 1].weight === entries[i].weight) j++;
      // v3.86 classic: the shared BETTER position (1,2,2,4). v7.050 FIPSed: the AVERAGE of the places (1,2.5,2.5,4); the competitors
      // without fish (weight 0) are one block at the end, so they get the average of the free places = the rule of FIPSed
      const sharedRank = fipsed ? (i + 1 + (j + 1)) / 2 : i + 1;
      for (let k = i; k <= j; k++) points.set(entries[k].id, sharedRank);
      i = j + 1;
    }
  }
  for (const d of disqualified) points.set(d.id, (sizeOf.get(d.sector) || 0) + 1); // v7.050 - classic and FIPSed
  return points;
}

// Sums roundSectorPoints across every round of the competition. A
// registration only contributes for the rounds it actually has a weight
// recorded for — a round nobody's weighed in for yet adds nothing to
// anyone's total (it isn't treated as a free pass or a penalty).
export function totalPenaltyPoints(registrations, roundsCount, comp) {
  const totals = new Map();
  for (let i = 0; i < Math.max(1, roundsCount || 1); i++) {
    for (const [id, pts] of roundSectorPoints(registrations, i, comp)) {
      totals.set(id, (totals.get(id) || 0) + pts);
    }
  }
  return totals;
}

// Final standings, as requested: FEWER total penalty points is better (rank
// 1 = lowest total); total catch weight (heaviest first) is the SECOND,
// tie-break criterion only. Only registrations that were actually scored in
// at least one round (assigned a box AND weighed in at least once) are
// ranked — same "hasn't fished yet, not on the leaderboard" rule as
// rankByTotalWeight, just driven by the penalty map instead of a plain
// hasAnyResult check. `rank` is 1-based.
//
// v3.86 — a genuine tie on BOTH criteria (equal total penalty points AND
// equal total weight — not merely adjacent after sorting) now shares the
// same overall rank, instead of always getting two consecutive numbers.
// Same "shared lower position, next block skips ahead" convention as
// roundSectorPoints above, so a sector-level tie and the overall standings
// it feeds into read consistently.
export function rankByPenaltyAndWeight(registrations, roundsCount, comp) {
  const french = isFrench(comp);
  const penaltyMap = totalPenaltyPoints(registrations, roundsCount, comp);
  const sorted = (registrations || [])
    .filter((r) => penaltyMap.has(r.id))
    // v6.039 — French: somebody who did not show up (no weight in any round) is not ranked, only compared with
    .filter((r) => !french || hasAnyResult(combinedResults(r)))
    .map((r) => {
      const results = combinedResults(r); // v3.69 — кантарни риби + улов combined, see above
      return { ...r, results, statuses: parseRoundStatus(r.round_status), total: totalCatchWeight(results), penalty: penaltyMap.get(r.id), scoring: normalizeScoring(comp && comp.scoring_system) };
    })
    // classic: FEWER points is better; French: MORE points is better (the heavier catch decides in both)
    .sort((a, b) => (a.penalty !== b.penalty ? (french ? b.penalty - a.penalty : a.penalty - b.penalty) : b.total - a.total));
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    const prev = out[i - 1];
    const tied = prev && sorted[i].penalty === sorted[i - 1].penalty && sorted[i].total === sorted[i - 1].total;
    out.push({ ...sorted[i], rank: tied ? prev.rank : i + 1 });
  }
  return out;
}
