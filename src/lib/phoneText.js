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
