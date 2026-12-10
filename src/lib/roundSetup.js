// v6.097 — the competition of a league round: the system of scoring and the GROUPING of the boxes in sectors.
// The boxes themselves (their numbers, their places on the map of the water, the reservations that hold them) never change: the organizer may only
// give the sectors other names, join / split them and move a box to another sector. `chosen` is the list of sectors as taken from the scheme of the
// water: [{ name, boxes: ["1","2"] }]; a group is { id, name, boxes }.
import { offerError } from "@/lib/leagueRound";

export const SCORING = ["classic", "french"];
export const cleanScoring = (v) => (v === "french" ? "french" : "classic");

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

/** A box goes to another sector (the number does not change). */
export function moveBox(groups, box, fromId, toId) {
  if (fromId === toId) return groups;
  return groups.map((g) => {
    if (g.id === fromId) return { ...g, boxes: g.boxes.filter((b) => b !== box) };
    if (g.id === toId) return { ...g, boxes: [...g.boxes, box].sort(byNumber) };
    return g;
  });
}

/** All the boxes of one sector go to another (A + B = A); the first one stays and keeps its name. */
export function mergeGroup(groups, fromId, toId) {
  if (fromId === toId) return groups;
  const from = groups.find((g) => g.id === fromId);
  if (!from) return groups;
  return groups.filter((g) => g.id !== fromId).map((g) => (g.id === toId ? { ...g, boxes: [...g.boxes, ...from.boxes].sort(byNumber) } : g));
}

/** A new empty sector with a name nobody has yet (A, B, C ...). */
export function addGroup(groups) {
  const used = new Set(groups.map((g) => String(g.name).trim().toLowerCase()));
  let n = groups.length;
  let name = "";
  do { name = String.fromCharCode(65 + (n % 26)) + (n >= 26 ? String(Math.floor(n / 26)) : ""); n++; } while (used.has(name.toLowerCase()));
  return [...groups, { id: newId(), name, boxes: [] }];
}

export const removeGroup = (groups, id) => groups.filter((g) => g.id !== id || g.boxes.length > 0);

const keyOf = (b) => String(b).trim().toLowerCase();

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
