// v7.068 - the nearest settlement of a point, from the list of the settlements of Bulgaria that is part of the app (no internet,
// no map service, no names written by anyone: only the coordinates). Used to group catches in Statistics by the settlement
// the water body is next to.
import { SETTLEMENTS, SETTLEMENT_MUNICIPALITIES } from "@/lib/settlementsData";

// a settlement further away than this is "no settlement": the point is probably outside of Bulgaria
export const MAX_SETTLEMENT_DISTANCE_M = 8000;
const CELL = 0.1; // degrees, ~11 km x ~8 km
const cellKey = (la, ln) => `${Math.floor(la / CELL)}:${Math.floor(ln / CELL)}`;

let grid = null;
function buildGrid() {
  const g = new Map();
  for (const s of SETTLEMENTS) {
    const k = cellKey(s[2], s[3]);
    const list = g.get(k);
    if (list) list.push(s); else g.set(k, [s]);
  }
  return g;
}

function meters(la1, ln1, la2, ln2) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLa = (la2 - la1) * rad;
  const dLn = (ln2 - ln1) * rad;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * rad) * Math.cos(la2 * rad) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * The nearest settlement within `maxM` of the point, or null.
 * @returns {{ key: string, name: string, municipality: string, distance: number } | null}
 */
export function nearestSettlement(lat, lng, maxM = MAX_SETTLEMENT_DISTANCE_M) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (!grid) grid = buildGrid();
  const ci = Math.floor(lat / CELL);
  const cj = Math.floor(lng / CELL);
  let best = null; let bestD = Infinity;
  for (let di = -1; di <= 1; di += 1) {
    for (let dj = -1; dj <= 1; dj += 1) {
      const list = grid.get(`${ci + di}:${cj + dj}`);
      if (!list) continue;
      for (const s of list) {
        const d = meters(lat, lng, s[2], s[3]);
        if (d < bestD) { bestD = d; best = s; }
      }
    }
  }
  if (!best || bestD > maxM) return null;
  return { key: `e${best[0]}`, name: best[1], municipality: SETTLEMENT_MUNICIPALITIES[best[4]] || "", distance: Math.round(bestD) };
}
