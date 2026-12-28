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
//   - equal total: the criteria of config.tiebreak in the order the organizer set (default: most 1st places, then 2nd,
//     then 3rd in the counted rounds, then the heavier total catch of the counted rounds, then the better place in the last
//     round both took part in); what is still equal is a shared place;
//   - v6.049: the participant and the team are identified by a PERMANENT IDENTIFIER kept in the league (config.players /
//     config.teams: { id, name, aliases }): every name written in a round that is the name or an alias of an entry belongs
//     to it, so a changed name or a different spelling in another round does not split the results. A name that is in
//     the registry of nobody is identified by its normalized text (case and extra spaces do not matter) until the
//     organizer merges it or gives it an identifier (see mergeIdentity / renameIdentity).
import { rankByPenaltyAndWeight, parseCatchResults } from "./competitionResults";
import { teamStandings } from "./competitionTeams";
import { competitionFinished } from "./competitionOver";
import { parseSponsors } from "./sponsorBanners";

export const LEAGUE_SYSTEMS = ["points", "classic", "french", "percent", "weight"];
export const LEAGUE_STANDINGS = ["individual", "team", "both"];
// the criteria of the tie-break (the organizer orders and switches them); a tie that remains is a shared place
export const TIEBREAK_KEYS = ["wins1", "wins2", "wins3", "weight", "lastRound"];
export const DEFAULT_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const MAX_LEAGUE_ROUNDS = 30;

const money = (v, max = 1000000) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? Math.round(Math.min(n, max) * 100) / 100 : 0; };
function parseFinance(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const pct = o.prizePct === undefined || o.prizePct === null || o.prizePct === "" ? 100 : Math.min(100, money(o.prizePct, 100));
  return {
    fee: money(o.fee),
    teamFee: money(o.teamFee),
    currency: String(o.currency || "EUR").trim().slice(0, 6) || "EUR",
    prizePct: pct,
    sponsors: (Array.isArray(o.sponsors) ? o.sponsors : []).filter((x) => x && typeof x.name === "string" && x.name.trim()).map((x) => ({ name: x.name.trim().slice(0, 60), amount: money(x.amount) })).slice(0, 20),
    prizes: (Array.isArray(o.prizes) ? o.prizes : []).map((x) => money(x, 100)).slice(0, 10),
  };
}

function parseMemberList(raw) {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = null; } }
  return (Array.isArray(v) ? v : [])
    .filter((m) => m && typeof m === "object" && typeof m.name === "string" && m.name.trim())
    .map((m) => ({ name: m.name.trim().slice(0, 120), phone: "" }))
    .slice(0, 500);
}

/** The registrations that count: those the organizer has not left waiting (a waiting one is not in a standing, a list or a message). */
export const activeMembers = (members) => (members || []).filter((m) => m && m.status !== "pending");

