import { sql } from "../db.js";
import { addColumns } from "./columns.js";
import { offerCount, validDay } from "./leagueRound.js";

// v6.084 — the boxes of a league round are RESERVED by the organizer of the league, in the model of the ordinary reservations: the sectors and boxes
// are chosen from the scheme of the water body (WaterBody.default_sectors_config) for the days of the round, and they are taken at once as
// reservations (sector_reservations.league_round_id = the round). The owner of the water only confirms the places and the date (or suggests
// another date, or declines): a declined / removed round gives the boxes back, another date moves them. The reservations are written ONLY here
// (the server), never by a client, so nobody can mark a reservation as "of a round" or take boxes of others this way.

export const MAX_ROUND_DAYS = 7;
export const MAX_ROUND_ROWS = 2000;

export interface BoxSector { name: string; boxes: string[] }

/** The label a box has in the ordinary reservations (src/lib/sectorLabels.js): "<sector>-<box>". */
export const boxLabel = (sector: string, box: string): string => `${sector.trim()}-${box.trim()}`;

/** The sectors of a JSON text (the shape of Competition.sectors_config / WaterBody.default_sectors_config); [] when it is not usable. */
export function parseSectors(raw: unknown): BoxSector[] {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return [];
    try { v = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  const out: BoxSector[] = [];
  for (const g of v) {
    if (!g || typeof g !== "object") continue;
    const name = String((g as any).name ?? "").trim();
    const boxes = Array.isArray((g as any).boxes) ? (g as any).boxes.map((b: unknown) => String(b ?? "").trim()).filter(Boolean) : [];
    if (name && boxes.length > 0) out.push({ name, boxes });
  }
  return out;
}

export const labelsOf = (sectors: BoxSector[]): string[] => sectors.flatMap((s) => s.boxes.map((b) => boxLabel(s.name, b)));

/** Every day of the period (inclusive); [] when a date is not a real day, the period is backwards or longer than MAX_ROUND_DAYS. */
export function daysBetween(from: unknown, to: unknown): string[] {
  if (!validDay(from)) return [];
  const end = to == null || to === "" ? from : to;
  if (!validDay(end) || end < from) return [];
  const out: string[] = [];
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); ; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    out.push(d);
    if (d === end) break;
    if (out.length > MAX_ROUND_DAYS) return [];
  }
  return out;
}

/** The period the boxes of a round are held for: the date the owner suggested (when he answered), else the requested one; none when declined. */
export function heldPeriod(round: Record<string, any>): { from: string; to: string } | null {
  if (String(round.status || "invited") === "declined") return null;
  const answered = round.status === "offered" || round.status === "accepted";
  const from = answered && round.offer_date_from ? round.offer_date_from : round.date_from;
  const to = answered && round.offer_date_from ? round.offer_date_to || round.offer_date_from : round.date_to || round.date_from;
  return from ? { from: String(from), to: String(to || from) } : null;
}

/** The (day, label) pairs a round holds; [] when the round has no usable boxes / period or would hold too many. */
export function heldCells(round: Record<string, any>): { day: string; label: string }[] {
  if (!round.request_sectors) return [];
  const p = heldPeriod(round);
  if (!p) return [];
  const days = daysBetween(p.from, p.to);
  const labels = labelsOf(parseSectors(round.request_sectors));
  if (days.length === 0 || labels.length === 0 || days.length * labels.length > MAX_ROUND_ROWS) return [];
  return days.flatMap((day) => labels.map((label) => ({ day, label })));
}

let columnReady: Promise<boolean> | null = null;
/** sector_reservations.league_round_id exists (added when the first round holds boxes; only the missing column, no lock wait: lib/columns.ts). */
export function ensureRoundColumn(): Promise<boolean> {
  if (!columnReady) {
    columnReady = addColumns("sector_reservations", [{ name: "league_round_id", type: "TEXT" }], "league-round-boxes").then((ok) => {
      if (!ok) columnReady = null;
      return ok;
    });
  }
  return columnReady;
}

