// v6.124 — the rule of the prepayment of a reservation of a box. The platform does not take the money (terms, section 16): the
// owner of the water says on which days a reservation has to be paid beforehand and within how many hours, and how to pay him;
// the one who reserves pays the owner directly, the owner marks the reservation "paid", and a reservation that is not paid in
// time is cancelled by the system (the box is free again). The same logic is in src/lib/prepay.js (keep the two in step).
export const PREPAY_HOURS = [2, 6, 12, 24, 48];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface Prepay { mode: "none" | "always" | "days"; days: number[]; dates: string[]; hours: number; note: string }

export function parsePrepay(raw: unknown): Prepay {
  const out: Prepay = { mode: "none", days: [], dates: [], hours: 24, note: "" };
  if (!raw) return out;
  let o: any = raw;
  if (typeof raw === "string") {
    try { o = JSON.parse(raw); } catch { return out; }
  }
  if (!o || typeof o !== "object") return out;
  out.mode = o.mode === "always" || o.mode === "days" ? o.mode : "none";
  out.days = [...new Set((Array.isArray(o.days) ? o.days : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6))].sort() as number[];
  out.dates = [...new Set((Array.isArray(o.dates) ? o.dates : []).map(String).filter((s: string) => DATE_RE.test(s)))].sort().slice(0, 60) as string[];
  out.hours = PREPAY_HOURS.includes(Number(o.hours)) ? Number(o.hours) : 24;
  out.note = String(o.note || "").slice(0, 600);
  return out;
}

/** The text to store ("" when there is nothing to remember). */
export function stringifyPrepay(cfg: unknown): string {
  const c = parsePrepay(cfg);
  if (c.mode === "none" && !c.note) return "";
  return JSON.stringify({ v: 1, mode: c.mode, days: c.days, dates: c.dates, hours: c.hours, note: c.note });
}

/** Does a reservation for this day (YYYY-MM-DD) have to be paid beforehand? (0 = Sunday ... 6 = Saturday) */
export function prepayAppliesOn(cfg: unknown, date: unknown): boolean {
  const c = parsePrepay(cfg);
  const d = String(date ?? "").slice(0, 10);
  if (!DATE_RE.test(d)) return false;
  if (c.mode === "always") return true;
  if (c.mode !== "days") return false;
  if (c.dates.includes(d)) return true;
  const [y, m, dd] = d.split("-").map(Number);
  return c.days.includes(new Date(Date.UTC(y, m - 1, dd)).getUTCDay());
}

/** The last moment to pay (ms): `hours` after the reservation, but not later than the end of the day of the reservation. */
export function prepayDueMs(cfg: unknown, nowMs: number, date: unknown): number {
  const c = parsePrepay(cfg);
  const [y, m, d] = String(date ?? "").slice(0, 10).split("-").map(Number);
  const dayEnd = Date.UTC(y, m - 1, d, 23, 59, 59);
  let due = Math.min(nowMs + c.hours * 3600_000, dayEnd);
  if (!(due > nowMs)) due = nowMs + 30 * 60_000;
  return due;
}