export function parseLeagueConfig(json) {
  let raw = json;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const o = raw && typeof raw === "object" ? raw : {};
  const points = Array.isArray(o.points) ? o.points.map(Number).filter((n) => Number.isFinite(n) && n >= 0).slice(0, 100) : [];
  const best = Math.round(Number(o.best));
  const ident = (list) => (Array.isArray(list) ? list : [])
    .filter((e) => e && typeof e.id === "string" && e.id && typeof e.name === "string" && e.name.trim())
    .map((e) => ({ id: e.id, name: e.name.trim(), aliases: (Array.isArray(e.aliases) ? e.aliases : []).filter((a) => typeof a === "string" && a.trim()).map((a) => a.trim()) }))
    .slice(0, 500);
  return {
    players: ident(o.players),
    teams: ident(o.teams),
    standing: LEAGUE_STANDINGS.includes(o.standing) ? o.standing : "individual",
    system: LEAGUE_SYSTEMS.includes(o.system) ? o.system : "points",
    points: points.length > 0 ? points : DEFAULT_POINTS.slice(),
    counting: o.counting === "best" ? "best" : "all",
    best: Number.isFinite(best) && best >= 1 ? Math.min(best, MAX_LEAGUE_ROUNDS) : 1,
    // v6.050 — the order of the tie-break criteria (a missing list = all of them in the default order, [] = none)
    tiebreak: Array.isArray(o.tiebreak) ? [...new Set(o.tiebreak.filter((k) => TIEBREAK_KEYS.includes(k)))] : TIEBREAK_KEYS.slice(),
    // v6.051 — registration: "open" = everybody who takes part in a round is in the general standing; "season" = only the
    // participants / teams registered for the season (LeagueMember); lateJoin = they may still register after the season started
    registration: o.registration === "season" ? "season" : "open",
    lateJoin: o.lateJoin !== false,
    // v6.053 — the series / division (not rules: they may be changed any time): leagues of one series are the seasons and the
    // divisions of one tournament (level 1 = the highest division, 0 = no division); promote / relegate = how many move
    series: String(o.series || "").trim().slice(0, 60),
    season: String(o.season || "").trim().slice(0, 30),
    level: Math.min(9, Math.max(0, Math.round(Number(o.level)) || 0)),
    promote: Math.min(20, Math.max(0, Math.round(Number(o.promote)) || 0)),
    relegate: Math.min(20, Math.max(0, Math.round(Number(o.relegate)) || 0)),
    // v6.054 — the awards the organizer gives by hand: [{ title, winner }]
    awards: (Array.isArray(o.awards) ? o.awards : [])
      .filter((a) => a && typeof a.title === "string" && a.title.trim())
      .map((a) => ({ title: a.title.trim().slice(0, 60), winner: String(a.winner || "").trim().slice(0, 80) }))
      .slice(0, 20),
    // v6.056 — an archived league (a finished season) is closed: no new rounds / registrations, listed in the archive
    archived: o.archived === true,
    // v6.055 — the money of the league (not rules; a record only - the app does not handle any payment):
    // fee per participant / team, the part of the collected fees that goes to the prize fund, sponsors, the shares of the prize fund by place
    finance: parseFinance(o.finance),
    // v6.102 — approval of every registration in the league by the organizer (not rules): "manual" = a registration waits; memberList = the names that are approved at once
    approval: o.approval === "manual" ? "manual" : "",
    // v6.103 — the organizer has closed the registration: no new registrations of ordinary users, neither in the league nor in its rounds (not rules)
    registrationClosed: o.registrationClosed === true,
    memberList: parseMemberList(o.memberList),
    // v7.048 — the sponsor banners of the league ({ seconds, items }; not rules: they may be changed any time, even in the middle of the season)
    sponsorBanners: parseSponsors(o.sponsorBanners),
    // v6.050 — the version of the regulation (raised by the server on every change of the rules)
    version: Number(o.version) >= 1 ? Math.round(Number(o.version)) : 1,
  };
}

// The rules part of a config (what the version and the lock are about)
export function leagueRules(cfg) {
  const c = parseLeagueConfig(cfg);
  return { standing: c.standing, system: c.system, points: c.points, counting: c.counting, best: c.best, tiebreak: c.tiebreak, registration: c.registration, lateJoin: c.lateJoin };
}
export const sameRules = (a, b) => JSON.stringify(leagueRules(a)) === JSON.stringify(leagueRules(b));

