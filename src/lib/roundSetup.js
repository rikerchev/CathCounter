// v6.097 — the competition of a league round: the system of scoring and the GROUPING of the boxes in sectors.
// The boxes themselves (their numbers, their places on the map of the water, the reservations that hold them) never change: the organizer may only
// give the sectors other names, join / split them and move a box to another sector. `chosen` is the list of sectors as taken from the scheme of the
// water: [{ name, boxes: ["1","2"] }]; a group is { id, name, boxes }.
import { offerError } from "@/lib/leagueRound";
import { parseRoundDraw, stringifyRoundDraw } from "@/lib/competitionRounds";

export const SCORING = ["classic", "french"];
export const cleanScoring = (v) => (v === "french" ? "french" : v === "fipsed" ? "fipsed" : "classic"); // v7.050 - "fipsed" is kept (it is chosen in the form of the competition)

const byNumber = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
let seq = 0;
const newId = () => `g${++seq}`;

/** The first grouping: the same sectors as in the water. */
export function groupsFromChosen(chosen) {
  return (chosen || []).map((s) => ({ id: newId(), name: String(s.name || ""), boxes: [...(s.boxes || [])].map(String) }));
}

/** The sectors of the competition (empty ones left out). */
export function sectorsOfGroups(groups) {
  return (groups || []).map((g) => ({ name: String(g.name || "").trim(), boxes: g.boxes.map(String) })).filter((s) => s.name && s.boxes.length > 0);
}

export function renameGroup(groups, id, name) {
  return groups.map((g) => (g.id === id ? { ...g, name } : g));
}

const keyOf = (b) => String(b).trim().toLowerCase();

/** The chosen boxes that are in no sector of the competition (numbers, sorted): the pool the organizer takes boxes from. */
export function poolOf(chosen, groups) {
  const left = (chosen || []).flatMap((s) => s.boxes.map(String));
  for (const g of groups || []) {
    for (const b of g.boxes) {
      const i = left.findIndex((x) => keyOf(x) === keyOf(b));
      if (i >= 0) left.splice(i, 1);
    }
  }
  return left.sort(byNumber);
}

/** A box of the pool goes into a sector (a sector never holds the same number twice). */
export function addBoxTo(groups, id, box) {
  return groups.map((g) => (g.id === id && !g.boxes.some((b) => keyOf(b) === keyOf(box)) ? { ...g, boxes: [...g.boxes, String(box)].sort(byNumber) } : g));
}

/** A box leaves its sector (it goes back to the pool). */
export function removeBoxFrom(groups, id, box) {
  return groups.map((g) => (g.id === id ? { ...g, boxes: g.boxes.filter((b) => b !== box) } : g));
}

/** One cell of a sector takes another box of the pool (the old one goes back to the pool). */
export function swapBox(groups, id, oldBox, newBox) {
  return groups.map((g) => (g.id === id && !g.boxes.some((b) => b !== oldBox && keyOf(b) === keyOf(newBox)) ? { ...g, boxes: g.boxes.map((b) => (b === oldBox ? String(newBox) : b)).sort(byNumber) } : g));
}

/** The number of boxes of a sector (like the box count of the normal form): more = the lowest boxes of the pool, fewer = the last ones go back. */
export function setCount(groups, chosen, id, n) {
  const g = groups.find((x) => x.id === id);
  if (!g) return groups;
  const want = Math.max(0, Math.round(Number(n)) || 0);
  if (want <= g.boxes.length) return groups.map((x) => (x.id === id ? { ...x, boxes: x.boxes.slice(0, want) } : x));
  const have = new Set(g.boxes.map(keyOf));
  const add = poolOf(chosen, groups).filter((b) => { const k = keyOf(b); if (have.has(k)) return false; have.add(k); return true; }).slice(0, want - g.boxes.length);
  return groups.map((x) => (x.id === id ? { ...x, boxes: [...x.boxes, ...add].sort(byNumber) } : x));
}

const CYR = "АБВГДЕЖЗИКЛМНОПРСТУФ".split("");
const LAT = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
/** A new empty sector with a name nobody has yet: the next letter in the alphabet of the other sectors (А, Б, В ... or A, B, C ...). */
export function addGroup(groups) {
  const used = new Set(groups.map((g) => String(g.name).trim().toLowerCase()));
  const cyr = groups.some((g) => /^[\u0400-\u04FF]/.test(String(g.name).trim()));
  const abc = cyr ? CYR : LAT;
  let n = 0;
  let name = "";
  do { name = abc[n % abc.length] + (n >= abc.length ? String(Math.floor(n / abc.length)) : ""); n++; } while (used.has(name.toLowerCase()));
  return [...groups, { id: newId(), name, boxes: [] }];
}

/** A sector is taken away (its boxes are back in the pool); the last one stays. */
export const removeGroup = (groups, id) => (groups.length > 1 ? groups.filter((g) => g.id !== id) : groups);

/** The same boxes (by number) in both lists - nothing added, nothing lost. */
export function sameBoxes(a, b) {
  const flat = (l) => (l || []).flatMap((s) => s.boxes.map(keyOf)).sort();
  const x = flat(a);
  const y = flat(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** An error key (lg.ans.*) or null: the sectors are usable and they hold exactly the boxes that were chosen. */
export function regroupError(chosen, sectors) {
  const e = offerError(sectors);
  if (e) return e;
  return sameBoxes(chosen, sectors) ? null : "lg.ans.sectorsBad";
}

/** The sector of a box in a list of sectors: the one that holds it (when two hold the same number, the one it was in before). null = no sector holds it. */
export function sectorOfBox(sectors, box, prevSector) {
  const k = keyOf(box);
  const hits = (sectors || []).filter((s) => s.boxes.some((b) => keyOf(b) === k));
  if (hits.length === 0) return null;
  return (hits.find((s) => s.name === prevSector) || hits[0]).name;
}

/**
 * v6.103 — after the sectors of a competition were regrouped the participants keep their BOXES (the places on the water do not move); only the name of the
 * sector written next to the box changes (assigned_sector, and the sector of every round in round_draw of a team competition).
 * Returns the updates [{ id, assigned_sector?, round_draw? }] of the registrations that really change.
 */
export function regroupRegistrations(regs, sectors) {
  const out = [];
  for (const r of regs || []) {
    const upd = {};
    if (r.assigned_box != null && r.assigned_box !== "") {
      const s = sectorOfBox(sectors, r.assigned_box, r.assigned_sector);
      if (s && s !== r.assigned_sector) upd.assigned_sector = s;
    }
    if (r.round_draw) {
      const list = parseRoundDraw(r.round_draw);
      let changed = false;
      const next = list.map((p) => {
        if (!p) return p;
        const s = sectorOfBox(sectors, p.box, p.sector);
        if (s && s !== p.sector) { changed = true; return { sector: s, box: p.box }; }
        return p;
      });
      if (changed) upd.round_draw = stringifyRoundDraw(next);
    }
    if (Object.keys(upd).length > 0) out.push({ id: r.id, ...upd });
  }
  return out;
}
