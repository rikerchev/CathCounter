// v6.048 — CatchCount League: a league (season) of competitions with a GENERAL standing.
//
// The data:
//   - League (own table "leagues", created on first use by the server): name, rounds_count (planned number of
//     rounds = competitions) and `config` (JSON text, see parseLeagueConfig);
//   - Competition.league_id + Competition.league_round: the competition is round N of the league.
//
// The general standing is always DERIVED from the results of the rounds (never kept by hand), so a corrected result
// of a finished round changes it at once.
//
// The rules (all of them are the organizer's choice, none is an official rule of a federation):
//   - a round counts when it has results AND it is finished (competitionFinished); a round with results that is not
//     finished yet is shown as "running" and does not count; a round without results is "pending";
//   - the points of a participant (team) in a round depend on the league system:
//       points  - league points by the final place in the round (table configured by the organizer; more is better);
//       classic - the sector points of the round (fewer is better); a missed round = worst points of the round + 1;
//       french  - the French points of the round (more is better); a missed round = 0;
//       percent - the catch as a percent of the winner's catch in the round (more is better); a missed round = 0;
//       weight  - the catch in kg (more is better); a missed round = 0;
//   - counting: all the finished rounds, or only the K best results (the others are dropped, and a missed round is
//     dropped first because it is the worst result);
//   - equal total: most 1st places, then 2nd, then 3rd (in the counted rounds), then the heavier total catch of the
//     counted rounds, then the better place in the last round both took part in, then a shared place;
//   - the participant is identified by his name and the team by its name (case and extra spaces do not matter).
import { rankByPenaltyAndWeight } from "./competitionResults";
import { teamStandings } from "./competitionTeams";
import { competitionFinished } from "./competitionOver";

export const LEAGUE_SYSTEMS = ["points", "classic", "french", "percent", "weight"];
export const LEAGUE_STANDINGS = ["individual", "team", "both"];
export const DEFAULT_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const MAX_LEAGUE_ROUNDS = 30;

export function parseLeagueConfig(json) {
  let raw = json;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const o = raw && typeof raw === "object" ? raw : {};
  const points = Array.isArray(o.points) ? o.points.map(Number).filter((n) => Number.isFinite(n) && n >= 0).slice(0, 100) : [];
  const best = Math.round(Number(o.best));
  return {
    standing: LEAGUE_STANDINGS.includes(o.standing) ? o.standing : "individual",
    system: LEAGUE_SYSTEMS.includes(o.system) ? o.system : "points",
    points: points.length > 0 ? points : DEFAULT_POINTS.slice(),
    counting: o.counting === "best" ? "best" : "all",
    best: Number.isFinite(best) && best >= 1 ? Math.min(best, MAX_LEAGUE_ROUNDS) : 1,
  };
}

export function stringifyLeagueConfig(cfg) {
  const c = parseLeagueConfig(cfg);
  return JSON.stringify(c);
}

// "25, 18; 15 12" -> [25, 18, 15, 12]
export function parsePointsText(text) {
  return String(text || "")
    .split(/[\s,;]+/)
    .map((x) => Number(x.replace(",", ".")))
    .filter((n) => Number.isFinite(n) && n >= 0)
    .slice(0, 100);
}

export const pointsText = (points) => (points || []).join(", ");

export const normKey = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

const round2 = (n) => Math.round(n * 100) / 100;

// the competitions of the league in the order of the rounds (cancelled ones are not rounds)
export function leagueRoundsOf(league, comps) {
  if (!league) return [];
  return (comps || [])
    .filter((c) => c.league_id === league.id && c.status !== "cancelled")
    .sort((a, b) => {
      const ra = Number(a.league_round) || 9999;
      const rb = Number(b.league_round) || 9999;
      if (ra !== rb) return ra - rb;
      return String(a.date || "").localeCompare(String(b.date || ""));
    });
}

export const nextLeagueRound = (league, comps) => {
  const used = leagueRoundsOf(league, comps).map((c) => Number(c.league_round) || 0);
  return Math.max(0, ...used) + 1;
};

// the result of one competition for the league: [{ key, name, place, penalty, weight }]
function roundEntries(kind, comp, regs) {
  const roundsCount = Math.max(1, (comp && comp.rounds_count) || 1);
  if (kind === "team") {
    const st = teamStandings(comp, regs);
    if (!st) return [];
    return st.rows
      .filter((row) => row.rank != null)
      .map((row) => ({ key: normKey(row.team.name), name: row.team.name, place: row.rank, penalty: row.total, weight: row.weight }));
  }
  const main = (regs || []).filter((r) => r.competition_id === comp.id && r.status !== "cancelled" && r.slot_type !== "reserve");
  const seen = new Set();
  const out = [];
  for (const r of rankByPenaltyAndWeight(main, roundsCount, comp)) {
    const key = normKey(r.participant_name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name: r.participant_name, place: r.rank, penalty: r.penalty, weight: r.total });
  }
  return out;
}

