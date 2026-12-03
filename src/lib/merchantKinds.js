// v5.004 — an "advertiser" is a company or a person with nothing to do with fishing who wants to
// advertise in the app. It is stored as a Venue (so registration, approval, banner, QR code and
// the choice in "Собствени реклами" all work as for a commercial venue) with this marker in the
// `merchant_kind` column (empty = an ordinary commercial venue). The column is created on the
// first write (server/routes/entities.ts, MERCHANT_BANNER_COLUMNS) — no migration.
export const ADVERTISER = "advertiser";

export function isAdvertiser(v) {
  return !!v && v.merchant_kind === ADVERTISER;
}

// "venue" | "advertiser" — for a Venue record
export function venueKind(v) {
  return isAdvertiser(v) ? ADVERTISER : "venue";
}