// The regulation is locked from the start of the season: a round has started (its date has come) or has finished.
export function leagueLocked(rounds, now = Date.now()) {
  return (rounds || []).some((c) => {
    if (c.status === "completed") return true;
    const d = c.date ? new Date(c.date).getTime() : NaN;
    return Number.isFinite(d) && d <= now;
  });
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

// ---- permanent identifiers of the participants (kind "player") and of the teams (kind "team") ----
const listOf = (cfg, kind) => (kind === "team" ? cfg.teams : cfg.players);
const withList = (cfg, kind, list) => (kind === "team" ? { ...cfg, teams: list } : { ...cfg, players: list });
export const isRegistered = (key) => !String(key).startsWith("n:");

// { key, name }: key = the id of the entry of the registry whose name / alias is `name`, else "n:" + the normalized name
export function resolveIdentity(cfg, kind, name) {
  const n = normKey(name);
  for (const e of listOf(cfg, kind)) {
    if (normKey(e.name) === n || e.aliases.some((a) => normKey(a) === n)) return { key: e.id, name: e.name };
  }
  return { key: `n:${n}`, name: String(name || "").trim() };
}

export function newIdentityId(kind, cfg) {
  const used = new Set(listOf(cfg, kind).map((e) => e.id));
  const pre = kind === "team" ? "tm" : "pl";
  for (let i = 0; i < 1000; i++) {
    const id = `${pre}_${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(id)) return id;
  }
  return `${pre}_${Date.now().toString(36)}`;
}

// every name written in the rounds, joined by identifier: [{ key, name, seen: [the names as written] }]
export function detectedIdentities(cfg, kind, comps, regs) {
  const map = new Map();
  const add = (written) => {
    const w = String(written || "").trim();
    if (!w) return;
    const id = resolveIdentity(cfg, kind, w);
    if (!map.has(id.key)) map.set(id.key, { key: id.key, name: id.name, seen: [] });
    const row = map.get(id.key);
    if (!row.seen.includes(w)) row.seen.push(w);
  };
  for (const e of listOf(cfg, kind)) map.set(e.id, { key: e.id, name: e.name, seen: [] });
  if (kind === "team") {
    for (const comp of comps || []) {
      let tc = null;
      try { tc = typeof comp.team_config === "string" && comp.team_config ? JSON.parse(comp.team_config) : null; } catch { tc = null; }
      for (const t of (tc && tc.teams) || []) add(t.name);
    }
  } else {
    for (const r of regs || []) if (r.status !== "cancelled" && r.slot_type !== "reserve") add(r.participant_name);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// give the name of a detected row an identifier (when it has none) and set its display name
export function renameIdentity(cfg, kind, row, newName) {
  const name = String(newName || "").trim();
  if (!name) return cfg;
  const list = listOf(cfg, kind);
  if (isRegistered(row.key)) return withList(cfg, kind, list.map((e) => (e.id === row.key ? { ...e, name, aliases: [...new Set([...e.aliases, ...(e.name !== name ? [e.name] : [])])] } : e)));
  const id = newIdentityId(kind, cfg);
  return withList(cfg, kind, [...list, { id, name, aliases: [...new Set([...row.seen, row.name].filter((x) => normKey(x) !== normKey(name)))] }]);
}

// the row `from` is the same participant / team as the row `into`: all its names become aliases of `into`
export function mergeIdentity(cfg, kind, from, into) {
  if (!from || !into || from.key === into.key) return cfg;
  let next = cfg;
  if (!isRegistered(into.key)) {
    const id = newIdentityId(kind, next);
    next = withList(next, kind, [...listOf(next, kind), { id, name: into.name, aliases: [...new Set(into.seen.filter((x) => normKey(x) !== normKey(into.name)))] }]);
    into = { ...into, key: id };
  }
  const moved = [...new Set([...from.seen, from.name])];
  const fromEntry = listOf(next, kind).find((e) => e.id === from.key);
  if (fromEntry) moved.push(fromEntry.name, ...fromEntry.aliases);
  const list = listOf(next, kind)
    .filter((e) => e.id !== from.key)
    .map((e) => (e.id === into.key ? { ...e, aliases: [...new Set([...e.aliases, ...moved].filter((x) => normKey(x) !== normKey(e.name)))] } : e));
  return withList(next, kind, list);
}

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

// The competitions that are rounds of the league: the accepted LeagueRound records joined with their competitions. The
// competition gets league_id / league_round of the record (the number of the round is the one of the record).
export function leagueCompsFor(league, roundRecords, comps) {
  if (!league) return [];
  const byId = new Map((comps || []).map((c) => [c.id, c]));
  const out = [];
  const used = new Set();
  for (const r of roundRecords || []) {
    if (r.league_id !== league.id || r.status !== "accepted" || !r.competition_id || used.has(r.competition_id)) continue;
    const c = byId.get(r.competition_id);
    if (!c || c.status === "cancelled") continue;
    used.add(r.competition_id);
    out.push({ ...c, league_id: league.id, league_round: String(r.round_no || "") });
  }
  return out;
}

export const nextLeagueRound = (league, comps) => {
  const used = leagueRoundsOf(league, comps).map((c) => Number(c.league_round) || 0);
  return Math.max(0, ...used) + 1;
};

// the result of one competition for the league: [{ key, name, place, penalty, weight }]
function roundEntries(kind, comp, regs, cfg) {
  const roundsCount = Math.max(1, (comp && comp.rounds_count) || 1);
  if (kind === "team") {
    const st = teamStandings(comp, regs);
    if (!st) return [];
    const out = [];
    const seenTeams = new Set();
    for (const row of st.rows) {
      if (row.rank == null) continue;
      const id = resolveIdentity(cfg, "team", row.team.name);
      if (!id.key || seenTeams.has(id.key)) continue;
      seenTeams.add(id.key);
      out.push({ key: id.key, name: id.name, place: row.rank, penalty: row.total, weight: row.weight });
    }
    return out;
  }
  const main = (regs || []).filter((r) => r.competition_id === comp.id && r.status !== "cancelled" && r.slot_type !== "reserve");
  const seen = new Set();
  const out = [];
  for (const r of rankByPenaltyAndWeight(main, roundsCount, comp)) {
    const id = resolveIdentity(cfg, "player", r.participant_name);
    if (!normKey(r.participant_name) || seen.has(id.key)) continue;
    seen.add(id.key);
    out.push({ key: id.key, name: id.name, place: r.rank, penalty: r.penalty, weight: r.total });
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
function board(kind, cfg, rounds, members = []) {
  const lowerBetter = cfg.system === "classic";
  const prepared = rounds.map((r) => {
    const entries = r.state === "pending" ? [] : roundEntries(kind, r.comp, r.regs, cfg);
    const state = entries.length === 0 ? "pending" : r.state;
    return { comp: r.comp, state, entries };
  });
  const doneIdx = prepared.map((r, i) => (r.state === "done" ? i : -1)).filter((i) => i >= 0);
  // v6.051 — registration for the season: only the registered participants / teams are in the standing (even before any result)
  const season = cfg.registration === "season";
  const memberKind = kind === "team" ? "team" : "player";
  const registered = new Map();
  if (season) {
    for (const m of members || []) {
      if (m.kind !== memberKind || m.status === "withdrawn" || !normKey(m.name)) continue;
      const id = resolveIdentity(cfg, memberKind, m.name);
      if (!registered.has(id.key)) registered.set(id.key, { key: id.key, name: id.name });
    }
  }
  const people = new Map(registered);
  for (const i of doneIdx) {
    for (const e of prepared[i].entries) if (!people.has(e.key) && (!season || registered.has(e.key))) people.set(e.key, { key: e.key, name: e.name });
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
  const tie = {
    wins1: (a, b) => b.wins[0] - a.wins[0],
    wins2: (a, b) => b.wins[1] - a.wins[1],
    wins3: (a, b) => b.wins[2] - a.wins[2],
    weight: (a, b) => b.weight - a.weight,
    lastRound: (a, b) => {
      for (let i = doneIdx.length - 1; i >= 0; i--) {
        const x = a.cells[doneIdx[i]];
        const y = b.cells[doneIdx[i]];
        if (x.played && y.played && x.place !== y.place) return x.place - y.place;
      }
      return 0;
    },
  };
  const cmp = (a, b) => {
    if (a.total !== b.total) return lowerBetter ? a.total - b.total : b.total - a.total;
    for (const k of cfg.tiebreak) {
      const d = tie[k](a, b);
      if (d !== 0) return d;
    }
    return 0;
  };
  rows.sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
  rows.forEach((row, i) => {
    row.rank = doneIdx.length === 0 ? null : i > 0 && cmp(rows[i - 1], row) === 0 ? rows[i - 1].rank : i + 1;
  });
  return { rows, rounds: prepared.map((r) => ({ comp: r.comp, state: r.state })), doneCount: doneIdx.length, lowerBetter };
}

// The general standing(s) of a league. `comps` = competitions (any), `regs` = registrations of the league's competitions.
function roundsOf(league, comps, regs, now) {
  return leagueRoundsOf(league, comps).map((comp) => {
    const own = (regs || []).filter((r) => r.competition_id === comp.id);
    return { comp, regs: own, state: competitionFinished(comp, now) ? "done" : "running" };
  });
}

export function leagueStandings(league, comps, regs, now = Date.now(), members = []) {
  const cfg = parseLeagueConfig(league && league.config);
  const rounds = roundsOf(league, comps, regs, now);
  return {
    cfg,
    rounds: rounds.map((r) => r.comp),
    individual: cfg.standing === "team" ? null : board("individual", cfg, rounds, members),
    team: cfg.standing === "individual" ? null : board("team", cfg, rounds, members),
  };
}

// v6.051 — the dynamics of the general standing: the standing (points and place) after each finished round, under the same
// rules (counting of the best K results, tie-break). { labels: [the numbers of the finished rounds], series: [{ key, name,
// points: [...], ranks: [...] }] } for the participants of the final standing, in its order; null when fewer than 2 rounds are finished.
export function leagueProgress(league, comps, regs, now = Date.now(), members = []) {
  const cfg = parseLeagueConfig(league && league.config);
  const rounds = roundsOf(league, comps, regs, now);
  const doneIdx = rounds.map((r, i) => (r.state === "done" ? i : -1)).filter((i) => i >= 0);
  const one = (kind) => {
    const final = board(kind, cfg, rounds, members);
    if (final.doneCount < 2) return null;
    const steps = doneIdx.map((idx) => board(kind, cfg, rounds.slice(0, idx + 1), members));
    const series = final.rows.map((row) => ({
      key: row.key,
      name: row.name,
      points: steps.map((b) => { const r = b.rows.find((x) => x.key === row.key); return r ? r.total : 0; }),
      ranks: steps.map((b) => { const r = b.rows.find((x) => x.key === row.key); return r ? r.rank : null; }),
    }));
    return { labels: doneIdx.map((i) => Number(rounds[i].comp.league_round) || i + 1), series, lowerBetter: final.lowerBetter };
  };
  return {
    individual: cfg.standing === "team" ? null : one("individual"),
    team: cfg.standing === "individual" ? null : one("team"),
  };
}

// v6.052 — the CHAMPIONSHIP CALCULATOR: what is still possible with the rounds that are left (planned rounds minus the finished
// ones). Only for the systems where the best result of a round is known (league points: the 1st place; percent: 100) -
// for the others (classic, french, weight) a round has no known best/worst result, so nothing can be guaranteed.
//   max     - the total if the participant wins all the remaining rounds (the best-K rule applied);
//   clinched - his total (it can not fall) is more than the max of everybody else: the title is decided;
//   out      - his max is less than the total of the leader: he can not even tie;
//   alive    - otherwise (equal max = can tie: the tie-break decides).
export function leagueTitleCalc(league, comps, regs, now = Date.now(), members = []) {
  const cfg = parseLeagueConfig(league && league.config);
  const rounds = roundsOf(league, comps, regs, now);
  const planned = Math.max(Number(league && league.rounds_count) || 0, rounds.length);
  const one = (kind) => {
    const b = board(kind, cfg, rounds, members);
    if (b.rows.length === 0 || b.doneCount === 0) return null;
    const remaining = Math.max(0, planned - b.doneCount);
    const per = cfg.system === "points" ? (cfg.points[0] ?? 0) : cfg.system === "percent" ? 100 : null;
    if (per == null) return { supported: false, remaining, rows: [] };
    const agg = (vals) => {
      const v = vals.slice().sort((x, y) => y - x);
      return round2((cfg.counting === "best" ? v.slice(0, cfg.best) : v).reduce((s, x) => s + x, 0));
    };
    const rows = b.rows.map((row) => {
      const vals = row.cells.filter((c) => c.state === "done").map((c) => c.value);
      return { key: row.key, name: row.name, rank: row.rank, total: row.total, max: agg([...vals, ...Array(remaining).fill(per)]) };
    });
    const leaderTotal = Math.max(...rows.map((r) => r.total));
    for (const r of rows) {
      const othersMax = Math.max(-Infinity, ...rows.filter((x) => x.key !== r.key).map((x) => x.max));
      if (remaining === 0) r.status = r.rank === 1 ? "clinched" : "out";
      else if (r.total > othersMax) r.status = "clinched";
      else if (r.max < leaderTotal) r.status = "out";
      else r.status = "alive";
      r.behind = round2(leaderTotal - r.total);
    }
    const champs = rows.filter((r) => r.status === "clinched");
    return { supported: true, remaining, per, rows, decided: champs.length > 0, champions: champs.map((r) => r.name), contenders: rows.filter((r) => r.status !== "out").length };
  };
  return {
    individual: cfg.standing === "team" ? null : one("individual"),
    team: cfg.standing === "individual" ? null : one("team"),
  };
}

// v6.053 — DIVISIONS: the leagues of one series (same series name, case and spaces do not matter), the newest season first, the
// higher division first.
export function seriesLeagues(league, leagues) {
  const cfg = parseLeagueConfig(league && league.config);
  if (!cfg.series) return [];
  return (leagues || [])
    .map((l) => ({ league: l, cfg: parseLeagueConfig(l.config) }))
    .filter((x) => normKey(x.cfg.series) === normKey(cfg.series))
    .sort((a, b) => b.cfg.season.localeCompare(a.cfg.season) || (a.cfg.level || 99) - (b.cfg.level || 99) || String(a.league.name).localeCompare(String(b.league.name)));
}

// Who moves between the divisions according to the standing: the best `promote` go up (never from level 1), the worst `relegate`
// go down (not the same participant). `complete` = every planned round is finished; `tie` = the cut goes through a shared place.
export function divisionMoves(league, comps, regs, now = Date.now(), members = []) {
  const cfg = parseLeagueConfig(league && league.config);
  const st = leagueStandings(league, comps, regs, now, members);
  const one = (kind, b) => {
    if (!b) return null;
    const ranked = b.rows.filter((r) => r.rank != null);
    const planned = Number(league && league.rounds_count) || b.rounds.length;
    const pick = (r) => ({ key: r.key, name: r.name, rank: r.rank });
    const up = cfg.level > 1 ? ranked.slice(0, cfg.promote) : [];
    const rest = ranked.filter((r) => !up.some((u) => u.key === r.key));
    const down = cfg.relegate > 0 ? rest.slice(-cfg.relegate) : [];
    const tieUp = up.length > 0 && ranked.length > up.length && ranked[up.length].rank === up[up.length - 1].rank;
    const firstDown = down.length > 0 ? rest.indexOf(down[0]) : -1;
    const tieDown = firstDown > 0 && rest[firstDown - 1].rank === down[0].rank;
    return { kind, complete: b.doneCount > 0 && b.doneCount >= planned, up: up.map(pick), down: down.map(pick), tie: tieUp || tieDown };
  };
  return { individual: one("player", st.individual), team: one("team", st.team) };
}

// v6.054 — SEASONAL AWARDS, computed from the results (the organizer adds his own by hand in config.awards):
//   the podium of the general standing; most wins of a round; biggest total catch; most consistent (every finished round played,
//   the best average place); the biggest fish; the biggest climb in the standing (first finished round -> now).
// `final` = every planned round is finished. Ties give several names.
export function leagueAwards(league, comps, regs, now = Date.now(), members = []) {
  const cfg = parseLeagueConfig(league && league.config);
  const rounds = roundsOf(league, comps, regs, now);
  const planned = Number(league && league.rounds_count) || rounds.length;
  const top = (list, score, minimum = 0, lower = false) => {
    const scored = list.map((x) => ({ x, v: score(x) })).filter((e) => e.v != null && Number.isFinite(e.v) && (lower || e.v > minimum));
    if (scored.length === 0) return null;
    const best = lower ? Math.min(...scored.map((e) => e.v)) : Math.max(...scored.map((e) => e.v));
    return { names: scored.filter((e) => e.v === best).map((e) => e.x.name), value: best };
  };
  const one = (kind) => {
    const b = board(kind, cfg, rounds, members);
    if (b.doneCount === 0 || b.rows.length === 0) return null;
    const podium = [1, 2, 3].map((place) => ({ place, names: b.rows.filter((r) => r.rank === place).map((r) => r.name) })).filter((p) => p.names.length > 0);
    const out = { kind, final: b.doneCount >= planned, podium, awards: [] };
    if (kind === "team") return out;
    const doneCells = (r) => r.cells.filter((c) => c.state === "done");
    const add = (key, res, extra = {}) => { if (res) out.awards.push({ key, names: res.names, value: res.value, ...extra }); };
    add("mostWins", top(b.rows, (r) => doneCells(r).filter((c) => c.played && c.place === 1).length));
    add("mostWeight", top(b.rows, (r) => round2(doneCells(r).reduce((s, c) => s + (c.weight || 0), 0))));
    if (b.doneCount >= 2) add("steady", top(b.rows.filter((r) => doneCells(r).every((c) => c.played)), (r) => round2(doneCells(r).reduce((s, c) => s + c.place, 0) / b.doneCount), 0, true));
    // the biggest fish of a round (catch_big) by identity
    const big = [];
    for (const r of rounds) {
      if (r.state !== "done") continue;
      for (const reg of r.regs) {
        if (reg.status === "cancelled" || reg.slot_type === "reserve") continue;
        const w = Math.max(0, ...parseCatchResults(reg.catch_big).filter((x) => typeof x === "number" && x > 0));
        if (w <= 0) continue;
        const id = resolveIdentity(cfg, "player", reg.participant_name);
        if (!normKey(reg.participant_name) || !b.rows.some((row) => row.key === id.key)) continue;
        big.push({ name: id.name, v: w });
      }
    }
    add("bigFish", top(big, (x) => x.v));
    const pr = leagueProgress(league, comps, regs, now, members).individual;
    if (pr) {
      add("climber", top(pr.series.map((s) => ({ name: s.name, gain: (s.ranks.find((x) => x != null) ?? 0) - (s.ranks[s.ranks.length - 1] ?? 0), had: s.ranks.find((x) => x != null) != null })).filter((s) => s.had), (s) => s.gain));
    }
    return out;
  };
  return {
    individual: cfg.standing === "team" ? null : one("player"),
    team: cfg.standing === "individual" ? null : one("team"),
    custom: cfg.awards,
  };
}

// v6.055 — the FINANCE of a league: what the participants owe (fee per participant / team), what was paid (payments = records of
// money the organizer received), the prize fund (the part of the collected fees + the sponsors) and its shares by place.
//   members  - [{ kind: "player"|"team", name }] who owes a fee; payments - [{ kind, member_name, amount }];
//   winners  - optional: [names of the 1st place, of the 2nd, ...] to put names beside the prizes.
export function leagueFinance(league, members, payments, winners = []) {
  const cfg = parseLeagueConfig(league && league.config);
  const f = cfg.finance;
  const keyOf = (kind, name) => `${kind}:${resolveIdentity(cfg, kind, name).key}`;
  const rows = new Map();
  for (const m of members || []) {
    const kind = m.kind === "team" ? "team" : "player";
    if (m.status === "withdrawn" || !normKey(m.name)) continue;
    const k = keyOf(kind, m.name);
    if (!rows.has(k)) rows.set(k, { key: k, kind, name: resolveIdentity(cfg, kind, m.name).name, due: kind === "team" ? f.teamFee : f.fee, paid: 0, member: true });
  }
  for (const p of payments || []) {
    const kind = p.kind === "team" ? "team" : "player";
    if (!normKey(p.member_name)) continue;
    const k = keyOf(kind, p.member_name);
    if (!rows.has(k)) rows.set(k, { key: k, kind, name: resolveIdentity(cfg, kind, p.member_name).name, due: 0, paid: 0, member: false });
    rows.get(k).paid = round2(rows.get(k).paid + (Number(p.amount) || 0));
  }
  const list = [...rows.values()].map((r) => ({ ...r, balance: round2(r.due - r.paid), status: r.paid <= 0 ? (r.due > 0 ? "unpaid" : "none") : r.paid < r.due ? "partial" : r.paid > r.due ? "over" : "paid" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const expected = round2(list.reduce((s, r) => s + r.due, 0));
  const collected = round2(list.reduce((s, r) => s + r.paid, 0));
  const outstanding = round2(list.reduce((s, r) => s + Math.max(0, r.due - r.paid), 0));
  const sponsorsTotal = round2(f.sponsors.reduce((s, x) => s + x.amount, 0));
  const prizeFund = round2((collected * f.prizePct) / 100 + sponsorsTotal);
  const prizeFundExpected = round2((expected * f.prizePct) / 100 + sponsorsTotal);
  const payouts = f.prizes.map((pct, i) => ({ place: i + 1, pct, amount: round2((prizeFund * pct) / 100), amountExpected: round2((prizeFundExpected * pct) / 100), names: winners[i] || [] }));
  const pctSum = round2(f.prizes.reduce((s, x) => s + x, 0));
  return { currency: f.currency, fee: f.fee, teamFee: f.teamFee, rows: list, expected, collected, outstanding, sponsorsTotal, prizeFund, prizeFundExpected, payouts, pctSum, retained: round2(collected - (collected * f.prizePct) / 100) };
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
