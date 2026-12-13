// v6.124 — the rule of the prepayment of a reservation of a box (the same logic as server/lib/prepay.ts - keep the two in step).
// The platform does not take the money: the owner says on which days a reservation has to be paid beforehand, within how many hours
// and how to pay him; the one who reserves pays the owner directly, the owner marks "paid", an unpaid reservation is cancelled.
export const PREPAY_HOURS = [2, 6, 12, 24, 48];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const emptyPrepay = () => ({ mode: "none", days: [], dates: [], hours: 24, note: "" });

export function parsePrepay(raw) {
  const out = emptyPrepay();
  if (!raw) return out;
  let o = raw;
  if (typeof raw === "string") {
    try { o = JSON.parse(raw); } catch { return out; }
  }
  if (!o || typeof o !== "object") return out;
  out.mode = o.mode === "always" || o.mode === "days" ? o.mode : "none";
  out.days = [...new Set((Array.isArray(o.days) ? o.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  out.dates = [...new Set((Array.isArray(o.dates) ? o.dates : []).map(String).filter((s) => DATE_RE.test(s)))].sort().slice(0, 60);
  out.hours = PREPAY_HOURS.includes(Number(o.hours)) ? Number(o.hours) : 24;
  out.note = String(o.note || "").slice(0, 600);
  return out;
}

/** The text to store ("" when there is nothing to remember). */
export function stringifyPrepay(cfg) {
  const c = parsePrepay(cfg);
  if (c.mode === "none" && !c.note) return "";
  return JSON.stringify({ v: 1, mode: c.mode, days: c.days, dates: c.dates, hours: c.hours, note: c.note });
}

/** Does a reservation for this day (YYYY-MM-DD) have to be paid beforehand? (0 = Sunday ... 6 = Saturday) */
export function prepayAppliesOn(cfg, date) {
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
export function prepayDueMs(cfg, nowMs, date) {
  const c = parsePrepay(cfg);
  const [y, m, d] = String(date ?? "").slice(0, 10).split("-").map(Number);
  const dayEnd = Date.UTC(y, m - 1, d, 23, 59, 59);
  let due = Math.min(nowMs + c.hours * 3600000, dayEnd);
  if (!(due > nowMs)) due = nowMs + 30 * 60000;
  return due;
}

/** The days of a period (from..to) on which the rule applies (for the short summary on the card of a period). */
export function prepayDaysIn(cfg, from, to) {
  const out = [];
  const start = String(from || "").slice(0, 10);
  const end = String(to || from || "").slice(0, 10);
  if (!DATE_RE.test(start) || !DATE_RE.test(end)) return out;
  let t = Date.UTC(...start.split("-").map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))));
  const last = Date.UTC(...end.split("-").map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))));
  for (let n = 0; t <= last && n < 400; n += 1, t += 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (prepayAppliesOn(cfg, iso)) out.push(iso);
  }
  return out;
}
