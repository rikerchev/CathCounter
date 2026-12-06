// src/lib/frenchScoring.js — v6.039
//
// "Френската система" за точкуване (FFPSed, регламент т. 17.2.2 и 17.2.3) като втора възможност до "Класическата"
// (наказателни точки по място в сектора, see competitionResults.js roundSectorPoints). In a round every participant is
// compared with the catch of his four nearest neighbours IN HIS OWN SECTOR (by peg order, as the boxes are written in
// the sectors of the competition):
//   - two "near" neighbours: win 2 points, equal catch 1, less 0;
//   - two "far" neighbours:  win 1 point,  equal catch 0.5, less 0.
// The most a participant can get in a round is 6 points (the more the better, unlike the classic system).
// The neighbours of the first / second / last-but-one / last peg: the missing side is replaced by the next pegs of the
// other side (all four from one side for the end pegs). Example, a sector of 10:
//   peg 1: near 2,3 far 4,5 | peg 2: near 1,3 far 4,5 | peg 3: near 2,4 far 1,5 | ... | peg 9: near 8,10 far 7,6 |
//   peg 10: near 9,8 far 7,6.
// Rules applied (the organizer chose them, see the answers in the delivery notes of v6.039):
//   - a participant with 0 kg ALWAYS gets 0 points (five participants with 0 kg do not get points for ties);
//   - a participant who is on a peg but has no weight in the round (did not show up) stays on the peg with 0 kg: his
//     neighbours are compared with him as with 0 kg, and he gets 0 points;
//   - a peg with nobody on it (not drawn / empty) is skipped: the neighbours are the next occupied pegs;
//   - a sector with fewer than five participants is compared with the neighbours that exist (the organizer is warned,
//     see frenchSectorIssues);
//   - a sector in which nobody has a weight in the round is not scored yet (nothing is given to anybody).

const norm = (s) => String(s == null ? "" : s).trim().toLowerCase();

// positions are 0-based indexes in the list of the OCCUPIED pegs of the sector (in peg order)
export function frenchNeighbours(n, i) {
  const left = [];
  const right = [];
  for (let k = 1; k < n; k++) {
    if (i - k >= 0) left.push(i - k);
    if (i + k < n) right.push(i + k);
  }
  let near;
  if (left.length > 0 && right.length > 0) near = [left[0], right[0]];
  else near = (left.length > 0 ? left : right).slice(0, 2);
  const used = new Set(near);
  const rest = [];
  for (let k = 1; k < n && rest.length < 2; k++) {
    for (const j of [i - k, i + k]) {
      if (j >= 0 && j < n && !used.has(j)) rest.push(j);
    }
  }
  return { near, far: rest.slice(0, 2) };
}

const cmp = (mine, other, win, tie) => (mine > other ? win : mine === other ? tie : 0);

// points of one sector of one round; `weights` = the kg of every occupied peg, in peg order (a number, 0 = no catch)
export function frenchSectorPoints(weights) {
  const n = weights.length;
  return weights.map((w, i) => {
    if (!(w > 0)) return 0; // no catch - always 0 points
    const { near, far } = frenchNeighbours(n, i);
    let pts = 0;
    for (const j of near) pts += cmp(w, weights[j], 2, 1);
    for (const j of far) pts += cmp(w, weights[j], 1, 0.5);
    return pts;
  });
}

// entries: [{ id, sector, box, weight }] (weight = a number, or null when nothing is recorded for the round);
// sectors: parseSectorsConfig(...) of the competition. Returns Map<id, points> for ONE round.
export function frenchRoundPoints(entries, sectors) {
  const out = new Map();
  for (const s of sectors || []) {
    const pegs = (s.boxes || []).map(norm);
    const here = (entries || [])
      .filter((e) => norm(e.sector) === norm(s.name))
      .map((e) => ({ ...e, peg: pegs.indexOf(norm(e.box)) }))
      .filter((e) => e.peg >= 0)
      .sort((a, b) => a.peg - b.peg);
    if (here.length === 0 || !here.some((e) => typeof e.weight === "number")) continue; // not scored yet
    const weights = here.map((e) => (typeof e.weight === "number" ? e.weight : 0));
    const pts = frenchSectorPoints(weights);
    here.forEach((e, k) => out.set(e.id, pts[k]));
  }
  return out;
}

export const FRENCH_MIN_SECTOR = 5; // a sector needs at least 5 competitors for four neighbours of everybody

// The organizer is told about everything that makes the conditions of the sectors unequal (he decides what to do - the
// regulation may not allow every change - nothing is changed by itself). `sectors` = parseSectorsConfig(...), `regs`
// = the active registrations (main) of the competition (only the drawn ones count: assigned_sector + assigned_box).
// Returns a list of { code, items: [{ sector, value }] }:
//   "boxes"  - the sectors have different numbers of boxes;
//   "people" - after the draw: the sectors have different numbers of participants;
//   "small"  - a sector (its participants after the draw, else its boxes) has fewer than 5 places;
//   "empty"  - after the draw: boxes that stay without a participant while other sectors are full
export function frenchSectorIssues(sectors, regs) {
  const list = (sectors || []).filter((s) => s && s.name);
  const issues = [];
  if (list.length === 0) return issues;
  const boxCounts = list.map((s) => ({ sector: s.name, value: (s.boxes || []).length }));
  const drawn = (regs || []).filter((r) => r.assigned_sector && r.assigned_box != null && r.status !== "cancelled");
  const people = list.map((s) => ({ sector: s.name, value: drawn.filter((r) => norm(r.assigned_sector) === norm(s.name)).length }));
  const differ = (arr) => arr.some((x) => x.value !== arr[0].value);
  if (list.length > 1 && differ(boxCounts)) issues.push({ code: "boxes", items: boxCounts });
  if (drawn.length > 0) {
    if (list.length > 1 && differ(people)) issues.push({ code: "people", items: people });
    const gaps = list
      .map((s, i) => ({ sector: s.name, value: (s.boxes || []).length - people[i].value }))
      .filter((x) => x.value > 0);
    if (gaps.length > 0 && gaps.length < list.length) issues.push({ code: "empty", items: gaps });
  }
  const small = (drawn.length > 0 ? people : boxCounts).filter((x) => x.value < FRENCH_MIN_SECTOR);
  if (small.length > 0) issues.push({ code: "small", items: small });
  return issues;
}
