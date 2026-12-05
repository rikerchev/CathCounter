// v6.028 — the REAL weighing after the race and the final results of a competition.
// After the end of the race every participant's catch is weighed for real and the organizer enters the result: the
// catch (the keep-net), the scale fish (weighed and released, whatever its weight) and the biggest fish. The final
// ranking is built from these official results only (see competitionResults.js); this module puts the table
// together for the screen and for the exports (Excel, PDF, JPEG, PNG - see competitionFinalExport.js).
//
// CompetitionRegistration.catch_big is a JSON array per round like catch_results ("Улов"): the weight of the
// biggest fish of the participant in that round. The biggest fish of the participant = the biggest of the rounds.
import { parseSectorsConfig } from "./competitionSectors";
import {
  parseCatchResults, totalCatchWeight, hasAnyResult, combinedResults, rankByPenaltyAndWeight,
} from "./competitionResults";
import { raceStatus, parsePause, parseLiveCatch } from "./competitionLink";
import { parseOut } from "./compInbox";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function bigFishOf(reg) {
  const nums = parseCatchResults(reg && reg.catch_big).filter((w) => typeof w === "number" && w > 0);
  return nums.length > 0 ? Math.max(...nums) : null;
}

// did the participant ask for a scale fish to be weighed (the automatic alert, or the live catch with scale fish)?
export function scaleDeclared(reg) {
  if (!reg) return false;
  if (parseOut(reg.msg_out).some((i) => i.k === "scale")) return true;
  const live = parseLiveCatch(reg.live_catch);
  return !!(live && live.scale > 0);
}

// the race is over: its end time has passed, or the competition is closed; without times set, the day of the
// competition has passed (12 hours after its start)
export function competitionEnded(comp, now = Date.now()) {
  if (!comp) return false;
  if (comp.status === "closed") return true;
  const st = raceStatus(comp.race_times, comp.date, parsePause(comp.race_pause), now);
  if (st.phase === "ended") return true;
  if (st.phase === "none" && comp.date) {
    const d = new Date(comp.date).getTime();
    return Number.isFinite(d) && now > d + 12 * 3600 * 1000;
  }
  return false;
}

export function placeLabel(sector, box, sectorsCount) {
  if (box == null || box === "") return "";
  const s = String(sector || "").trim();
  return sectorsCount <= 1 || !s ? String(box) : `${s}/${box}`;
}

// The final table: everyone with an official result ranked (fewer penalty points first, the heavier catch decides;
// without a draw - by the weight only), then the participants without a result. `main` first, reserves only when
// they have a result.
export function finalStandings(comp, regs) {
  const roundsCount = Math.max(1, (comp && comp.rounds_count) || 1);
  const sectorsCount = parseSectorsConfig(comp && comp.sectors_config).length;
  const active = (regs || []).filter((r) => comp && r.competition_id === comp.id && r.status === "active");
  const ranked = rankByPenaltyAndWeight(active, roundsCount);
  const rankedIds = new Set(ranked.map((r) => r.id));
  // weighed but not in the penalty ranking (no box drawn): by the weight, after the others
  const loose = active
    .filter((r) => !rankedIds.has(r.id) && hasAnyResult(combinedResults(r)))
    .map((r) => {
      const results = combinedResults(r);
      return { ...r, results, total: totalCatchWeight(results), penalty: null };
    })
    .sort((a, b) => b.total - a.total);
  let rank = ranked.length > 0 ? ranked[ranked.length - 1].rank : 0;
  let count = ranked.length;
  const looseOut = loose.map((r, i) => {
    count += 1;
    const tied = i > 0 && loose[i - 1].total === r.total;
    if (!tied) rank = count;
    return { ...r, rank };
  });
  // no draw at all (nobody is in the penalty ranking): the plain ranking by weight starts from 1
  const all = [...ranked, ...looseOut];
  const noResult = active
    .filter((r) => !hasAnyResult(combinedResults(r)) && r.slot_type !== "reserve")
    .sort((a, b) => String(a.participant_name || "").localeCompare(String(b.participant_name || "")));
  const toRow = (r, rk) => {
    const keep = parseCatchResults(r.catch_results);
    const scale = parseCatchResults(r.catch_results_scale);
    const results = combinedResults(r);
    const has = hasAnyResult(results);
    return {
      id: r.id,
      rank: rk,
      name: String(r.participant_name || "").trim() || "—",
      sector: String(r.assigned_sector || "").trim(),
      box: r.assigned_box == null ? "" : String(r.assigned_box),
      place: placeLabel(r.assigned_sector, r.assigned_box, sectorsCount),
      penalty: r.penalty == null ? null : r.penalty,
      rounds: results,
      keep: hasAnyResult(keep) ? r2(totalCatchWeight(keep)) : null,
      scale: hasAnyResult(scale) ? r2(totalCatchWeight(scale)) : null,
      total: has ? r2(totalCatchWeight(results)) : null,
      big: bigFishOf(r),
      reserve: r.slot_type === "reserve",
    };
  };
  const rows = [...all.map((r) => toRow(r, r.rank)), ...noResult.map((r) => toRow(r, null))];
  let biggest = null;
  for (const r of rows) if (r.big != null && (!biggest || r.big > biggest.kg)) biggest = { name: r.name, kg: r.big };
  return {
    rows,
    roundsCount,
    biggest,
    weighed: all.length,
    hasPenalty: ranked.length > 0,
    totalKg: r2(rows.reduce((s, r) => s + (r.total || 0), 0)),
  };
}

// the values typed in the form of one round -> what is written (only the changed registrations)
export function weighingUpdates(regs, drafts, roundIndex, roundsCount) {
  const updates = [];
  const arr = (json) => {
    const out = parseCatchResults(json).slice(0, roundsCount);
    while (out.length < roundsCount) out.push(null);
    return out;
  };
  const toNum = (v) => {
    if (v === "" || v == null) return null;
    const n = Number(String(v).replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  for (const r of regs || []) {
    const d = drafts[r.id];
    if (!d) continue;
    const upd = { id: r.id };
    let changed = false;
    for (const [field, key] of [["catch_results", "keep"], ["catch_results_scale", "scale"], ["catch_big", "big"]]) {
      if (!(key in d)) continue;
      const cur = arr(r[field]);
      const next = cur.slice();
      next[roundIndex] = toNum(d[key]);
      if (JSON.stringify(next) !== JSON.stringify(cur)) {
        upd[field] = JSON.stringify(next);
        changed = true;
      }
    }
    if (changed) updates.push(upd);
  }
  return updates;
}
