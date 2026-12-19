import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "../db.js";
import { env } from "../env.js";
import { addColumns } from "./columns.js";

// v7.008 — "Имейли" (Администрация): e-mails of the administrator to the users (reminders to the ones who have not
// opened the app for a while, news). This file holds everything that is not the route itself:
//  - the opt-out of these e-mails (users.notify_news + the unsubscribe link, same idea as notify_competitions in competitionNotify.ts),
//  - the tables of the sent campaigns (created on first use, like page_views),
//  - the rendering of a short text (with a tiny markup) into the HTML e-mail,
//  - the choice of the language version of a recipient and the SQL of the audience,
//  - the default texts of the "reminder" e-mail in Bulgarian and English.

// ---------- opt-out ----------

export function newsToken(userId: string): string {
  return createHmac("sha256", env.JWT_SECRET).update(`unsub-news:${userId}`).digest("hex").slice(0, 40);
}

export function verifyNewsToken(userId: string, token: string): boolean {
  if (!userId || !token) return false;
  const expected = Buffer.from(newsToken(userId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function newsUnsubscribeUrl(userId: string, lang = "en"): string {
  const base = env.PUBLIC_APP_URL.replace(/\/+$/, "");
  return `${base}/api/auth/unsubscribe-news?u=${encodeURIComponent(userId)}&t=${newsToken(userId)}&l=${encodeURIComponent(lang)}`;
}

let usersColumnsOk = false;
/** The columns of `users` this feature reads. Added only when really missing, without waiting for a lock (lib/columns.ts). */
export async function ensureNewsColumns(): Promise<boolean> {
  if (usersColumnsOk) return true;
  const ok = await addColumns("users", [
    { name: "notify_news", type: "BOOLEAN NOT NULL DEFAULT TRUE" },
    { name: "last_login_at", type: "TIMESTAMPTZ" },
    { name: "last_seen_at", type: "TIMESTAMPTZ" },
    { name: "language", type: "TEXT" },
    { name: "last_country", type: "TEXT" },
  ], "newsMail");
  if (ok) usersColumnsOk = true;
  return ok;
}

export async function setNotifyNews(userId: string, value: boolean): Promise<void> {
  await ensureNewsColumns();
  await sql`UPDATE users SET notify_news = ${value} WHERE id = ${userId}`;
}

// ---------- tables ----------

let tablesOk = false;
export async function ensureCampaignTables(): Promise<void> {
  if (tablesOk) return;
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS email_campaigns (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_by UUID,
      kind TEXT NOT NULL DEFAULT 'reactivation',
      days INTEGER NOT NULL DEFAULT 5,
      bilingual BOOLEAN NOT NULL DEFAULT TRUE,
      verified_only BOOLEAN NOT NULL DEFAULT TRUE,
      cooldown_days INTEGER NOT NULL DEFAULT 14,
      recipient_limit INTEGER NOT NULL DEFAULT 200,
      subject_bg TEXT, body_bg TEXT, subject_en TEXT, body_en TEXT, subject_both TEXT,
      status TEXT NOT NULL DEFAULT 'running',
      filters TEXT,
      reply_to TEXT
    );
    CREATE TABLE IF NOT EXISTS email_campaign_log (
      campaign_id UUID NOT NULL,
      user_id UUID NOT NULL,
      email TEXT NOT NULL,
      version TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sending',
      error TEXT,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (campaign_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_email_campaign_log_user ON email_campaign_log (user_id, sent_at);
    CREATE TABLE IF NOT EXISTS email_drafts (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE email_campaigns ENABLE ROW LEVEL SECURITY;
    ALTER TABLE email_campaign_log ENABLE ROW LEVEL SECURITY;
    ALTER TABLE email_drafts ENABLE ROW LEVEL SECURITY;
  `);
  // v7.009 - a table made by 7.008 has no `filters` yet
  await addColumns("email_campaigns", [{ name: "filters", type: "TEXT" }, { name: "reply_to", type: "TEXT" }], "newsMail");
  tablesOk = true;
}

// ---------- sender ----------

const ADDRESS_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
/** The address people answer to (Reply-To). "" = none. Returns null when it is not one plain valid address. */
export function cleanReplyTo(v: unknown): string | null {
  if (v === undefined || v === null) return "";
  const t = String(v).trim();
  if (t === "") return "";
  return t.length <= 200 && ADDRESS_RE.test(t) ? t : null;
}

const FREE_MAIL = /^(gmail\.com|googlemail\.com|yahoo\.[a-z.]+|ymail\.com|abv\.bg|mail\.bg|dir\.bg|gbg\.bg|outlook\.[a-z.]+|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com|icloud\.com|me\.com|aol\.com|gmx\.[a-z.]+|mail\.ru|yandex\.[a-z.]+|proton\.me|protonmail\.com)$/i;
/** "CatchCount <no-reply@catchcount.app>" -> { email, free } (free = an address of a free mail provider: such an address cannot be authenticated for bulk mail) */
export function senderInfo(from: string): { email: string; free: boolean } {
  const m = /<([^>]+)>/.exec(from || "");
  const email = (m ? m[1] : from || "").trim();
  const domain = email.includes("@") ? email.split("@").pop()! : "";
  return { email, free: FREE_MAIL.test(domain) };
}

// ---------- language version ----------

export type Version = "bg" | "en" | "both";

/**
 * Which version of the e-mail a user gets.
 *  - bilingual switched on (the first phase, while the language of every user is not known yet): everybody gets ONE e-mail with both languages;
 *  - switched off: Bulgarian for bg, English for every other known language (we have only these two texts), and both languages for a user
 *    whose language is not known yet (never opened the app since the language was saved) - so nobody gets a text he cannot read.
 */
export function versionFor(language: string | null | undefined, bilingual: boolean): Version {
  if (bilingual) return "both";
  const l = String(language || "").trim().toLowerCase().slice(0, 2);
  if (!l) return "both";
  return l === "bg" ? "bg" : "en";
}

// ---------- audience ----------

/**
 * The filters of the audience (v7.009). Everything is optional; an empty filter does not limit anything.
 *  - days / maxDays: inactive for MORE than `days` and (when set) for at most `maxDays` days (a period of inactivity, e.g. 5-30 days)
 *  - languages: codes of the app language ("bg", "en", ...) and "none" = language not known yet
 *  - countries: ISO codes (users.country, otherwise users.last_country)
 *  - roles: "regular" (no special role), "water_owner", "advertiser", "admin"
 *  - catches: "with" / "without" at least one saved catch
 *  - regMinDays / regMaxDays: registered more than N days ago / within the last N days
 *  - userIds: individual choice. When there is at least one, ONLY these people are taken (the other filters, and the inactivity, are ignored);
 *    the opt-out, the cooldown, the verified-address choice and the "not twice in one campaign" rule always stay.
 */
export interface Filters {
  maxDays: number | null;
  languages: string[];
  countries: string[];
  roles: string[];
  catches: "any" | "with" | "without";
  regMinDays: number | null;
  regMaxDays: number | null;
  userIds: string[];
}

export const NO_FILTERS: Filters = { maxDays: null, languages: [], countries: [], roles: [], catches: "any", regMinDays: null, regMaxDays: null, userIds: [] };

export interface AudienceOpts {
  days: number;
  verifiedOnly: boolean;
  cooldownDays: number;
  kind: string;
  campaignId?: string | null;
  filters?: Filters;
}

export interface Recipient { id: string; email: string; full_name: string | null; language: string | null; last_active?: string | null; country?: string | null }

const ACTIVITY_SQL = "COALESCE(GREATEST(last_seen_at, last_login_at), created_at)";
const COUNTRY_SQL = "UPPER(COALESCE(NULLIF(country, ''), NULLIF(last_country, '')))";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLE_KEYS = ["regular", "water_owner", "advertiser", "admin"];

function clampInt(v: unknown, min: number, max: number, def: number): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}
export const clampDays = (v: unknown) => clampInt(v, 1, 3650, 5);
export const clampCooldown = (v: unknown) => clampInt(v, 0, 365, 14);
export const clampLimit = (v: unknown) => clampInt(v, 1, 5000, 200);

function optInt(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}
function strList(v: unknown, re: RegExp, max: number, map: (s: string) => string): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const t = map(String(x ?? "").trim());
    if (t && re.test(t) && !out.includes(t)) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Takes whatever the page (or a saved campaign) sends and returns a safe Filters. */
export function cleanFilters(v: unknown, days = 1): Filters {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  let maxDays = optInt(o.maxDays, 1, 3650);
  if (maxDays !== null && maxDays <= days) maxDays = days + 1;
  const catches = o.catches === "with" || o.catches === "without" ? o.catches : "any";
  return {
    maxDays,
    languages: strList(o.languages, /^([a-z]{2}|none)$/, 40, (s) => s.toLowerCase() === "none" ? "none" : s.toLowerCase().slice(0, 2)),
    countries: strList(o.countries, /^[A-Z]{2}$/, 60, (s) => s.toUpperCase()),
    roles: strList(o.roles, new RegExp(`^(${ROLE_KEYS.join("|")})$`), 4, (s) => s),
    catches,
    regMinDays: optInt(o.regMinDays, 0, 10000),
    regMaxDays: optInt(o.regMaxDays, 0, 10000),
    userIds: strList(o.userIds, UUID_RE, 500, (s) => s.toLowerCase()),
  };
}

type Mode = "send" | "optedOut" | "base";

function audienceWhere(o: AudienceOpts, mode: Mode = "send"): { where: string; params: unknown[] } {
  const f = o.filters || NO_FILTERS;
  const params: unknown[] = [o.days, o.cooldownDays, o.kind];
  const add = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const list = (arr: string[]) => `ARRAY(SELECT jsonb_array_elements_text(${add(JSON.stringify(arr))}::text::jsonb))`;

  // $1..$3 are always mentioned (a parameter that is not used in the text cannot get its type from the server)
  let where = `$1::int IS NOT NULL AND $2::int IS NOT NULL AND $3::text IS NOT NULL`;
  // "base" = only the choices of the filters (who the administrator MEANT); the reasons to leave somebody out are counted on top of it
  if (mode !== "base") where += ` AND email IS NOT NULL AND email <> ''`;
  if (mode !== "base") where += mode === "send" ? " AND notify_news IS NOT FALSE" : " AND notify_news IS FALSE";
  if (mode === "send") {
    where += `
    AND NOT EXISTS (
      SELECT 1 FROM email_campaign_log l JOIN email_campaigns c ON c.id = l.campaign_id
       WHERE l.user_id = users.id AND l.status = 'sent' AND c.kind = $3
         AND l.sent_at > now() - ($2::int * interval '1 day')
    )`;
  }
  if (o.verifiedOnly && mode !== "base") where += " AND email_verified IS TRUE";

  if (f.userIds.length > 0) {
    where += ` AND id::text = ANY(${list(f.userIds)})`;
  } else {
    where += ` AND ${ACTIVITY_SQL} < now() - ($1::int * interval '1 day')`;
    if (f.maxDays !== null) where += ` AND ${ACTIVITY_SQL} >= now() - (${add(f.maxDays)}::int * interval '1 day')`;
    if (f.languages.length) {
      where += ` AND (lower(left(COALESCE(language, ''), 2)) = ANY(${list(f.languages)}) OR (${add("none")}::text = ANY(${list(f.languages)}) AND COALESCE(language, '') = ''))`;
    }
    if (f.countries.length) where += ` AND ${COUNTRY_SQL} = ANY(${list(f.countries)})`;
    if (f.roles.length) {
      const parts: string[] = [];
      if (f.roles.includes("regular")) parts.push("(role = 'user' AND cardinality(roles) = 0)");
      for (const r of ["water_owner", "advertiser", "admin"]) {
        if (f.roles.includes(r)) parts.push(`(role = '${r}' OR '${r}' = ANY(roles))`);
      }
      if (parts.length) where += ` AND (${parts.join(" OR ")})`;
    }
    if (f.catches === "with") where += " AND EXISTS (SELECT 1 FROM catches ca WHERE ca.created_by_id = users.id)";
    if (f.catches === "without") where += " AND NOT EXISTS (SELECT 1 FROM catches ca WHERE ca.created_by_id = users.id)";
    if (f.regMinDays !== null) where += ` AND created_at < now() - (${add(f.regMinDays)}::int * interval '1 day')`;
    if (f.regMaxDays !== null) where += ` AND created_at >= now() - (${add(f.regMaxDays)}::int * interval '1 day')`;
  }
  if (mode === "send" && o.campaignId) {
    where += ` AND NOT EXISTS (SELECT 1 FROM email_campaign_log l2 WHERE l2.campaign_id = ${add(o.campaignId)}::uuid AND l2.user_id = users.id)`;
  }
  return { where, params };
}

/** Counts of the people who would get the e-mail (by version) + how many of the same people have switched it off. */
export async function countAudience(o: AudienceOpts, bilingual: boolean): Promise<{ total: number; bg: number; en: number; both: number; optedOut: number; unknownLanguage: number }> {
  await ensureNewsColumns();
  await ensureCampaignTables();
  const { where, params } = audienceWhere(o);
  const rows = await sql.unsafe<{ language: string | null }[]>(`SELECT language FROM users WHERE ${where}`, params as never[]);
  const c = { total: 0, bg: 0, en: 0, both: 0, optedOut: 0, unknownLanguage: 0 };
  for (const r of rows) {
    c.total++;
    c[versionFor(r.language, bilingual)]++;
    if (!String(r.language || "").trim()) c.unknownLanguage++;
  }
  const off = audienceWhere(o, "optedOut");
  const n = await sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM users WHERE ${off.where}`, off.params as never[]);
  c.optedOut = n[0]?.n ?? 0;
  return c;
}

/** The next `n` people of the audience that are not in the log of the campaign yet. */
export async function nextRecipients(o: AudienceOpts, n: number): Promise<Recipient[]> {
  const { where, params } = audienceWhere(o);
  params.push(n);
  return await sql.unsafe<Recipient[]>(
    `SELECT id, email, full_name, language, ${ACTIVITY_SQL} AS last_active, ${COUNTRY_SQL} AS country FROM users WHERE ${where} ORDER BY created_at, id LIMIT $${params.length}::int`,
    params as never[],
  );
}


export type ExcludeReason = "noEmail" | "optedOut" | "unverified" | "cooldown";
export interface Breakdown { allUsers: number; base: number; noEmail: number; optedOut: number; unverified: number; cooldown: number; eligible: number }

/**
 * WHY the audience is as big as it is: how many people the filters mean, and how many of them are left out for each reason
 * (in this order: no e-mail, unsubscribed, e-mail not verified, got this kind of e-mail within the cooldown). `eligible` = who would get it.
 * `excluded` (up to `n` people) is filled only when asked for.
 */
export async function audienceBreakdown(o: AudienceOpts, n = 0): Promise<{ counts: Breakdown; excluded: (Recipient & { reason: ExcludeReason })[] }> {
  await ensureNewsColumns();
  await ensureCampaignTables();
  const { where, params } = audienceWhere(o, "base");
  const rows = await sql.unsafe<(Recipient & { notify_news: boolean | null; email_verified: boolean | null; cooled: boolean })[]>(
    `SELECT id, email, full_name, language, notify_news, email_verified, ${ACTIVITY_SQL} AS last_active, ${COUNTRY_SQL} AS country,
            EXISTS (SELECT 1 FROM email_campaign_log l JOIN email_campaigns c ON c.id = l.campaign_id
                     WHERE l.user_id = users.id AND l.status = 'sent' AND c.kind = $3 AND l.sent_at > now() - ($2::int * interval '1 day')) AS cooled
       FROM users WHERE ${where} ORDER BY created_at, id`,
    params as never[],
  );
  const all = await sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM users`);
  const counts: Breakdown = { allUsers: all[0]?.n ?? 0, base: rows.length, noEmail: 0, optedOut: 0, unverified: 0, cooldown: 0, eligible: 0 };
  const excluded: (Recipient & { reason: ExcludeReason })[] = [];
  for (const r of rows) {
    let reason: ExcludeReason | null = null;
    if (!r.email || !String(r.email).trim()) reason = "noEmail";
    else if (r.notify_news === false) reason = "optedOut";
    else if (o.verifiedOnly && r.email_verified !== true) reason = "unverified";
    else if (r.cooled) reason = "cooldown";
    if (!reason) { counts.eligible++; continue; }
    counts[reason]++;
    if (excluded.length < n) excluded.push({ id: r.id, email: r.email, full_name: r.full_name, language: r.language, last_active: r.last_active, country: r.country, reason });
  }
  return { counts, excluded };
}

/** What the filters can offer: the languages and countries that exist among the users, with the number of people. */
export async function facets(): Promise<{ languages: { code: string; n: number }[]; countries: { code: string; n: number }[]; total: number }> {
  await ensureNewsColumns();
  const langs = await sql.unsafe<{ code: string; n: number }[]>(
    `SELECT CASE WHEN COALESCE(language, '') = '' THEN 'none' ELSE lower(left(language, 2)) END AS code, count(*)::int AS n FROM users GROUP BY 1 ORDER BY 2 DESC LIMIT 60`);
  const countries = await sql.unsafe<{ code: string; n: number }[]>(
    `SELECT ${COUNTRY_SQL} AS code, count(*)::int AS n FROM users WHERE ${COUNTRY_SQL} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 60`);
  const t = await sql.unsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM users`);
  return { languages: langs, countries, total: t[0]?.n ?? 0 };
}

export interface FoundUser { id: string; email: string; full_name: string | null; language: string | null; last_active: string | null; email_verified: boolean; notify_news: boolean | null; country: string | null }

/** Search of people by a part of the e-mail or the name (for the individual choice). */
export async function searchUsers(q: string): Promise<FoundUser[]> {
  await ensureNewsColumns();
  const term = q.trim().slice(0, 80).replace(/[\\%_]/g, (m) => "\\" + m);
  if (term.length < 2) return [];
  return await sql.unsafe<FoundUser[]>(
    `SELECT id, email, full_name, language, ${ACTIVITY_SQL} AS last_active, email_verified, notify_news, ${COUNTRY_SQL} AS country
       FROM users WHERE email ILIKE $1 OR full_name ILIKE $1 ORDER BY ${ACTIVITY_SQL} DESC LIMIT 15`,
    [`%${term}%`] as never[],
  );
}

// ---------- rendering ----------
// A tiny markup, so the administrator can write an e-mail without HTML:
//   blank line = new paragraph          - item  = a list (lines that all start with "- ")
//   ## Title   = a coloured box with that title; it lasts until a line with only "---" (or the next "## ")
//   **bold**   [text](https://link)     [[Button text | https://link]] alone in a paragraph = a button
//   {name}     = the first name of the user ("Hello, {name}," becomes "Hello," when the name is not known)

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeUrl = (u: string) => (/^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : "#");

function inline(s: string): string {
  let t = esc(s);
  t = t.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, txt, url) => `<a href="${safeUrl(url.replace(/&amp;/g, "&")).replace(/&/g, "&amp;")}" style="color:#0e5a73;font-weight:bold;">${txt}</a>`);
  return t;
}

export function firstName(fullName: string | null | undefined): string {
  return String(fullName || "").trim().split(/\s+/)[0] || "";
}

export function fillName(text: string, name: string): string {
  return name ? text.replace(/\{name\}/g, name) : text.replace(/,?\s*\{name\}/g, "");
}

const BOX_COLORS = [
  { bg: "#eaf6fa", bar: "#1a9bc0", title: "#0e5a73" },
  { bg: "#fff3e6", bar: "#e8892b", title: "#a8570c" },
];

/** The body (markup above) as the inner HTML of the e-mail. */
export function renderBody(text: string): string {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  type Block = { kind: "p" | "ul" | "btn" | "boxstart" | "boxend"; html: string };
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (!para.length) return;
    const ps = para;
    para = [];
    if (ps.every((l) => /^\s*-\s+/.test(l))) {
      blocks.push({ kind: "ul", html: ps.map((l) => `<li style="margin-bottom:6px;">${inline(l.replace(/^\s*-\s+/, ""))}</li>`).join("") });
      return;
    }
    const one = ps.join(" ").trim();
    const b = /^\[\[\s*(.+?)\s*\|\s*(https?:\/\/\S+?)\s*\]\]$/.exec(one);
    if (b) {
      blocks.push({ kind: "btn", html: `<a href="${esc(safeUrl(b[2]))}" style="display:inline-block;background:#f08a1c;color:#ffffff;text-decoration:none;font-weight:bold;font-size:17px;padding:14px 34px;border-radius:10px;">${esc(b[1])}</a>` });
      return;
    }
    blocks.push({ kind: "p", html: ps.map(inline).join("<br>") });
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^\s*$/.test(line)) { flush(); continue; }
    if (/^---+\s*$/.test(line)) { flush(); blocks.push({ kind: "boxend", html: "" }); continue; }
    const h = /^##\s+(.+)$/.exec(line);
    if (h) { flush(); blocks.push({ kind: "boxstart", html: inline(h[1]) }); continue; }
    para.push(line);
  }
  flush();

  const out: string[] = [];
  let boxIdx = -1;
  let inBox = false;
  const closeBox = () => { if (inBox) { out.push("</td></tr></table></td></tr>"); inBox = false; } };
  const openRow = (inner: string, style = "padding:0 28px;") => out.push(`<tr><td style="${style}font-size:15px;line-height:1.55;">${inner}</td></tr>`);
  for (const b of blocks) {
    if (b.kind === "boxend") { closeBox(); continue; }
    if (b.kind === "boxstart") {
      closeBox();
      boxIdx++;
      const c = BOX_COLORS[boxIdx % BOX_COLORS.length];
      out.push(`<tr><td style="padding:16px 28px 0 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.bg};border-left:4px solid ${c.bar};border-radius:8px;"><tr><td style="padding:16px 18px;font-size:15px;line-height:1.55;"><div style="font-size:18px;font-weight:bold;color:${c.title};margin-bottom:8px;">${b.html}</div>`);
      inBox = true;
      continue;
    }
    if (inBox) {
      if (b.kind === "ul") out.push(`<ul style="margin:0 0 8px 18px;padding:0;">${b.html}</ul>`);
      else if (b.kind === "btn") out.push(`<div style="text-align:center;margin:8px 0;">${b.html}</div>`);
      else out.push(`<div style="margin:0 0 8px 0;">${b.html}</div>`);
    } else if (b.kind === "ul") {
      openRow(`<ul style="margin:0 0 8px 18px;padding:0;">${b.html}</ul>`, "padding:10px 28px 0 28px;");
    } else if (b.kind === "btn") {
      out.push(`<tr><td align="center" style="padding:18px 28px 6px 28px;">${b.html}</td></tr>`);
    } else {
      openRow(`<p style="margin:0;">${b.html}</p>`, "padding:14px 28px 0 28px;font-size:16px;");
    }
  }
  closeBox();
  return out.join("\n");
}

