// v7.071 - the saved plan of a day against the catches made that day near the place of the plan.
// The plan keeps a snapshot of what it said (fishingPlan.planSnapshot); this counts the own catches by period of the day.
import { parseCatchDate } from "@/lib/dateUtils";
import { catchCoords } from "@/lib/catchPlaces";
import { distanceMeters } from "@/lib/geolocation";

export const PLAN_CHECK_RADIUS_M = 10000;

const pad = (n) => String(n).padStart(2, "0");
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** the period of an hour of the day in the snapshot (00:00-05:00 belongs to the night, as in buildPlan) */
export function periodIdOfHour(periods, h) {
  for (const p of periods) if (h >= p.from && h < p.to) return p.id;
  return periods.length ? periods[periods.length - 1].id : "";
}

/**
 * @param saved    a saved plan { date, lat, lng, snapshot }
 * @param catches  the angler's own catches
 * @returns null without a snapshot, else { rows, total, outside, noCoords, bestPlan, mostCatches, agree }
 */
export function comparePlanToCatches(saved, catches) {
  const snap = saved && saved.snapshot;
  if (!snap || !Array.isArray(snap.periods) || snap.periods.length === 0) return null;
  const rows = snap.periods.map((p) => ({ ...p, n: 0, kg: 0, first: "", last: "" }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  let total = 0; let outside = 0; let noCoords = 0;
  for (const c of catches || []) {
    let d;
    try { d = parseCatchDate(c); } catch { continue; }
    if (!d || Number.isNaN(d.getTime()) || localDay(d) !== saved.date) continue;
    const co = catchCoords(c);
    if (!co) { noCoords += 1; continue; }
    if (distanceMeters(co.lat, co.lng, saved.lat, saved.lng) > PLAN_CHECK_RADIUS_M) { outside += 1; continue; }
    const row = byId.get(periodIdOfHour(snap.periods, d.getHours()));
    if (!row) continue;
    row.n += 1;
    const w = Number(c.weight);
    if (Number.isFinite(w)) row.kg += w;
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (!row.first || hm < row.first) row.first = hm;
    if (!row.last || hm > row.last) row.last = hm;
    total += 1;
  }
  for (const r of rows) r.kg = Math.round(r.kg * 10) / 10;
  const best = (snap.best || []).filter((id) => byId.has(id));
  let most = null;
  for (const r of rows) if (r.n > 0 && (!most || r.n > most.n || (r.n === most.n && r.kg > most.kg))) most = r;
  // the plan's score of the period with the most catches against the best period of the plan
  const topScore = rows.length ? Math.max(...rows.map((r) => r.score)) : 0;
  return {
    rows,
    total,
    outside,
    noCoords,
    bestPlan: best,
    mostCatches: most ? most.id : "",
    agree: !!most && best.includes(most.id),
    mostScoreGap: most ? topScore - most.score : 0,
  };
}
