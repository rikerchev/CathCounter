// v7.042 — random composition of the teams of a team competition ("Разпредели случайно") with the conditions of the organizer:
//   - the size of a team is chosen beforehand (2-20, see competitionRounds.js); the number of the teams = ceil(participants / size)
//     (at least 2); when the participants do not divide evenly the teams are as even as possible (the sizes differ by 1);
//   - "together": a group of ANY size (2 .. the places of a team) that must be in ONE team;
//   - "apart": a group of ANY size (2 .. the number of the teams): no two of them in one team.
// Everything is by the ids of the registrations. Pure functions (no React, no network); `rng` can be given for tests.

export const GEN = {
  FEW: "FEW", // fewer than 2 participants
  TOGETHER_BIG: "TOGETHER_BIG", // a "together" group does not fit in any team
  APART_BIG: "APART_BIG", // an "apart" group is larger than the number of the teams
  CONFLICT: "CONFLICT", // two people are both "together" and "apart"
  IMPOSSIBLE: "IMPOSSIBLE", // no arrangement found
};

export const MIN_GROUP = 2;

export function teamCountFor(participants, size) {
  const n = Math.max(0, Math.floor(Number(participants) || 0));
  const s = Math.max(1, Math.floor(Number(size) || 1));
  return Math.max(2, Math.ceil(n / s));
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// groups (arrays of ids) -> only the ids that exist, without duplicates, at least 2 left
export function cleanGroups(groups, ids) {
  const have = new Set(ids);
  const out = [];
  for (const g of Array.isArray(groups) ? groups : []) {
    if (!Array.isArray(g)) continue;
    const m = [...new Set(g.map(String))].filter((x) => have.has(x));
    if (m.length >= MIN_GROUP) out.push(m);
  }
  return out;
}

// "together" groups that share a person are one group
function mergeTogether(groups) {
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const g of groups) for (const x of g) if (!parent.has(x)) parent.set(x, x);
  for (const g of groups) for (const x of g.slice(1)) { const a = find(g[0]), b = find(x); if (a !== b) parent.set(a, b); }
  const by = new Map();
  for (const x of parent.keys()) { const r = find(x); if (!by.has(r)) by.set(r, []); by.get(r).push(x); }
  return [...by.values()];
}

// generateTeams({ ids, size, together, apart, teamCount?, rng? }) ->
//   { ok: true, teams: [[id, ...], ...] } | { ok: false, error: GEN.*, n?, max? }
export function generateTeams({ ids, size, together = [], apart = [], teamCount, rng = Math.random }) {
  const all = [...new Set((ids || []).map(String))];
  const n = all.length;
  if (n < 2) return { ok: false, error: GEN.FEW };
  const T = teamCount && teamCount >= 2 ? Math.floor(teamCount) : teamCountFor(n, size);
  const base = Math.floor(n / T), extra = n % T;
  const maxCap = base + (extra > 0 ? 1 : 0);
  const caps = shuffle(Array.from({ length: T }, (_, i) => base + (i < extra ? 1 : 0)), rng);

  const tg = mergeTogether(cleanGroups(together, all));
  const ap = cleanGroups(apart, all);
  for (const g of tg) if (g.length > maxCap) return { ok: false, error: GEN.TOGETHER_BIG, n: g.length, max: maxCap };
  for (const g of ap) if (g.length > T) return { ok: false, error: GEN.APART_BIG, n: g.length, max: T };
  const conflicts = new Map(all.map((x) => [x, new Set()]));
  for (const g of ap) for (const a of g) for (const b of g) if (a !== b) conflicts.get(a).add(b);
  for (const g of tg) for (const a of g) for (const b of g) if (a !== b && conflicts.get(a).has(b)) return { ok: false, error: GEN.CONFLICT };

  const inTg = new Set(tg.flat());
  const units = [...tg, ...all.filter((x) => !inTg.has(x)).map((x) => [x])];

  for (let attempt = 0; attempt < 40; attempt++) {
    // the big and the most restricted units first (random among equal), so the search ends quickly
    const order = shuffle(units, rng).sort((a, b) => (b.length - a.length) || (conflictsOf(b) - conflictsOf(a)));
    function conflictsOf(u) { let c = 0; for (const x of u) c += conflicts.get(x).size; return c; }
    const teams = Array.from({ length: T }, () => ({ members: [], set: new Set() }));
    let nodes = 0;
    const fits = (team, i, u) => team.members.length + u.length <= caps[i] && !u.some((x) => [...conflicts.get(x)].some((y) => team.set.has(y)));
    const place = (k) => {
      if (k === order.length) return true;
      if (++nodes > 20000) return false;
      const u = order[k];
      for (const i of shuffle(teams.map((_, j) => j), rng)) {
        const team = teams[i];
        if (!fits(team, i, u)) continue;
        u.forEach((x) => { team.members.push(x); team.set.add(x); });
        if (place(k + 1)) return true;
        u.forEach((x) => { team.members.pop(); team.set.delete(x); });
      }
      return false;
    };
    if (place(0)) return { ok: true, teams: teams.map((t) => shuffle(t.members, rng)) };
  }
  return { ok: false, error: GEN.IMPOSSIBLE };
}

// the conditions that a given composition (assign: { id: teamId }) breaks
export function ruleViolations(assign, together = [], apart = []) {
  const out = [];
  for (const g of together) {
    const teams = new Set(g.map((x) => assign[x] || ""));
    if (teams.size > 1 || teams.has("")) out.push({ kind: "together", ids: g });
  }
  for (const g of apart) {
    const seen = new Map();
    let bad = false;
    for (const x of g) { const t = assign[x] || ""; if (!t) continue; if (seen.has(t)) bad = true; seen.set(t, x); }
    if (bad) out.push({ kind: "apart", ids: g });
  }
  return out;
}
