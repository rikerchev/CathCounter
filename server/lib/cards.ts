import { missingColumns } from "./columns.js";

// v6.125 — subscription cards of a water ("абонаментни карти"): a card is for the working days (Monday to Friday, public holidays that fall
// on those days included, no limit in the working hours of the water). The owner of the water defines the kinds of cards (name, price, how many
// days it is valid); the one who wants a card asks for it, pays the owner directly (the platform takes no money, terms section 16), the owner
// approves it and from then on the holder reserves a box for a working day free of charge. The same day rules are in src/lib/cards.js.
export const CARD_DAYS_MAX = 730;

/** 1 = Monday ... 5 = Friday are card days (public holidays on those days are card days too). */
export function isCardDay(date: unknown): boolean {
  const d = String(date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, dd] = d.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
  return w >= 1 && w <= 5;
}

/** The date `n` days after `date` (YYYY-MM-DD, UTC arithmetic). */
export function addDaysIso(date: string, n: number): string {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The last valid day of a card that starts on `from` and is valid for `days` days (the first day counts). */
export function cardValidTo(from: string, days: unknown): string {
  const n = Math.max(1, Math.min(CARD_DAYS_MAX, Math.floor(Number(days) || 30)));
  return addDaysIso(from, n - 1);
}

/** A season card: the calendar year (1 January - 31 December). It still works only on the days the water has a published schedule of reservations. */
export function seasonRange(year: number): { from: string; to: string } {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}
/** The years a season card can be asked for: this year and the next one. */
export function seasonYears(nowMs = Date.now()): number[] {
  const y = new Date(nowMs).getUTCFullYear();
  return [y, y + 1];
}

export function cardCoversDay(card: { valid_from?: unknown; valid_to?: unknown }, day: string): boolean {
  const f = String(card.valid_from ?? "").slice(0, 10), t = String(card.valid_to ?? "").slice(0, 10);
  return !!f && !!t && day >= f && day <= t;
}

const NEEDED: Array<[string, string[]]> = [
  ["reservation_card_types", ["water_body_id", "name", "price", "valid_days", "status", "season"]],
  ["reservation_cards", ["water_body_id", "card_type_id", "holder_name", "valid_from", "valid_to", "status", "payment_status", "season_year"]],
  ["sector_reservations", ["card_id"]],
];
let ready = { at: 0, ok: false };
/** The tables and the column of the migration v6.125 exist (the answer is remembered for a minute). */
export async function cardsReady(): Promise<boolean> {
  if (Date.now() - ready.at < 60_000) return ready.ok;
  let ok = true;
  try {
    for (const [table, cols] of NEEDED) if ((await missingColumns(table, cols)).length > 0) ok = false;
  } catch {
    ok = false;
  }
  ready = { at: Date.now(), ok };
  return ok;
}
export function resetCardsReady(): void { ready = { at: 0, ok: false }; }
