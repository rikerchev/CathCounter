// v7.063 - the biggest fish of every spot of a session: { [spot number]: catch id }.
// Catches without a weight do not count; on equal weights the first one in the list wins (one mark per spot).
export function biggestBySpot(session) {
  const best = {};
  for (const c of session || []) {
    const w = Number(c && c.weight);
    if (!Number.isFinite(w) || w <= 0) continue;
    const rod = Number(c.rod) || 1;
    if (!best[rod] || w > best[rod].w) best[rod] = { id: c.id, w };
  }
  const out = {};
  for (const rod of Object.keys(best)) out[rod] = best[rod].id;
  return out;
}