function stripToText(text: string): string {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/^##\s+/gm, "")
    .replace(/^---+\s*$/gm, "")
    .replace(/\[\[\s*(.+?)\s*\|\s*(https?:\/\/\S+?)\s*\]\]/g, "$1: $2")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1: $2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const FOOTER: Record<"bg" | "en", (url: string) => { html: string; text: string }> = {
  bg: (url) => ({
    html: `Получаваш това писмо, защото имаш профил в CatchCount. Ако не искаш да получаваш такива съобщения, <a href="${esc(url)}" style="color:#6a7b84;">отпиши се с един клик</a>.`,
    text: `Получаваш това писмо, защото имаш профил в CatchCount. Ако не искаш такива съобщения, отпиши се тук: ${url}`,
  }),
  en: (url) => ({
    html: `You get this e-mail because you have a CatchCount account. If you do not want to receive such messages, <a href="${esc(url)}" style="color:#6a7b84;">unsubscribe with one click</a>.`,
    text: `You get this e-mail because you have a CatchCount account. If you do not want such messages, unsubscribe here: ${url}`,
  }),
};

export interface Template { subject_bg: string; body_bg: string; subject_en: string; body_en: string; subject_both: string }

export interface Rendered { subject: string; html: string; text: string }

/** One finished e-mail for one person: `version` picks the language(s), `unsubUrl` is his own link. */
export function renderMail(t: Template, version: Version, name: string, unsubUrl: string): Rendered {
  const parts: { lang: "bg" | "en"; body: string }[] = version === "both"
    ? [{ lang: "bg", body: t.body_bg }, { lang: "en", body: t.body_en }]
    : version === "bg" ? [{ lang: "bg", body: t.body_bg }] : [{ lang: "en", body: t.body_en }];
  const subject = version === "both" ? (t.subject_both || `${t.subject_bg} / ${t.subject_en}`) : version === "bg" ? t.subject_bg : t.subject_en;
  const inner = parts.map((p, i) => {
    const sep = i > 0 ? `<tr><td style="padding:26px 28px 0 28px;"><div style="border-top:2px dashed #c9d6dd;"></div></td></tr>` : "";
    return sep + renderBody(fillName(p.body, name));
  }).join("\n");
  const footerHtml = parts.map((p) => FOOTER[p.lang](unsubUrl).html).join("<br><br>");
  const footerText = parts.map((p) => FOOTER[p.lang](unsubUrl).text).join("\n\n");
  const preheader = esc(stripToText(fillName(parts[0].body, name)).replace(/\s+/g, " ").slice(0, 110));
  const html = `<!DOCTYPE html>
<html lang="${version === "en" ? "en" : "bg"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef3f6;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3f6;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1c2b33;">
<tr><td style="background:#0e5a73;padding:22px 28px;color:#ffffff;font-size:22px;font-weight:bold;">CatchCount</td></tr>
${inner}
<tr><td style="height:22px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="background:#f4f7f9;padding:16px 28px;font-size:12px;line-height:1.5;color:#6a7b84;">${footerHtml}</td></tr>
</table></td></tr></table>
</body></html>`;
  const text = parts.map((p) => stripToText(fillName(p.body, name))).join("\n\n----------\n\n") + "\n\n" + footerText;
  return { subject, html, text };
}

// ---------- unsubscribe page ----------

const UNSUB_TEXT = {
  bg: { title: "Отписване от съобщения", confirm: "Искаш ли да спрем да ти пращаме новини и напомняния по имейл от CatchCount? Съобщенията в приложението и имейлите за твоя профил (вход, парола) не се променят.", button: "Отпиши ме", doneTitle: "Отписан си", done: "Няма да получаваш повече новини и напомняния по имейл от CatchCount.", app: "Към приложението", invalidTitle: "Невалидна връзка", invalid: "Тази връзка за отписване е невалидна или непълна." },
  en: { title: "Unsubscribe from messages", confirm: "Do you want us to stop sending you news and reminders by e-mail from CatchCount? The messages inside the app and the e-mails about your account (sign-in, password) do not change.", button: "Unsubscribe", doneTitle: "You are unsubscribed", done: "You will not get news and reminders by e-mail from CatchCount any more.", app: "Open the app", invalidTitle: "Invalid link", invalid: "This unsubscribe link is invalid or incomplete." },
};

export function newsUnsubscribeHtml(lang: string, kind: "confirm" | "done" | "invalid", actionUrl?: string): string {
  const t = UNSUB_TEXT[String(lang).toLowerCase().startsWith("bg") ? "bg" : "en"];
  const title = kind === "confirm" ? t.title : kind === "done" ? t.doneTitle : t.invalidTitle;
  const text = kind === "confirm" ? t.confirm : kind === "done" ? t.done : t.invalid;
  const appUrl = env.PUBLIC_APP_URL.replace(/\/+$/, "");
  return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>` +
    `<style>body{font-family:system-ui,sans-serif;background:#f1f5f9;margin:0;padding:24px;color:#0f172a}main{max-width:460px;margin:40px auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 1px 4px rgba(0,0,0,.08)}h1{font-size:20px;margin:0 0 12px}p{line-height:1.5;color:#334155}button,a.btn{display:inline-block;margin-top:8px;background:#0891b2;color:#fff;border:0;border-radius:10px;padding:12px 18px;font-size:15px;text-decoration:none;cursor:pointer}</style></head>` +
    `<body><main><h1>${esc(title)}</h1><p>${esc(text)}</p>` +
    (kind === "confirm" && actionUrl ? `<form method="POST" action="${esc(actionUrl)}"><button type="submit">${esc(t.button)}</button></form>` : "") +
    `<p><a class="btn" href="${esc(appUrl)}">${esc(t.app)}</a></p></main></body></html>`;
}

// ---------- default texts ----------

const FISHERS_TEMPLATE: Template = {
  subject_bg: "Рибата е бавна през този сезон: планирай излета си и започни по-лесно",
  subject_en: "The fish are slow this season: plan your trip and start fishing more easily",
  subject_both: "Планирай излета си с CatchCount / Plan your trip with CatchCount",
  body_bg: `Здравей, {name},

Не сме те виждали в CatchCount от известно време. Знаем, че през този сезон рибата не е много активна и не всеки ден си струва да тръгнеш към водата. Затова добавихме неща, които ти помагат да избереш кога да излезеш и как да поведеш риболова си.

## 1. „Бъди подготвен“: кога е най-подходящо да планираш риболова
Препоръките са според метеорологичните условия за избраното от теб място:

- **Календар за 9 дни напред.** Във всеки ден виждаш процент активност, оцветен според условията. Така разбираш кои дни си струват.
- **Най-добри периоди от деня.** Денят е разделен на шест периода, от сутрин рано до вечер. Приложението показва кои са най-подходящи и защо: стабилно налягане, умерен вятър, подходяща температура на водата.
- **Твоето място.** Избираш водоем или точка на картата, а можеш да потърсиш и по адрес.
- **Метеорология за последните 48 часа** и препоръка за разстояние и дълбочина според сезона.
- **Запазени планове** за следващия излет.

Процентите показват условията, не гарантират улов.
---

## 2. „Активна сесия“: нов, по-ясен интерфейс
Когато започнеш риболов, избираш как ще го водиш:

- **Свободен риболов.** Работиш с няколко въдици на отделни хранителни петна, до пет. Всяко петно има свой таймер, свои хвърляния и своя статистика. Виждаш на един поглед къде кълве, а в края на сесията получаваш анализ по петна.
- **Състезателен режим.** Работиш с една въдица, която подаваш на няколко хранителни петна. Има един общ обратен брояч, таймери по етапи (настаняване, тежка захранка, старт и край) и лента с последните хвърляния, а приложението подсказва кога да смениш петното.

Така сесията съвпада с начина, по който наистина ловиш. Записът на улов е с няколко докосвания.

Можеш да наблюдаваш в реално време и активните състезания, организирани в платформата.
---

Подробно описание на всички функции на приложението можеш да намериш на нашата публична страница: [catchcount.app/homepage](https://catchcount.app/homepage).

[[Отвори CatchCount | https://catchcount.app]]

Наслука,
Екипът на CatchCount`,
  body_en: `Hi {name},

We haven't seen you in CatchCount for a while. We know the fish are not very active this season and it is not worth going to the water every day. That is why we added things that help you choose when to go out and how to run your fishing.

## 1. “Be Prepared”: when is the best time to plan your fishing
The recommendations are based on the weather conditions for the place you choose:

- **Calendar for 9 days ahead.** For every day you see an activity percentage, coloured by the conditions. So you know which days are worth it.
- **Best periods of the day.** The day is split into six periods, from early morning to evening. The app shows which are the best and why: stable pressure, moderate wind, a suitable water temperature.
- **Your place.** You pick a water or a point on the map, or search by address.
- **Weather for the last 48 hours** and a recommendation for distance and depth by season.
- **Saved plans** for your next trip.

The percentages show the conditions; they do not guarantee a catch.
---

## 2. “Active session”: a new, clearer interface
When you start fishing you choose how to run it:

- **Free fishing.** You work with several rods on separate feeding spots, up to five. Every spot has its own timer, casts and statistics. You see at a glance where the fish bite, and at the end of the session you get an analysis by spot.
- **Competition mode.** You work with one rod that you move between several feeding spots. There is one shared countdown, timers by stage (settling in, heavy groundbait, start and end) and a strip with the latest casts, and the app tells you when to change the spot.

So the session matches the way you really fish. Logging a catch takes a few taps.

You can also follow the active competitions organised on the platform in real time.
---

A detailed description of all the features of the app is on our public page: [catchcount.app/en/fishing-app](https://catchcount.app/en/fishing-app).

[[Open CatchCount | https://catchcount.app]]

Good luck,
The CatchCount team`,
};

// v7.009 - a second text for the owners of waters: reservations and competitions matter to them, not "Be prepared".
const OWNERS_TEMPLATE: Template = {
  subject_bg: "Резервации и състезания за твоя водоем: всичко на едно място в CatchCount",
  subject_en: "Reservations and competitions for your water: all in one place in CatchCount",
  subject_both: "Резервации и състезания за твоя водоем / Reservations and competitions for your water",
  body_bg: `Здравей, {name},

Като собственик на водоем в CatchCount имаш инструменти, с които да приемаш резервации без обаждания и да организираш състезания по ясен ред. Ето накратко какво можеш да ползваш.

## 1. Резервации на места
Рибарите виждат твоя водоем в приложението и заявяват място:

- **Периоди, сектори и боксове.** Определяш периодите, в които приемаш резервации, и даваш свои имена на секторите и боксовете (например „А-1“). Боксовете се нареждат на интерактивна карта на водоема, а можеш да качиш и схема.
- **Рибарите избират сами.** Виждат свободните боксове и заявяват; заетите са неактивни. Ти следиш всички резервации от едно място.
- **Известия при промяна.** Ако преименуваш или преместиш бокс, хората с резервация получават съобщение. Ако премахнеш резервиран бокс, избираш нов за всяка засегната резервация или я отменяш.
- **Абонаментни карти** за редовните ти клиенти.

Плащането за твоята услуга остава пряко между рибаря и теб: CatchCount не получава и не държи пари.
---

## 2. Състезания на твоя водоем
- **Организираш състезание в приложението:** сектори и боксове, жребий, часове, записване на участниците, индивидуално или отборно, класическо или френско точкуване.
- **Записване с одобрение.** Решаваш дали записванията се одобряват автоматично по ред, или ръчно. Чакащите и резервите се подреждат, а останалите получават съобщение, когато местата се заемат.
- **Състезание в реално време.** Класирането се следи на живо от участници и зрители.
- **Лиги.** Организатор на лига може да изпрати заявка за твоя водоем. Ти отговаряш с дати и бокс, а потвърдените боксове се блокират за обикновени резервации.
---

Подробно описание на всички функции на приложението можеш да намериш на нашата публична страница: [catchcount.app/homepage](https://catchcount.app/homepage).

[[Отвори CatchCount | https://catchcount.app]]

Наслука,
Екипът на CatchCount`,
  body_en: `Hi {name},

As the owner of a water in CatchCount you have tools to take reservations without phone calls and to run competitions in a clear order. Here is a short overview of what you can use.

## 1. Reservations of places
Anglers see your water in the app and request a place:

- **Periods, sectors and boxes.** You set the periods in which you take reservations and give your own names to the sectors and boxes (for example “A-1”). The boxes are placed on an interactive map of the water, and you can also upload a scheme.
- **Anglers choose by themselves.** They see the free boxes and send a request; the taken ones are disabled. You follow all the reservations in one place.
- **Notices about changes.** If you rename or move a box, the people with a reservation get a message. If you remove a reserved box, you choose a new one for every affected reservation or cancel it.
- **Season cards** for your regular customers.

The payment for your service stays directly between the angler and you: CatchCount does not receive or hold money.
---

## 2. Competitions on your water
- **You organise a competition in the app:** sectors and boxes, the draw, times, registration of the participants, individual or team, classic or French scoring.
- **Registration with approval.** You decide whether registrations are approved automatically in order or by hand. The waiting list and the reserves are kept in order, and the others get a message when the places are taken.
- **Live competition.** The ranking is followed live by the participants and the spectators.
- **Leagues.** A league organiser can send a request for your water. You answer with dates and boxes, and the confirmed boxes are blocked for ordinary reservations.
---

A detailed description of all the features of the app is on our public page: [catchcount.app/en/fishing-app](https://catchcount.app/en/fishing-app).

[[Open CatchCount | https://catchcount.app]]

Good luck,
The CatchCount team`,
};

export interface Preset { id: string; label: string; roles: string[]; template: Template }
/** The texts the administrator can start from. The id is also the "kind" of the campaign: the cooldown counts only e-mails of the same kind. */
export const PRESETS: Preset[] = [
  { id: "reactivation", label: "Рибари: „Бъди подготвен“ и нова „Активна сесия“", roles: ["regular"], template: FISHERS_TEMPLATE },
  { id: "owners", label: "Собственици на водоеми: резервации и състезания", roles: ["water_owner"], template: OWNERS_TEMPLATE },
];
export const DEFAULT_TEMPLATE: Template = FISHERS_TEMPLATE;
export function presetOf(id: unknown): Preset { return PRESETS.find((p) => p.id === id) || PRESETS[0]; }
