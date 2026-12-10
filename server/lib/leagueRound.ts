import { sql } from "../db.js";
import { sendEmail } from "./email.js";
import { escapeHtml } from "./competitionMailText.js";
import type { AuthUser } from "../middleware/auth.js";
import { createMessage } from "../routes/messages.js";
import { leagueRoundText, fillRoundText } from "./leagueRoundText.js";

// v6.081 — the request of a league to a water body. The organizer of a league asks the owner of a water body for a round (how many
// competitors, which dates); the owner answers with the sectors and boxes he has (and may suggest another date); the organizer
// accepts and the competition is created in his name on that water. This file holds the pure checks (used by guardLeagueRound in
// routes/entities.ts) and the notices (in-app inbox + push + e-mail, in the language of the recipient).

export const MAX_ROUND_PARTICIPANTS = 500;
const MAX_SECTORS = 60;
const MAX_BOXES = 600;
const MAX_LABEL = 40;
const MAX_NOTE = 500;

/** A real calendar day "YYYY-MM-DD". */
export function validDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** The expected number of competitors: an integer 1..MAX_ROUND_PARTICIPANTS (a number or a numeric text). */
export function validParticipants(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_ROUND_PARTICIPANTS ? n : null;
}

export interface OfferCount { sectors: number; boxes: number }

/**
 * The sectors and boxes the owner offers: a JSON array [{ "name": "A", "boxes": ["1","2"] }] (the same shape as Competition.sectors_config).
 * Returns the counts, or null when it is not a usable list (no sector with a box, too many, labels that are not short texts, a box
 * label used twice in a sector).
 */
export function offerCount(raw: unknown): OfferCount | null {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try { v = JSON.parse(raw); } catch { return null; }
  }
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_SECTORS) return null;
  let sectors = 0;
  let boxes = 0;
  const names = new Set<string>();
  for (const g of v) {
    if (!g || typeof g !== "object") return null;
    const name = (g as any).name;
    const list = (g as any).boxes;
    if (typeof name !== "string" || name.trim().length > MAX_LABEL || !Array.isArray(list)) return null;
    if (list.length === 0) continue;
    const nameKey = name.trim().toLowerCase();
    if (names.has(nameKey)) return null;
    names.add(nameKey);
    const seen = new Set<string>();
    for (const b of list) {
      if (typeof b !== "string" && typeof b !== "number") return null;
      const label = String(b).trim();
      if (!label || label.length > MAX_LABEL) return null;
      const key = label.toLowerCase();
      if (seen.has(key)) return null;
      seen.add(key);
      boxes++;
    }
    sectors++;
  }
  if (sectors === 0 || boxes === 0 || boxes > MAX_BOXES) return null;
  return { sectors, boxes };
}

/** A note of the request / of the answer: plain text of at most MAX_NOTE characters. */
export function cleanNote(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, MAX_NOTE) : "";
}

/** The check of the fields of the request (a league organizer writes them); returns an error text or null. */
export function checkRequestFields(p: Record<string, any>): string | null {
  if ("expected_participants" in p && p.expected_participants != null && p.expected_participants !== "" && validParticipants(p.expected_participants) == null) return "Bad number of competitors";
  for (const k of ["date_from", "date_to"]) if (k in p && p[k] != null && p[k] !== "" && !validDay(p[k])) return "Bad date";
  if (p.date_from && p.date_to && String(p.date_to) < String(p.date_from)) return "Bad period";
  return null;
}

/** The check of the answer of the owner (the offer): sectors and dates; returns an error text or null. */
export function checkOfferFields(p: Record<string, any>, req: { date_from?: unknown; date_to?: unknown }): string | null {
  if (!offerCount(p.offer_sectors)) return "The sectors and boxes of the offer are needed";
  const from = p.offer_date_from || req.date_from;
  const to = p.offer_date_to || from;
  if (from != null && from !== "" && !validDay(from)) return "Bad date";
  if (to != null && to !== "" && !validDay(to)) return "Bad date";
  if (from && to && String(to) < String(from)) return "Bad period";
  return null;
}

const fmtDay = (iso: unknown): string => {
  const s = String(iso || "");
  return validDay(s) ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : s;
};

/** "10.12.2026" for one day, "10.12.2026 – 12.12.2026" for a period. */
export function periodText(from: unknown, to: unknown): string {
  const a = fmtDay(from);
  const b = fmtDay(to);
  if (!a) return "";
  return !b || b === a ? a : `${a} – ${b}`;
}

export type RoundEvent = "request" | "offered" | "counter" | "declined" | "accepted";

/** Which notice a change of a round makes (null = none). `before` is null for a new round. */
export function roundEventOf(before: Record<string, any> | null, after: Record<string, any>): RoundEvent | null {
  const was = before ? before.status : null;
  const now = after.status;
  if (now === was) return null;
  if (now === "invited" && !before) return after.expected_participants || after.request_sectors ? "request" : null; // the old invitation (no details) is only on the page; v6.085 - a request with boxes always tells the owner
  if (now === "offered") {
    const sameDay = (after.offer_date_from || after.date_from) === after.date_from && ((after.offer_date_to || after.offer_date_from || after.date_to || after.date_from) === (after.date_to || after.date_from));
    return sameDay ? "offered" : "counter";
  }
  if (now === "declined") return "declined";
  if (now === "accepted" && was === "offered") return "accepted";
  return null;
}

/**
 * Tells the other side about a change of the round: the owner of the water body about a new request and about an accepted offer, the
 * organizer of the league about the answer (offer, another date, refusal). In-app message + push, and an e-mail, each in the
 * language of the recipient. Never throws (a notice must not fail the request that caused it).
 */
