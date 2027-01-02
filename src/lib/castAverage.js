// v7.072 - the SUCCESSFUL average cast time: the mean time from the cast to the fish landed (the catch's `duration`, whole seconds,
// the "15м 40с" in the list of catches). Empty casts are not counted; a catch without a recorded time (added by hand, older ones) is not counted either.

/** seconds of a catch, or null when the time was not recorded */
export function catchSeconds(c) {
  if (!c) return null;
  const s = Number(c.duration);
  return Number.isFinite(s) && s > 0 ? s : null;
}

/** { n, avg } of a list of seconds (avg in seconds, rounded; null when n = 0) */
export function averageSeconds(list) {
  const v = (list || []).filter((x) => Number.isFinite(x) && x > 0);
  if (!v.length) return { n: 0, avg: null };
  return { n: v.length, avg: Math.round(v.reduce((s, x) => s + x, 0) / v.length) };
}

export function avgOfCatches(catches) {
  return averageSeconds((catches || []).map(catchSeconds));
}

/** the live log of casts of the running session: { r: 1 = fish, d = seconds, s = spot }; optionally one spot */
export function avgOfLiveCasts(casts, spotId = null) {
  return averageSeconds(
    (casts || []).filter((c) => c && c.r === 1 && (spotId == null || c.s === spotId)).map((c) => Number(c.d))
  );
}

/** "14м 20с" / "1ч 05м" */
export function formatCastTime(sec) {
  if (!Number.isFinite(sec) || sec == null) return "—";
  const s = Math.max(0, Math.round(sec));
  if (s >= 3600) return `${Math.floor(s / 3600)}ч ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}м`;
  return `${Math.floor(s / 60)}м ${String(s % 60).padStart(2, "0")}с`;
}