function valueOf(cfg, e, entries) {
  switch (cfg.system) {
    case "points": return cfg.points[e.place - 1] ?? 0;
    case "classic":
    case "french": return e.penalty;
    case "percent": {
      const top = Math.max(0, ...entries.map((x) => x.weight));
      return top > 0 ? round2((e.weight / top) * 100) : 0;
    }
    default: return round2(e.weight);
  }
}

function missedValue(cfg, entries) {
  if (cfg.system === "classic") return Math.max(0, ...entries.map((x) => x.penalty)) + 1;
  return 0;
}

// the board of one kind ("individual" | "team")
function board(kind, cfg, rounds) {
  const lowerBetter = cfg.system === "classic";
  const prepared = rounds.map((r) => {
    const entries = r.state === "pending" ? [] : roundEntries(kind, r.comp, r.regs);
    const state = entries.length === 0 ? "pending" : r.state;
    return { comp: r.comp, state, entries };
  });
  const doneIdx = prepared.map((r, i) => (r.state === "done" ? i : -1)).filter((i) => i >= 0);
  const people = new Map();
  for (const i of doneIdx) {
    for (const e of prepared[i].entries) if (!people.has(e.key)) people.set(e.key, { key: e.key, name: e.name });
  }
  const rows = [];
  for (const p of people.values()) {
    const cells = prepared.map((r, i) => {
      if (r.state === "pending") return { state: "pending" };
      if (r.state === "running") {
        const e = r.entries.find((x) => x.key === p.key);
        return { state: "running", played: !!e, place: e ? e.place : null };
      }
      const e = r.entries.find((x) => x.key === p.key);
      if (!e) return { state: "done", played: false, place: null, weight: 0, value: missedValue(cfg, r.entries), counted: false };
      return { state: "done", played: true, place: e.place, weight: e.weight, value: valueOf(cfg, e, r.entries), counted: false };
    });
    let counted = doneIdx.slice();
    if (cfg.counting === "best" && counted.length > cfg.best) {
      counted = counted
        .slice()
        .sort((a, b) => (lowerBetter ? cells[a].value - cells[b].value : cells[b].value - cells[a].value) || a - b)
        .slice(0, cfg.best)
        .sort((a, b) => a - b);
    }
    for (const i of counted) cells[i].counted = true;
    const total = round2(counted.reduce((s, i) => s + cells[i].value, 0));
    const weight = round2(counted.reduce((s, i) => s + (cells[i].weight || 0), 0));
    const wins = [1, 2, 3].map((pl) => counted.filter((i) => cells[i].played && cells[i].place === pl).length);
    rows.push({ key: p.key, name: p.name, cells, total, weight, wins, played: counted.filter((i) => cells[i].played).length, rank: null });
  }
  const cmp = (a, b) => {
    if (a.total !== b.total) return lowerBetter ? a.total - b.total : b.total - a.total;
    for (let k = 0; k < 3; k++) if (a.wins[k] !== b.wins[k]) return b.wins[k] - a.wins[k];
    if (a.weight !== b.weight) return b.weight - a.weight;
    for (let i = doneIdx.length - 1; i >= 0; i--) {
      const x = a.cells[doneIdx[i]];
      const y = b.cells[doneIdx[i]];
      if (x.played && y.played && x.place !== y.place) return x.place - y.place;
    }
    return 0;
  };
  rows.sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
  rows.forEach((row, i) => {
    row.rank = i > 0 && cmp(rows[i - 1], row) === 0 ? rows[i - 1].rank : i + 1;
  });
  return { rows, rounds: prepared.map((r) => ({ comp: r.comp, state: r.state })), doneCount: doneIdx.length, lowerBetter };
}

// The general standing(s) of a league. `comps` = competitions (any), `regs` = registrations of the league's competitions.
export function leagueStandings(league, comps, regs, now = Date.now()) {
  const cfg = parseLeagueConfig(league && league.config);
  const rounds = leagueRoundsOf(league, comps).map((comp) => {
    const own = (regs || []).filter((r) => r.competition_id === comp.id);
    return { comp, regs: own, state: competitionFinished(comp, now) ? "done" : "running" };
  });
  return {
    cfg,
    rounds: rounds.map((r) => r.comp),
    individual: cfg.standing === "team" ? null : board("individual", cfg, rounds),
    team: cfg.standing === "individual" ? null : board("team", cfg, rounds),
  };
}

// problems the organizer should know about (shown in the dialog; none of them blocks saving)
export function leagueWarnings(league, comps) {
  const cfg = parseLeagueConfig(league && league.config);
  const rounds = leagueRoundsOf(league, comps);
  const out = [];
  if (rounds.length > (Number(league && league.rounds_count) || 0) && league && league.rounds_count) out.push("tooMany");
  if (cfg.standing !== "individual" && rounds.some((c) => !c.team_config)) out.push("noTeams");
  if ((cfg.system === "classic" && rounds.some((c) => c.scoring_system === "french")) || (cfg.system === "french" && rounds.some((c) => c.scoring_system !== "french"))) out.push("mixed");
  const nums = rounds.map((c) => Number(c.league_round) || 0);
  if (new Set(nums).size !== nums.length) out.push("sameNumber");
  return out;
}
