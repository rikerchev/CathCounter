// v7.048 — the sponsor banners of ONE league (League.config.sponsorBanners) and of ONE competition (Competition.sponsor_banners):
// the organizer adds a banner for every sponsor; when there are several, the banners change one after another every few seconds
// (the same idea as the rotation of "Собствени реклами"). For now they are not charged: part of the initiative that makes the
// application known. The value is JSON { seconds, items: [{ name, description, logo_url, logo_size, link, bg }] }; everything that
// comes from the database is cleaned here (only http/https links and images, limited lengths), whatever was saved.
import { isHexColor, normalizeBannerBg } from "./bannerColor";

export const SPONSOR_MAX = 8;
export const SPONSOR_SECONDS_DEFAULT = 8;
export const SPONSOR_SECONDS_MIN = 3;
export const SPONSOR_SECONDS_MAX = 120;
const LOGO_SIZES = ["16x16", "32x16", "48x16", "auto"];

/** A web link of a sponsor: only http / https (a bare "site.bg" gets https://); anything else ("javascript:", "data:" ...) is dropped. */
export function safeSponsorLink(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 500) return "";
  const web = (u) => ((u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".") ? u.href : "");
  try {
    const u = new URL(s);
    if (u.protocol === "http:" || u.protocol === "https:") return web(u);
  } catch { /* no scheme: maybe "site.bg" */ }
  // "javascript:...", "mailto:...", "data:..." are dropped; "site.bg:8080" (host:port) is a bare address
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+\.[^/:]+:\d+(\/|$)/.test(s)) return "";
  if (s.startsWith("//")) return "";
  try { return web(new URL(`https://${s}`)); } catch { return ""; }
}

/** The address of a logo: http / https, or a path of this site ("/..."). */
export function safeSponsorLogo(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 600) return "";
  if (/^\/(?!\/)/.test(s)) return s;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch { return ""; }
}

export function emptySponsor() {
  return { name: "", description: "", logo_url: "", logo_size: "auto", link: "", bg: "" };
}

function cleanItem(x) {
  if (!x || typeof x !== "object") return null;
  const name = String(x.name || "").trim().slice(0, 80);
  const logo = safeSponsorLogo(x.logo_url);
  if (!name && !logo) return null; // a banner without a name and without a logo shows nothing
  return {
    name,
    description: String(x.description || "").trim().slice(0, 160),
    logo_url: logo,
    logo_size: LOGO_SIZES.includes(x.logo_size) ? x.logo_size : "auto",
    link: safeSponsorLink(x.link),
    bg: isHexColor(x.bg) ? normalizeBannerBg(x.bg) : "",
  };
}

/** Anything saved (a JSON text, an object, nothing) -> { seconds, items } (never throws). */
export function parseSponsors(raw) {
  let o = raw;
  if (typeof o === "string") {
    try { o = JSON.parse(o); } catch { o = null; }
  }
  const items = (o && Array.isArray(o.items) ? o.items : []).map(cleanItem).filter(Boolean).slice(0, SPONSOR_MAX);
  const rawSeconds = o && o.seconds !== null && o.seconds !== undefined && o.seconds !== "" ? Number(o.seconds) : NaN;
  const n = Math.round(rawSeconds);
  const seconds = Number.isFinite(n) ? Math.min(SPONSOR_SECONDS_MAX, Math.max(SPONSOR_SECONDS_MIN, n)) : SPONSOR_SECONDS_DEFAULT;
  return { seconds, items };
}

/** The text for the database column: "" when there is no sponsor at all. */
export function stringifySponsors(value) {
  const v = parseSponsors(value);
  return v.items.length === 0 ? "" : JSON.stringify(v);
}

/** The state of the form of the editor: the cleaned sponsors, to which empty rows can be added. */
export function sponsorFormOf(raw) {
  const v = parseSponsors(raw);
  return { seconds: v.seconds, items: v.items.map((x) => ({ ...x })) };
}

/** The index of the banner to show `elapsedSeconds` after the start (a pure helper of the rotation, used by the test). */
export function sponsorIndexAt(count, seconds, elapsedSeconds) {
  if (!(count > 1)) return 0;
  const s = Math.max(SPONSOR_SECONDS_MIN, Number(seconds) || SPONSOR_SECONDS_DEFAULT);
  return Math.floor(Math.max(0, elapsedSeconds) / s) % count;
}
