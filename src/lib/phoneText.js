// v6.083 — texts for a phone number that does not look real. The check itself is src/lib/phone.js (generated from server/lib/phone.ts).
import { checkPhone } from "./phone";

const KEYS = { empty: "ph.err.empty", country_code: "ph.err.country_code", format: "ph.err.format", fake: "ph.err.fake", lookup: "ph.err.lookup" };

// the text for a reason ("empty" | "country_code" | "format" | "fake" | "lookup")
export function phoneReasonText(reason, t) {
  return t(KEYS[reason] || KEYS.format);
}

// null = the number is fine (e164 is then the form to save), otherwise the translated message
export function checkPhoneText(raw, t) {
  const r = checkPhone(raw);
  return r.ok ? { ok: true, e164: r.e164, message: null } : { ok: false, e164: null, message: phoneReasonText(r.reason, t) };
}

// the message for an error of the server about a phone number (400, code "invalid_phone"), or null when the error is about something else
export function serverPhoneText(err, t) {
  const d = err && err.data;
  return d && d.code === "invalid_phone" ? phoneReasonText(d.reason, t) : null;
}

// v6.087 — pre-filling a form from the account: a stored phone that is not a real number (old accounts, test data, "1")
// must not be put into the phone field, and a stored "name" that is only a phone number must not be put into the name field.
export function prefillPhone(raw) {
  return typeof raw === "string" && checkPhone(raw).ok ? raw.trim() : "";
}
export function looksLikePhoneOnly(raw) {
  return typeof raw === "string" && /^[+\d\s().\-\/]+$/.test(raw.trim()) && raw.trim() !== "";
}
export function prefillName(raw) {
  return typeof raw === "string" && !looksLikePhoneOnly(raw) ? raw : "";
}
