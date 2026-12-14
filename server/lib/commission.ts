// v6.132 — the commission of CatchCount on a reservation (contract, section 4): 6% of the price WITHOUT VAT.
//  - the owner is registered for VAT: the price includes VAT of the country of the owner (rate r, in percent), the base is price / (1 + r/100)
//  - the owner is NOT registered for VAT: there is no VAT in the price, the base is the whole price (r = 0)
//  - no VAT rate is ever assumed: when the setting of the water body is missing the reservation is NOT charged (reason "no_vat_setting")
//  - each reservation is rounded on its own, to a cent, half up
// commission = p * price / (100 + r)  (p = the percent of the water body, 6 by default). Everything is done in whole cents (the rate in basis points), no floating point in the result.
// v6.133 — 6% is the DEFAULT: every water body can have its own percent (water_body_billing.commission_percent, set by the admin when the
// water body is registered / approved). The percent is a number from 0 to 50 with at most two decimals; empty = the default.
export const COMMISSION_PERCENT = 6;
export const COMMISSION_MAX_PERCENT = 50;

/** The percent of a water body: null/undefined/"" = the default 6; a usable number (0..50, two decimals) = itself; anything else = null (refused). */
export function percentOf(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return COMMISSION_PERCENT;
  if (typeof v !== "number" && typeof v !== "string") return null; // an array / object / boolean is never a percent
  const n = typeof v === "number" ? v : Number(v.trim().replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > COMMISSION_MAX_PERCENT) return null;
  return Math.round(n * 100) / 100;
}

export type CommissionResult =
  | { ok: true; cents: number; rate: number }
  | { ok: false; reason: "no_vat_setting" | "bad_fee" | "bad_percent" };

/** A fee (euro, as stored in the database, a double) in whole cents; null when it is not a usable amount. */
export function feeToCents(fee: unknown): number | null {
  const n = typeof fee === "number" ? fee : Number(fee);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null;
  return Math.round(n * 100 + 1e-9);
}

/** The VAT setting of a water body is usable: (registered and a rate above 0 up to 30) or (not registered). */
export function vatRateOf(vatRegistered: unknown, vatRate: unknown): number | null {
  if (vatRegistered === false) return 0;
  if (vatRegistered !== true) return null;
  const r = typeof vatRate === "number" ? vatRate : Number(vatRate);
  if (!Number.isFinite(r) || r <= 0 || r > 30) return null;
  return Math.round(r * 100) / 100;
}

export function commissionFor(feeCents: number, vatRegistered: unknown, vatRate: unknown, percent: unknown = COMMISSION_PERCENT): CommissionResult {
  if (!Number.isInteger(feeCents) || feeCents < 0) return { ok: false, reason: "bad_fee" };
  const r = vatRateOf(vatRegistered, vatRate);
  if (r === null) return { ok: false, reason: "no_vat_setting" };
  const p = percentOf(percent);
  if (p === null) return { ok: false, reason: "bad_percent" };
  const rateBp = Math.round(r * 100);
  const num = feeCents * Math.round(p * 100); // cents x percent in basis points (6% = 600)
  const den = 10000 + rateBp;
  // round half up: floor((2 num + den) / (2 den))
  const cents = Math.floor((2 * num + den) / (2 * den));
  return { ok: true, cents, rate: r };
}

export function eur(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const a = Math.abs(cents);
  return `${sign}${Math.floor(a / 100)}.${String(a % 100).padStart(2, "0")}`;
}

export function monthBounds(month: string): { from: string; to: string } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const ny = mo === 12 ? y + 1 : y;
  const nm = mo === 12 ? 1 : mo + 1;
  return { from: `${m[1]}-${m[2]}-01`, to: `${ny}-${String(nm).padStart(2, "0")}-01` };
}