const fmt = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** The scheme (sectors and boxes) the owner of the water has defined; [] when he has not. */
export async function waterScheme(waterBodyId: unknown): Promise<BoxSector[]> {
  try {
    const rows = await sql<{ default_sectors_config: string | null }[]>`SELECT default_sectors_config FROM water_bodies WHERE id::text = ${String(waterBodyId ?? "")}`;
    return parseSectors(rows[0]?.default_sectors_config);
  } catch {
    return [];
  }
}

/**
 * The check of a NEW request with boxes (the organizer writes it): the sectors are usable, every box is in the scheme of the water (when the
 * owner has defined one), the period is 1..MAX_ROUND_DAYS real days and nobody holds one of the boxes on one of the days. Returns an error text or null.
 * On success `payload.request_sectors` is the clean JSON text and `payload.expected_participants` the number of boxes.
 */
export async function checkRequestBoxes(payload: Record<string, any>): Promise<string | null> {
  const counts = offerCount(payload.request_sectors);
  if (!counts) return "The sectors and boxes of the request are needed";
  const sectors = parseSectors(payload.request_sectors);
  const scheme = await waterScheme(payload.water_body_id);
  if (scheme.length > 0) {
    const known = new Set(labelsOf(scheme));
    for (const l of labelsOf(sectors)) if (!known.has(l)) return "A box is not in the scheme of the water body";
  }
  if (!validDay(payload.date_from)) return "Bad date";
  const days = daysBetween(payload.date_from, payload.date_to || payload.date_from);
  if (days.length === 0) return "The period is from 1 to 7 days";
  if (days.length * counts.boxes > MAX_ROUND_ROWS) return "Too many boxes for these days";
  payload.request_sectors = JSON.stringify(sectors);
  payload.expected_participants = String(counts.boxes);
  return null;
}

/**
 * v6.097 — the setup of the competition of a round the organizer writes with the request: `comp_scoring` ("classic" / "french") and `comp_sectors`
 * (the SAME boxes as `request_sectors` - by number - only grouped and named as he wants). A wrong value is an error; an empty one is removed.
 * `requestSectors` is the (held) request of the round. Returns an error text or null; on success the fields hold clean values.
 */
/** v6.100 - the times of the race: {settle, heavy, start, end}, each "HH:MM" or ""; returns the clean JSON text, "" when no time is set, null when a time is not usable. */
export function cleanTimes(raw: unknown): string | null {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return "";
    try { v = JSON.parse(raw); } catch { return null; }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, string> = {};
  for (const k of ["settle", "heavy", "start", "end"]) {
    const x = (v as any)[k];
    if (x == null || x === "") { out[k] = ""; continue; }
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(x).trim());
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    out[k] = `${m[1].padStart(2, "0")}:${m[2]}`;
  }
  return Object.values(out).some(Boolean) ? JSON.stringify(out) : "";
}

export function checkCompSetup(payload: Record<string, any>, requestSectors: unknown): string | null {
  if ("comp_times" in payload) {
    if (payload.comp_times == null || payload.comp_times === "") delete payload.comp_times;
    else {
      const c = cleanTimes(payload.comp_times);
      if (c == null) return "Bad time of the competition";
      if (c === "") delete payload.comp_times; else payload.comp_times = c;
    }
  }
  if ("comp_scoring" in payload) {
    const v = payload.comp_scoring;
    if (v == null || v === "") delete payload.comp_scoring;
    else if (v !== "classic" && v !== "french") return "Bad scoring system";
  }
  if ("comp_sectors" in payload) {
    const v = payload.comp_sectors;
    if (v == null || v === "") { delete payload.comp_sectors; return null; }
    if (!offerCount(v)) return "The sectors of the competition are not usable";
    const asked = parseSectors(requestSectors);
    if (asked.length === 0) return "The sectors of the competition need a request with boxes";
    const flat = (l: BoxSector[]) => l.flatMap((s) => s.boxes.map((b) => b.trim().toLowerCase())).sort();
    const grouped = parseSectors(v);
    const a = flat(asked);
    const b = flat(grouped);
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) return "The competition must have exactly the boxes of the request";
    payload.comp_sectors = JSON.stringify(grouped);
  }
  return null;
}

