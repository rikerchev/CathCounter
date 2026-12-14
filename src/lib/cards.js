// v6.125 — subscription cards of a water: working days Monday to Friday (public holidays on those days included), no limit in the working
// hours. The same day rules as server/lib/cards.ts (keep the two in step). The platform takes no money (terms, section 16): the holder pays
// the owner directly, the owner approves the card, from then on the holder reserves a box on a card day free of charge.
export const CARD_DAYS_MAX = 730;
export const CARD_DAYS_QUICK = [7, 14, 30, 90, 180, 365];

/** Monday ... Friday (a public holiday on those days is a card day too). */
export function isCardDay(date) {
  const d = String(date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, dd] = d.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
  return w >= 1 && w <= 5;
}

export function addDaysIso(date, n) {
  const [y, m, d] = String(date).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The last valid day of a card that starts on `from` and is valid for `days` days (the first day counts). */
export function cardValidTo(from, days) {
  const n = Math.max(1, Math.min(CARD_DAYS_MAX, Math.floor(Number(days) || 30)));
  return addDaysIso(from, n - 1);
}

/** A season card is valid for a calendar year: 1 January - 31 December (and still only on the days the water has a published schedule). */
export function seasonRange(year) {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** The years a season card can be asked for: this year and the next one. */
export function seasonYears(now = new Date()) {
  const y = now.getUTCFullYear();
  return [y, y + 1];
}

/** How many open periods (published schedule) the water has in the calendar year. */
export function schedulePeriodsIn(periods, year) {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  return (periods || []).filter((a) => a.status === "open" && String(a.date).slice(0, 10) <= to && String(a.end_date || a.date).slice(0, 10) >= from).length;
}

export function cardCoversDay(card, day) {
  const f = String((card && card.valid_from) ?? "").slice(0, 10);
  const t = String((card && card.valid_to) ?? "").slice(0, 10);
  return !!f && !!t && day >= f && day <= t;
}

/** The card (of the user) that can be used for a box of this water on this day, or null: approved, valid, a card day, not used that day yet. */
export function usableCardFor(cards, waterBodyId, day, reservations) {
  if (!day || !isCardDay(day)) return null;
  for (const c of cards || []) {
    if (c.status !== "active" || String(c.water_body_id) !== String(waterBodyId) || !cardCoversDay(c, day)) continue;
    const used = (reservations || []).some((r) => r.card_id === c.id && String(r.date).slice(0, 10) === day && (r.status ?? "active") === "active");
    if (!used) return c;
  }
  return null;
}

export function fmtDay(iso) {
  const [y, m, d] = String(iso ?? "").slice(0, 10).split("-");
  return d && m && y ? `${d}.${m}.${y}` : "";
}
