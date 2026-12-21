// v6.077 — the moment the current text of the terms and conditions came into force (08.12.2026). A user who accepted the terms
// before it (terms_accepted_at older) has to accept the new text once more (TermsGate.jsx); the date is the start of the day, so
// accepting the new text (terms_accepted_at = now) is always later and the question never repeats. The value "pending-migration"
// (the column is not migrated yet, see server/middleware/auth.ts) is not a date and is treated as accepted, exactly as before.
// v6.133 — 14.12.2026: section 17 (reservations, subscription cards, payment, who is responsible for the amount paid) -> everybody accepts the text once more.
// v7.004 — 19.12.2026: section 18 (weather data and advice are informational, own responsibility for safety and for the fishing rules, sources of the data) -> everybody accepts the text once more.
// v7.017 — 21.12.2026: sections 19 (intellectual property, protection against copying) and 20 (the names of the opened pages are recorded for the administrator)
// -> everybody accepts the text once more; the recording (components/PageTracker.jsx) starts only for a user who has accepted this text.
// Do NOT put the old date back while PageTracker is in App.jsx: users who accepted only the older text would be recorded without having seen section 20.
export const TERMS_EFFECTIVE_AT = "2026-12-21T00:00:00Z";

export function termsAcceptanceNeeded(user) {
  const at = user && user.terms_accepted_at;
  if (!at) return true;
  const ms = new Date(at).getTime();
  if (Number.isNaN(ms)) return false;
  return ms < new Date(TERMS_EFFECTIVE_AT).getTime();
}

// v6.080 — the date "in force from" shown at the top of the terms (TermsContent.jsx): always the SAME date as
// TERMS_EFFECTIVE_AT above, so changing that one constant (to ask everybody to accept the text again) also changes
// the date the user reads. Formatted in the language of the app; UTC so the day never shifts with the time zone.
const DATE_LOCALES = { sr: "sr-Latn" };
export function termsEffectiveDateLabel(lang) {
  const d = new Date(TERMS_EFFECTIVE_AT);
  try {
    return new Intl.DateTimeFormat(DATE_LOCALES[lang] || lang || "en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
