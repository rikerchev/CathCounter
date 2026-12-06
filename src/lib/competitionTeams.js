// v6.045 — the team standings of a team competition (see competitionRounds.js for the data).
//   - the points of a team in a round = the sum of the points of its members in their sectors (classic: the places in the
//     sectors, FEWER is better; French: the points against the neighbours, MORE is better) - the same points as the
//     individual standings, see roundSectorPoints;
//   - a round of a team is COMPLETE when all its members have a result in it; only the rounds that are complete for ALL
//     the teams are counted in the standings (the others are shown, but do not decide yet);
//   - equal points: the heavier total catch (of the counted rounds), then the best round of the team (classic: the lowest
//     points, French: the highest), then a shared place.
import { roundSectorPoints, combinedResults, isFrench } from "./competitionResults";
import { parseTeamConfig } from "./competitionRounds";

const isMain = (r) => r.status !== "cancelled" && r.slot_type !== "reserve";

export function teamStandings(comp, regs) {
  const cfg = parseTeamConfig(comp && comp.team_config);
  if (!cfg) return null;
  const french = isFrench(comp);
  const roundsCount = Math.max(1, (comp && comp.rounds_count) || 1);
  const all = (regs || []).filter((r) => r.competition_id === comp.id && isMain(r));
  const rows = cfg.teams.map((team) => ({ team, members: all.filter((r) => r.team_id === team.id), rounds: [], total: 0, weight: 0, best: null, rank: null }));
  for (let i = 0; i < roundsCount; i++) {
    const pts = roundSectorPoints(all, i, comp);
    for (const row of rows) {
      const withPts = row.members.filter((m) => pts.has(m.id));
      const w = row.members.reduce((sum, m) => {
        const x = combinedResults(m)[i];
        return sum + (typeof x === "number" ? x : 0);
      }, 0);
      row.rounds.push({
        points: withPts.reduce((sum, m) => sum + pts.get(m.id), 0),
        weight: w,
        complete: row.members.length > 0 && withPts.length === row.members.length,
        counted: false,
      });
    }
  }
  const countedRounds = [];
  for (let i = 0; i < roundsCount; i++) {
    if (rows.length > 0 && rows.every((row) => row.rounds[i].complete)) {
      countedRounds.push(i);
      for (const row of rows) row.rounds[i].counted = true;
    }
  }
  for (const row of rows) {
    const counted = row.rounds.filter((x) => x.counted);
    row.total = counted.reduce((s, x) => s + x.points, 0);
    row.weight = counted.reduce((s, x) => s + x.weight, 0);
    row.best = counted.length === 0 ? null : french ? Math.max(...counted.map((x) => x.points)) : Math.min(...counted.map((x) => x.points));
  }
  const better = (a, b) => {
    if (a.total !== b.total) return french ? b.total - a.total : a.total - b.total;
    if (a.weight !== b.weight) return b.weight - a.weight;
    if (a.best !== b.best) return french ? b.best - a.best : a.best - b.best;
    return 0;
  };
  const sorted = rows.slice().sort(better);
  if (countedRounds.length > 0) {
    sorted.forEach((row, i) => {
      row.rank = i > 0 && better(sorted[i - 1], row) === 0 ? sorted[i - 1].rank : i + 1; // equal in everything = a shared place
    });
  }
  return { rows: sorted, countedRounds, roundsCount, french };
}
