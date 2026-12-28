// v7.049 — the approval of the sponsor banners of a league (League.config.sponsorBanners) and of a competition (Competition.sponsor_banners).
//
// A banner added by an ORGANIZER is "pending" until the administrator approves it; only "approved" banners are shown to everybody (the client
// shows nothing else, src/lib/sponsorBanners.js). A banner written by an ADMINISTRATOR keeps the status he sets (approved when he sets none).
// The server is what decides — the status that comes from an organizer is never trusted:
//   - an incoming banner that is IDENTICAL (name, text, logo, size, link, colour) to a banner already stored in the same league / competition
//     takes the stored status (so saving the form again does not send an approved banner back to the approval, and a rejected one cannot be
//     sent again unchanged);
//   - every other banner (a new one, or a changed one) is "pending", whatever status the request says.
// Everything is cleaned here as well (only http/https links and images, limited lengths), so a crafted request cannot store a "javascript:" link.
// The cleaning matches src/lib/sponsorBanners.js (server-tests/t14.ts compares the two on a list of inputs).

export type SponsorStatus = "approved" | "pending" | "rejected";
export interface SponsorItem { name: string; description: string; logo_url: string; logo_size: string; link: string; bg: string; status: SponsorStatus }
export interface SponsorValue { seconds: number; items: SponsorItem[] }

export const SPONSOR_MAX = 8;
const SECONDS_DEFAULT = 8;
const SECONDS_MIN = 3;
const SECONDS_MAX = 120;
const LOGO_SIZES = ["16x16", "32x16", "48x16", "auto"];
const STATUSES: SponsorStatus[] = ["approved", "pending", "rejected"];

export function cleanLink(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s || s.length > 500) return "";
  const web = (u: URL) => ((u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".") ? u.href : "");
  try {
    const u = new URL(s);
    if (u.protocol === "http:" || u.protocol === "https:") return web(u);
  } catch { /* no scheme */ }
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+\.[^/:]+:\d+(\/|$)/.test(s)) return "";
  if (s.startsWith("//")) return "";
  try { return web(new URL(`https://${s}`)); } catch { return ""; }
}

export function cleanLogo(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s || s.length > 600) return "";
  if (/^\/(?!\/)/.test(s)) return s;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch { return ""; }
}

function cleanBg(raw: unknown): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typeof raw === "string" ? raw.trim() : "");
  if (!m) return "";
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

function str(v: unknown, max: number): string {
  return (typeof v === "string" ? v : "").trim().slice(0, max);
}

/** The content of a banner without its status (what the approval is about). */
function cleanContent(x: unknown): Omit<SponsorItem, "status"> | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const name = str(o.name, 80);
  const logo = cleanLogo(o.logo_url);
  if (!name && !logo) return null;
  return {
    name,
    description: str(o.description, 160),
    logo_url: logo,
    logo_size: typeof o.logo_size === "string" && LOGO_SIZES.includes(o.logo_size) ? o.logo_size : "auto",
    link: cleanLink(o.link),
    bg: cleanBg(o.bg),
  };
}

const fingerprint = (c: Omit<SponsorItem, "status">) => JSON.stringify([c.name, c.description, c.logo_url, c.logo_size, c.link, c.bg]);

function asObject(raw: unknown): Record<string, unknown> | null {
  let o: unknown = raw;
  if (typeof o === "string") {
    try { o = JSON.parse(o); } catch { return null; }
  }
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
}

function secondsOf(o: Record<string, unknown> | null): number {
  const raw = o ? o.seconds : undefined;
  if (raw === null || raw === undefined || raw === "") return SECONDS_DEFAULT;
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(SECONDS_MAX, Math.max(SECONDS_MIN, n)) : SECONDS_DEFAULT;
}

/** The banners that are stored now (cleaned, with their statuses). A stored banner without a valid status counts as pending. */
export function parseStored(raw: unknown): SponsorValue {
  const o = asObject(raw);
  const list = o && Array.isArray(o.items) ? o.items : [];
  const items: SponsorItem[] = [];
  for (const x of list) {
    const c = cleanContent(x);
    if (!c) continue;
    const st = (x as Record<string, unknown>).status;
    items.push({ ...c, status: STATUSES.includes(st as SponsorStatus) ? (st as SponsorStatus) : "pending" });
    if (items.length >= SPONSOR_MAX) break;
  }
  return { seconds: secondsOf(o), items };
}

/**
 * What to store for a write of the sponsor banners: `incoming` is what the request carries (a JSON text or an object), `existing` what is stored
 * now in the same record (null for a new record). Returns the JSON text, "" when there is no banner.
 */
export function guardSponsorWrite(incoming: unknown, existing: unknown, admin: boolean): string {
  const o = asObject(incoming);
  const list = o && Array.isArray(o.items) ? o.items : [];
  const stored = parseStored(existing).items;
  const used = new Set<number>();
  const items: SponsorItem[] = [];
  for (const x of list) {
    const c = cleanContent(x);
    if (!c) continue;
    let status: SponsorStatus;
    if (admin) {
      const sent = (x as Record<string, unknown>).status;
      status = STATUSES.includes(sent as SponsorStatus) ? (sent as SponsorStatus) : "approved";
    } else {
      const fp = fingerprint(c);
      const at = stored.findIndex((s, i) => !used.has(i) && fingerprint(s) === fp);
      if (at >= 0) { used.add(at); status = stored[at].status; } else status = "pending";
    }
    items.push({ ...c, status });
    if (items.length >= SPONSOR_MAX) break;
  }
  if (items.length === 0) return "";
  return JSON.stringify({ seconds: secondsOf(o), items });
}

/** League.config (a JSON text): the same guard for its `sponsorBanners` key; the rest of the config is left exactly as it is. */
export function guardLeagueConfigSponsors(configText: unknown, existingConfigText: unknown, admin: boolean): unknown {
  if (typeof configText !== "string") return configText;
  let cfg: unknown;
  try { cfg = JSON.parse(configText); } catch { return configText; }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return configText;
  const c = cfg as Record<string, unknown>;
  if (!("sponsorBanners" in c)) return configText;
  const old = asObject(existingConfigText);
  const text = guardSponsorWrite(c.sponsorBanners, old ? old.sponsorBanners : null, admin);
  if (text === "") delete c.sponsorBanners;
  else c.sponsorBanners = JSON.parse(text);
  return JSON.stringify(c);
}