/** The (day, label) pairs of the round that somebody else already holds ("Box already reserved: A-3 (10.12.2026)"), or null when all are free. */
export async function roundConflict(round: Record<string, any>): Promise<string | null> {
  const cells = heldCells(round);
  if (cells.length === 0) return null;
  if (!(await ensureRoundColumn())) return null; // the table cannot take the marker now: the plain reservation check still guards the boxes
  const days = [...new Set(cells.map((c) => c.day))];
  const labels = [...new Set(cells.map((c) => c.label))];
  const taken = await sql<{ day: string; label: string }[]>`
    SELECT left(date::text, 10) AS day, btrim(sector_number::text) AS label FROM sector_reservations
    WHERE water_body_id::text = ${String(round.water_body_id ?? "")} AND status = 'active'
      AND left(date::text, 10) IN ${sql(days)} AND btrim(sector_number::text) IN ${sql(labels)}
      AND (league_round_id IS NULL OR league_round_id <> ${String(round.id ?? "")})
  `;
  const set = new Set(taken.map((t) => `${t.day}|${t.label}`));
  const hit = cells.find((c) => set.has(`${c.day}|${c.label}`));
  return hit ? `Box already reserved: ${hit.label} (${fmt(hit.day)})` : null;
}

/** Makes the reservations of the round match what it holds now: missing ones are added, ones that are not held any more are cancelled. */
export async function syncRoundBoxes(round: Record<string, any>): Promise<void> {
  if (!round.request_sectors) return;
  if (!(await ensureRoundColumn())) return;
  const id = String(round.id);
  const key = (d: string, l: string) => `${d}|${l}`;
  const want = heldCells(round);
  const wantKeys = new Set(want.map((c) => key(c.day, c.label)));
  const current = await sql<{ id: string; day: string; label: string }[]>`
    SELECT id::text AS id, left(date::text, 10) AS day, btrim(sector_number::text) AS label FROM sector_reservations WHERE league_round_id = ${id} AND status = 'active'
  `;
  const haveKeys = new Set(current.map((r) => key(r.day, r.label)));
  const drop = current.filter((r) => !wantKeys.has(key(r.day, r.label)));
  const add = want.filter((c) => !haveKeys.has(key(c.day, c.label)));
  if (drop.length > 0) await sql`UPDATE sector_reservations SET status = 'cancelled', updated_at = now() WHERE id::text IN ${sql(drop.map((r) => r.id))}`;
  if (add.length === 0) return;
  let who = "";
  try {
    const l = await sql<{ name: string | null }[]>`SELECT name FROM leagues WHERE id::text = ${String(round.league_id ?? "")}`;
    who = String(l[0]?.name || "").trim();
  } catch { /* the name is only a label */ }
  const name = `${who || "League"} · ${round.round_no ?? ""}`.trim().slice(0, 80);
  const rows = add.map((c) => ({
    water_body_id: String(round.water_body_id ?? ""), water_body_name: String(round.water_body_name ?? ""), availability_id: null, date: c.day, sector_number: c.label,
    reserved_by_name: name, reserved_by_phone: null, arrival_time: "", fee: 0, payment_status: "pending", status: "active", created_by_id: round.created_by_id ?? null, league_round_id: id,
  }));
  const keys = Object.keys(rows[0]);
  try {
    await sql`INSERT INTO sector_reservations ${sql(rows, ...keys)}`;
  } catch (e) {
    if (drop.length > 0) await sql`UPDATE sector_reservations SET status = 'active', updated_at = now() WHERE id::text IN ${sql(drop.map((r) => r.id))}`; // nothing is lost when the new days cannot be taken
    throw e;
  }
}

/** The round is removed or declined: its boxes are free again. */
export async function releaseRoundBoxes(roundId: unknown): Promise<void> {
  try {
    if (!(await ensureRoundColumn())) return;
    await sql`UPDATE sector_reservations SET status = 'cancelled', updated_at = now() WHERE league_round_id = ${String(roundId)} AND status = 'active'`;
  } catch (e) {
    console.error("[league round] boxes could not be released:", (e as Error).message);
  }
}
