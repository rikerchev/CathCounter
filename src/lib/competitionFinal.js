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
  const ranked = rankByPenaltyAndWeight(active, roundsCount, comp);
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

const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

// the weights of the scale fish of one round: the list that was saved (catch_scale_fish) while it still adds up to the
// saved sum, otherwise the sum itself as a single fish
export function scaleListOf(reg, round) {
  const sum = parseCatchResults(reg && reg.catch_results_scale)[round];
  let list = null;
  try {
    const raw = JSON.parse((reg && reg.catch_scale_fish) || "null");
    if (Array.isArray(raw) && Array.isArray(raw[round])) list = raw[round].filter((w) => typeof w === "number" && w >= 0);
  } catch { /* no list */ }
  if (list && list.length > 0 && typeof sum === "number" && r3(list.reduce((a, b) => a + b, 0)) === r3(sum)) return list;
  return typeof sum === "number" ? [sum] : [];
}

// the values typed in the form of one round -> what is written (only the changed registrations). draft.scale may be
// a list of values (several scale fish: their SUM is the "Кантарни риби" of the round, the list is kept as well)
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
  const lists = (json) => {
    let raw = null;
    try { raw = JSON.parse(json || "null"); } catch { raw = null; }
    const out = [];
    for (let i = 0; i < roundsCount; i++) out.push(raw && Array.isArray(raw[i]) ? raw[i] : null);
    return out;
  };
  for (const r of regs || []) {
    const d = drafts[r.id];
    if (!d) continue;
    const upd = { id: r.id };
    let changed = false;
    const put = (field, curVal, nextVal) => {
      if (JSON.stringify(curVal) !== JSON.stringify(nextVal)) { upd[field] = JSON.stringify(nextVal); changed = true; }
    };
    for (const [field, key] of [["catch_results", "keep"], ["catch_big", "big"]]) {
      if (!(key in d)) continue;
      const cur = arr(r[field]);
      const next = cur.slice();
      next[roundIndex] = toNum(d[key]);
      put(field, cur, next);
    }
    if ("scale" in d) {
      const vals = (Array.isArray(d.scale) ? d.scale : [d.scale]).map(toNum).filter((x) => x != null);
      const cur = arr(r.catch_results_scale);
      const next = cur.slice();
      next[roundIndex] = vals.length > 0 ? r3(vals.reduce((a, b) => a + b, 0)) : null;
      put("catch_results_scale", cur, next);
      // the list of the weights is kept only when there are several scale fish
      const curL = lists(r.catch_scale_fish);
      const nextL = curL.slice();
      nextL[roundIndex] = vals.length > 1 ? vals : null;
      if (nextL.every((x) => x == null)) {
        if (curL.some((x) => x != null)) { upd.catch_scale_fish = JSON.stringify(nextL); changed = true; }
      } else put("catch_scale_fish", curL, nextL);
    }
    if (changed) updates.push(upd);
  }
  return updates;
}