export async function notifyLeagueRound(before: Record<string, any> | null, after: Record<string, any>, actor: AuthUser | null | undefined): Promise<void> {
  try {
    const event = roundEventOf(before, after);
    if (!event) return;
    const leagues = await sql<{ name: string | null; created_by_id: string | null }[]>`SELECT name, created_by_id FROM leagues WHERE id = ${String(after.league_id)}`;
    const wbs = await sql<{ name: string | null; created_by_id: string | null }[]>`SELECT name, created_by_id FROM water_bodies WHERE id = ${String(after.water_body_id)}`;
    const league = leagues[0];
    const wb = wbs[0];
    if (!league || !wb) return;
    const toWaterBody = event === "request" || event === "accepted";
    const recipientId = toWaterBody ? wb.created_by_id : league.created_by_id;
    if (!recipientId || recipientId === actor?.id) return;
    let users: { id: string; email: string | null; language?: string | null }[] = [];
    try {
      users = await sql<{ id: string; email: string | null; language: string | null }[]>`SELECT id, email, language FROM users WHERE id = ${recipientId}`;
    } catch {
      users = await sql<{ id: string; email: string | null }[]>`SELECT id, email FROM users WHERE id = ${recipientId}`;
    }
    const u = users[0];
    if (!u) return;
    const counts = offerCount(after.offer_sectors || after.request_sectors); // v6.084
    // v6.100 - the times the organizer asks for (start - end) go with the date
    let tm = "";
    try {
      const o = typeof after.comp_times === "string" ? JSON.parse(after.comp_times) : after.comp_times;
      const st = o && typeof o.start === "string" ? o.start : "";
      const en = o && typeof o.end === "string" ? o.end : "";
      tm = st && en ? ` ${st}–${en}` : st ? ` ${st}` : "";
    } catch { /* no times */ }
    const asked = periodText(after.date_from, after.date_to) + tm;
    const offerFrom = after.offer_date_from || after.date_from;
    const offerTo = after.offer_date_to || (after.offer_date_from ? after.offer_date_from : after.date_to || after.date_from);
    const noteRaw = event === "request" ? cleanNote(after.request_note) : cleanNote(after.owner_note);
    const vars: Record<string, string> = {
      league: String(league.name || ""),
      wb: String(wb.name || after.water_body_name || ""),
      round: String(after.round_no ?? ""),
      n: String(after.expected_participants ?? ""),
      period: event === "request" ? asked : periodText(offerFrom, offerTo) + tm,
      asked,
      boxes: String(counts?.boxes ?? ""),
      sectors: String(counts?.sectors ?? ""),
      note: noteRaw ? ` "${noteRaw}"` : "",
    };
    const txt = leagueRoundText(u.language);
    const title = event === "request" ? txt.reqTitle : event === "accepted" ? txt.accTitle : txt.ansTitle;
    const bodyT = event === "request" ? (after.request_sectors ? txt.reqBodyBoxes : txt.reqBody) : event === "offered" ? txt.offerBody : event === "counter" ? txt.counterBody : event === "declined" ? txt.declBody : txt.accBody;
    const body = fillRoundText(bodyT, vars);
    const k = event === "request" ? (after.request_sectors ? "lrReqB" : "lrReq") : event === "offered" ? "lrOffer" : event === "counter" ? "lrCounter" : event === "declined" ? "lrDecl" : "lrAcc";
    const stamp = String(after.updated_at ? new Date(after.updated_at as any).getTime() : Date.now());
    let duplicate = false;
    try {
      const res = await createMessage({
        senderId: actor?.id ?? null,
        senderName: actor ? String(actor.full_name || actor.email || "") : "",
        scope: "round",
        scopeId: String(after.id),
        scopeTitle: vars.league,
        kind: "leagueRound",
        title,
        body,
        link: "/leagues",
        units: [{ id: `u:${u.id}`, name: "—", userId: u.id }],
        extKey: `lr-${event}:${String(after.id)}:${stamp}:${u.id}`,
        push: true,
        i18n: { k, v: vars },
      });
      duplicate = !!res.duplicate;
    } catch (e) {
      console.warn(`[league round ${event}] inbox message failed:`, (e as Error).message);
    }
    if (!duplicate && u.email) {
      try {
        await sendEmail({ to: u.email, subject: `${title} — ${vars.league}`, html: `<p>${escapeHtml(body)}</p>` });
      } catch (e) {
        console.error(`[league round ${event}] e-mail failed:`, (e as Error).message);
      }
    }
  } catch (e) {
    console.error("[league round] notice failed:", (e as Error).message);
  }
}

/**
 * The organizer of a league may create the competition of a round on the water of somebody else once the owner of the water has
 * confirmed the request (status "offered"): the competition is his, not the owner's of the water. True only for that case.
 */
export async function leagueMayCreateCompetition(user: AuthUser | null | undefined, body: Record<string, any>): Promise<boolean> {
  try {
    if (!user?.id || !body || typeof body.league_id !== "string" || typeof body.water_body_id !== "string" || !body.league_id || !body.water_body_id) return false;
    const rows = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n
      FROM league_rounds r JOIN leagues l ON l.id::text = r.league_id
      WHERE r.league_id = ${body.league_id} AND r.water_body_id = ${body.water_body_id} AND r.status = 'offered' AND l.created_by_id::text = ${user.id}
    `;
    return (rows[0]?.n ?? 0) > 0;
  } catch {
    return false;
  }
}
