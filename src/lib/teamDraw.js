// v6.045 — the draw of a team competition in several rounds: "rotation + balance".
//   - the members of the teams are spread over the sectors as evenly as possible: when the number of the sectors equals
//     the number of the members of a team, every team has exactly one member in every sector (v6.047: any other number of
//     members is spread by the same rule - consecutive places of the order of the participants go to consecutive sectors,
//     so the sectors get the same number of participants, +-1);
//   - the members rotate: in every next round everybody moves to the next sector, so in S rounds everybody has fished in
//     every sector (the first round is random: the teams and the members of a team are shuffled);
//   - the boxes of a sector are given so that the end / near-end boxes, the same box and the same neighbours repeat as
//     little as possible (a team and a member are counted by the history of the previous rounds); of the equally good
//     arrangements one is taken at random.
// This is the own algorithm of the platform, not a rule of a federation.

export const ERR_FEW_TEAMS = "TEAM_FEW";
export const ERR_MEMBERS = "TEAM_MEMBERS";
export const ERR_SECTORS = "TEAM_SECTORS";
export const ERR_BOXES = "TEAM_BOXES";
export const ERR_UNASSIGNED = "TEAM_UNASSIGNED";

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// the kind of a box by its place in the sector: 2 = the end, 1 = next to the end, 0 = inside
export function boxKind(index, n) {
  if (n <= 1) return 0;
  if (index === 0 || index === n - 1) return 2;
  if (n > 3 && (index === 1 || index === n - 2)) return 1;
  return 0;
}

// teams: [{ id, members: [regId, ...] }]; sectors: [{ name, boxes: [label, ...] }]; rounds >= 1
// Returns { byReg: Map<regId, [{sector, box} per round]>, stats }.
export function drawTeamRounds({ teams, sectors, rounds, rng = Math.random }) {
  const list = (teams || []).filter((x) => x && x.members);
  const secs = (sectors || []).filter((s) => s && s.name && (s.boxes || []).length > 0);
  const S = secs.length;
  if (list.length < 2) throw new Error(ERR_FEW_TEAMS);
  const m = list[0].members.length;
  if (m < 1 || list.some((x) => x.members.length !== m)) throw new Error(ERR_MEMBERS); // every team has the same number of members
  if (S < 1) throw new Error(ERR_BOXES);
  const R = Math.max(1, rounds || 1);
  const N = list.length * m;
  // the number of the participants of a sector in a round (they all need a box of their own)
  for (let r = 0; r < R; r++) {
    for (let s = 0; s < S; s++) {
      const load = Math.floor(N / S) + ((((s - r) % S) + S) % S < N % S ? 1 : 0);
      if (load > secs[s].boxes.length) throw new Error(ERR_BOXES);
    }
  }
  const teamOrder = shuffle(list, rng);
  const order = new Map(list.map((tm) => [tm.id, shuffle(tm.members, rng)]));
  // slot p of the order: team k of the shuffled order, its member j
  const slots = [];
  teamOrder.forEach((tm, k) => order.get(tm.id).forEach((reg, j) => slots.push({ team: tm.id, reg, p: k * m + j })));
  const byReg = new Map();
  for (const tm of list) for (const id of tm.members) byReg.set(id, []);

  const teamEnd = new Map(), teamNear = new Map(), memEnd = new Map(), memNear = new Map(), sameBox = new Map(), neigh = new Map();
  const get = (m, k) => m.get(k) || 0;
  const bump = (m, k) => m.set(k, get(m, k) + 1);
  const pair = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  for (let r = 0; r < R; r++) {
    for (let s = 0; s < S; s++) {
      const sec = secs[s];
      const n = sec.boxes.length;
      // who fishes in this sector in this round: the slot p goes to the sector (p + r) mod S
      const here = slots.filter((x) => (x.p + r) % S === s);
      const T = here.length;
      if (T === 0) continue;
      const cost = (pos) => {
        // pos[i] = the index of the box of here[i]
        let c = 0;
        const at = new Map();
        for (let i = 0; i < T; i++) {
          const kind = boxKind(pos[i], n);
          const h = here[i];
          if (kind === 2) c += 10 * (2 * get(teamEnd, h.team) + 1) + 4 * (2 * get(memEnd, h.reg) + 1);
          else if (kind === 1) c += 3 * (2 * get(teamNear, h.team) + 1) + 1 * (2 * get(memNear, h.reg) + 1);
          c += 6 * get(sameBox, `${h.team}|${s}|${pos[i]}`);
          at.set(pos[i], h.team);
        }
        for (const [p, team] of at) {
          const other = at.get(p + 1);
          if (other) c += 4 * get(neigh, pair(team, other));
        }
        return c;
      };
      const idx = Array.from({ length: n }, (_, i) => i);
      let best = null, bestCost = Infinity;
      const trials = 300 + 40 * T;
      for (let k = 0; k < trials; k++) {
        const pos = shuffle(idx, rng).slice(0, T);
        const c = cost(pos);
        if (c < bestCost) { bestCost = c; best = pos; }
      }
      // local improvement: swap two teams, or move a team to a free box
      for (let k = 0; k < 300; k++) {
        const cand = best.slice();
        const i = Math.floor(rng() * T);
        if (rng() < 0.5 || T === 1) {
          const j = Math.floor(rng() * T);
          [cand[i], cand[j]] = [cand[j], cand[i]];
        } else {
          const free = idx.filter((x) => !cand.includes(x));
          if (free.length === 0) continue;
          cand[i] = free[Math.floor(rng() * free.length)];
        }
        const c = cost(cand);
        if (c < bestCost) { bestCost = c; best = cand; }
      }
      const at = new Map();
      here.forEach((h, i) => {
        const kind = boxKind(best[i], n);
        if (kind === 2) { bump(teamEnd, h.team); bump(memEnd, h.reg); }
        else if (kind === 1) { bump(teamNear, h.team); bump(memNear, h.reg); }
        bump(sameBox, `${h.team}|${s}|${best[i]}`);
        at.set(best[i], h.team);
        byReg.get(h.reg)[r] = { sector: sec.name, box: String(sec.boxes[best[i]]) };
      });
      for (const [p, team] of at) { const o = at.get(p + 1); if (o) bump(neigh, pair(team, o)); }
    }
  }
  const stats = {
    teamEnd: Object.fromEntries(list.map((tm) => [tm.id, get(teamEnd, tm.id)])),
    teamNear: Object.fromEntries(list.map((tm) => [tm.id, get(teamNear, tm.id)])),
  };
  return { byReg, stats };
}
