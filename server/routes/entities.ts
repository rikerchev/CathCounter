import { sql } from "../db.js";
import { absoluteUrl } from "../lib/url.js";
import { ENTITIES } from "../schema/entities.generated.js";
import type { EntityDef } from "../schema/entities.generated.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { isAllowed } from "../middleware/authorize.js";
import { handleUserEntityRoute } from "./userEntity.js";
import { gcPhotoUrl } from "../lib/photoGc.js";
import { competitionOverServer } from "../lib/competitionOver.js";
import { rebalanceCompetition } from "../lib/competitionRebalance.js";
import { tablesSecured, enableRls } from "../lib/rls.js";
import { addColumns } from "../lib/columns.js";
import { guardSponsorWrite, guardLeagueConfigSponsors } from "../lib/sponsorApproval.js"; // v7.049
import { isLimited, recordEvent } from "../lib/rateLimit.js";
import { checkPhone } from "../lib/phone.js"; // v6.083
import { parsePrepay, prepayAppliesOn, prepayDueMs } from "../lib/prepay.js"; // v6.124
import { expireUnpaidReservations, prepayColumnsReady } from "../lib/reservationExpiry.js"; // v6.124
import { cardsReady, isCardDay, cardCoversDay } from "../lib/cards.js"; // v6.125
import { guardCardType, guardReservationCard, maskCards, notifyCard } from "../lib/cardGuard.js"; // v6.125
import { checkRequestBoxes, checkCompSetup, roundConflict, syncRoundBoxes, releaseRoundBoxes, heldCells, heldPeriod } from "../lib/leagueRoundBoxes.js"; // v6.084
import { checkRequestFields, checkOfferFields, cleanNote, validParticipants, notifyLeagueRound, leagueMayCreateCompetition } from "../lib/leagueRound.js"; // v6.081
import { parseMembers, isMember, matchesMember, heldForMembers, decideSlot, notifyRegistration, MAX_PENDING } from "../lib/registrationApproval.js"; // v6.091
import { leagueApprovalOf, isListedName, notifyLeagueMember, MAX_PENDING_MEMBERS } from "../lib/leagueMemberNotice.js"; // v6.102

// Best-effort cleanup of a catch's OLD photo, called only after the row
// that used to point at it has already been updated/deleted — never lets a
// GC failure fail the actual request, since a leftover unused photo is
// harmless (just wasted space), while breaking a save/delete over it would
// not be. Scoped to entityName === "Catch" by every caller below: catches
// are the only entity whose photo_url this app ever overwrites/removes in
// place (ad logos are edited through their own admin flows, not this one).
async function gcOldCatchPhoto(oldPhotoUrl: unknown): Promise<void> {
  if (typeof oldPhotoUrl !== "string" || !oldPhotoUrl) return;
  try {
    await gcPhotoUrl(oldPhotoUrl);
  } catch (e) {
    console.error("gcOldCatchPhoto error:", e);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function columnNames(entity: EntityDef): string[] {
  return entity.columns.map((c) => c.name);
}

// Only allow writing columns the entity actually declares — never trust the
// client for `id`, `created_by_id`, `created_at`, `updated_at`.
function sanitizePayload(entity: EntityDef, body: Record<string, unknown>) {
  const allowed = new Set(columnNames(entity));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (allowed.has(k)) out[k] = v;
  }
  return out;
}

// v3.123 — a column the code knows about (entities.generated.ts) but the
// database does not have yet (a migration that hasn't been applied) would make
// every INSERT/UPDATE that includes it fail with a 500 — in v3.120 that made
// every catch carrying the new water_name/feeder2 fields impossible to sync
// until the migration ran. Fields whose column doesn't exist yet are dropped
// instead, so a deploy can never break saving; once the migration is applied
// they start being stored (the column list is re-read every minute).
const dbColumnsCache = new Map<string, { cols: Set<string>; at: number }>();

// v3.173/v3.174 — the weather columns added after the first release are created on
// first use, so a forgotten migration can never cost the value: without the column it
// would be stripped below, and the next pull would then wipe it from the device too.
const CATCH_WEATHER_COLUMNS = ["air_pressure", "water_temperature", "wind_direction", "pressure_trend", "cast_lat", "cast_lng", "stand_lat", "stand_lng"]; // v7.060 — cast_lat / cast_lng: where the bait landed (marked on the map); v7.062 — stand_lat / stand_lng: where the angler stood (marked by hand, the GPS is 5-10 m off)
let catchWeatherColumnsEnsured: Promise<void> | null = null;
function ensureCatchWeatherColumns(): Promise<void> {
  if (!catchWeatherColumnsEnsured) {
    catchWeatherColumnsEnsured = (async () => {
      // v6.082 — only the columns that are really missing are added, and without waiting for the lock of the table (lib/columns.ts);
      // before, five ALTERs ran on every cold instance and blocked the reads and writes of the catches
      // v5.009 — scale_fish: "кантарна риба" (weighed at once, not put in the keepnet)
      const ok = await addColumns("catches", [...CATCH_WEATHER_COLUMNS.map((name) => ({ name, type: "DOUBLE PRECISION" })), { name: "scale_fish", type: "BOOLEAN" }], "entities");
      dbColumnsCache.delete("catches");
      if (!ok) catchWeatherColumnsEnsured = null; // tried again with a later request
    })().catch((e) => {
      console.warn("[entities] could not add the catches weather columns:", e);
      catchWeatherColumnsEnsured = null;
    });
  }
  return catchWeatherColumnsEnsured;
}

// v4.028 — the merchant banner columns (added by the v4.025 migration) are created
// on first use too. Without the column the value is stripped below, so a banner
// background (or description / link) chosen for a merchant was silently NOT saved
// until the admin applied the migration. Only plain nullable TEXT columns are
// added here — the migration's other steps (custom_ads, deactivating old ads) stay
// in the migration.
// v4.032 — only an administrator may bring a water body / venue into existence
// as "approved", or change its approval status. Everyone else's new record is
// always stored as "pending" (the admin approves it later), and a non-admin
// update can never touch `status` (an owner may otherwise edit their own row,
// which used to be enough to approve it by hand with a crafted request).
const APPROVAL_ENTITIES = new Set(["WaterBody", "Venue"]);

const MERCHANT_BANNER_COLUMNS: Record<string, string[]> = {
  // v6.001 — box_map: the interactive map of the boxes (JSON, see src/lib/boxMap.js)
  water_bodies: ["ad_description", "ad_link", "banner_bg", "box_map"],
  // v5.004 — merchant_kind: "advertiser" marks a Venue that is an advertiser (see src/lib/merchantKinds.js)
  venues: ["banner_bg", "merchant_kind"],
  // v5.007 — the optional brand of an inventory item (Инвентар), also a way to sort it
  baits: ["brand"],
  // v6.003 — live_catch: the unofficial catch a participant reports from Competition mode (JSON, see src/lib/competitionLink.js)
  // v6.018 — ack_state: which messages (pause, resume, message, new times) the participant confirmed with "Разбрах" (JSON, see parseAck)
  // v6.045 — team_id (registration): the team of the participant in a team competition; round_draw (registration): his place
  // (sector + box) in EVERY round of a team competition (JSON, see src/lib/competitionRounds.js)
  // v6.091 — approval (registration): "pending" (waits for the organizer; takes no place and is not visible to the other users) / "approved" /
  // "rejected" (kept as cancelled); NULL = an old registration = approved. approval_mode (competition): "manual" = the organizer approves every
  // registration; member_list (competition): the members of his club (JSON [{ name, phone }]) - approved at once, their places held (see lib/registrationApproval.ts)
  competition_registrations: ["live_catch", "ack_state", "msg_out", "catch_big", "catch_scale_fish", "team_id", "round_draw", "approval", "round_status"],
  // v7.050 — round_status (registration): the status of the participant in every round (JSON array of "" / "dns" / "dsq": fished / did not start / disqualified), set only by the organizer, see src/lib/competitionResults.js
  // v6.028 — catch_big (registration): the biggest fish of the participant per round, weighed after the race (JSON array like catch_results)
  // v6.032 — catch_scale_fish (registration): the weights of the scale fish per round when there are several (JSON list of lists)
  // v6.005 — race_times: the times of the race the organizer sets (JSON, see src/lib/competitionLink.js)
  // v6.011 — race_pause: the pause of the race set by the organizer (JSON, see src/lib/competitionLink.js)
  // v6.013 — race_notice: the pop-up message of the organizer to the participants (JSON, see parseNotice)
  // v6.020 — race_msgs: the private messages of the organizer to chosen participants (JSON list, see src/lib/compInbox.js);
  // msg_out (registration): what the participant sends to the organizer - his messages and the scale fish alerts
  // v6.038 — visible_all (BOOLEAN): the competition is visible for every registered user (NULL = yes, the old ones);
  // v6.039 — scoring_system (TEXT): "classic" (NULL = classic) or "french" (see src/lib/frenchScoring.js)
  // live_all (BOOLEAN): every user may open "Състезание в реално време" of it (NULL = no, only organizer / admin / participants)
  // v6.045 — team_config (TEXT): a team competition - the size of a team and the teams (JSON, see src/lib/competitionRounds.js)
  // v6.048 — league_id (TEXT, the id of a League) + league_round (TEXT, the number of the round): the competition is a round of the league
  // v7.048 — sponsor_banners (TEXT): the sponsor banners of the competition (JSON { seconds, items: [{ name, description, logo_url, logo_size, link, bg }] }, see src/lib/sponsorBanners.js)
  // v7.051 — fips_device (BOOLEAN): "the device by the rules of FIPS" - during the race the app of a participant shows no results of the others and no advice (NULL = no, see src/lib/fipsDevice.js)
  competitions: ["race_times", "race_pause", "race_notice", "race_msgs", "visible_all", "live_all", "scoring_system", "team_config", "league_id", "league_round", "approval_mode", "member_list", "sponsor_banners", "fips_device"],
  // v6.081 — the request of a league to a water body and the answer of its owner (see guardLeagueRound, lib/leagueRound.ts)
  league_rounds: ["expected_participants", "date_from", "date_to", "request_note", "offer_sectors", "offer_date_from", "offer_date_to", "owner_note", "request_sectors", "comp_sectors", "comp_scoring", "comp_times"], // v6.084 - request_sectors: the boxes the organizer holds; v6.097 - the setup of the competition
};
const BOOLEAN_COLUMNS = new Set(["visible_all", "live_all", "fips_device"]);
const merchantBannerEnsured = new Map<string, Promise<void>>();
function ensureMerchantBannerColumns(table: string): Promise<void> {
  let p = merchantBannerEnsured.get(table);
  if (!p) {
    p = (async () => {
      // v6.082 — only the missing columns, without waiting for the lock of the table (lib/columns.ts)
      const ok = await addColumns(table, MERCHANT_BANNER_COLUMNS[table].map((name) => ({ name, type: BOOLEAN_COLUMNS.has(name) ? "BOOLEAN" : "TEXT" })), "entities");
      dbColumnsCache.delete(table);
      if (!ok) merchantBannerEnsured.delete(table); // tried again with a later request
    })().catch((e) => {
      merchantBannerEnsured.delete(table);
      console.warn(`[entities] could not add the ${table} banner columns:`, e);
    });
    merchantBannerEnsured.set(table, p);
  }
  return p;
}

const LEAGUE_TABLES = ["leagues", "league_rounds", "league_audit", "league_members", "league_payments"];

// v6.072 — the creation of the tables is run only when something is missing (see lib/rls.ts)
async function createLeagueTables(): Promise<void> {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS leagues (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT,
      rounds_count INTEGER,
      config TEXT,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_leagues_created_by ON leagues(created_by_id)`);
  // v6.049 — the rounds of a league: an invitation to a water body (status "invited") that its owner confirms with one of
  // his competitions ("accepted"), or a round the owner of both the league and the water body adds at once
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS league_rounds (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      league_id TEXT,
      round_no INTEGER,
      water_body_id TEXT,
      water_body_name TEXT,
      competition_id TEXT,
      status TEXT,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_league_rounds_league ON league_rounds(league_id)`);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_league_rounds_wb ON league_rounds(water_body_id)`);
  // v6.050 — the history of the league: a change of the rules, a correction of a result in a finished round, a change of a round
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS league_audit (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      league_id TEXT,
      competition_id TEXT,
      kind TEXT,
      actor_id TEXT,
      actor_name TEXT,
      detail TEXT,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_league_audit_league ON league_audit(league_id)`);
  // v6.051 — the participants / teams registered for the season of a league
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS league_members (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      league_id TEXT,
      kind TEXT,
      name TEXT,
      status TEXT,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_league_members_league ON league_members(league_id)`);
  // v6.055 — the payments received by the organizer of a league (a record only, no money is handled; readable by the organizer who wrote it)
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS league_payments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      league_id TEXT,
      kind TEXT,
      member_name TEXT,
      amount NUMERIC,
      note TEXT,
      created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_league_payments_league ON league_payments(league_id)`);
  // v6.071 — Row Level Security like every other table (the app is the owner of the tables and is exempt; it closes the automatic API of Supabase)
  await enableRls(LEAGUE_TABLES, "entities");
}

// v6.048 — the table of the leagues (CatchCount League) is created on first use too, so no migration is needed.
// Only the fixed statement below is run (nothing comes from a request). A failure is logged and retried on the next request.
let leagueTableEnsured: Promise<void> | null = null;
function ensureLeagueTable(): Promise<void> {
  if (!leagueTableEnsured) {
    leagueTableEnsured = (async () => {
      if (!(await tablesSecured(LEAGUE_TABLES).catch(() => false))) await createLeagueTables();
      dbColumnsCache.delete("league_payments");
      dbColumnsCache.delete("leagues");
      dbColumnsCache.delete("league_rounds");
      dbColumnsCache.delete("league_audit");
      dbColumnsCache.delete("league_members");
    })().catch((e) => {
      leagueTableEnsured = null;
      console.warn("[entities] could not create the leagues table:", e);
    });
  }
  return leagueTableEnsured;
}

// v6.038 — a place of the main list became free (a participant cancelled / was deleted, the number of places grew): the
// first reserve takes it (see lib/competitionRebalance.ts). A failure here never fails the request that caused it.
async function rebalanceSafe(competitionId: unknown, actorId: string | null, statuses?: string[]): Promise<void> {
  if (typeof competitionId !== "string" || !competitionId) return;
  try {
    await rebalanceCompetition(competitionId, actorId, statuses);
  } catch (e) {
    console.error("rebalanceCompetition error:", e);
  }
}

async function stripMissingColumns(
  table: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (table === "catches" && (CATCH_WEATHER_COLUMNS.some((col) => col in payload) || "scale_fish" in payload)) await ensureCatchWeatherColumns();
  if (MERCHANT_BANNER_COLUMNS[table]?.some((col) => col in payload)) await ensureMerchantBannerColumns(table);
  try {
    let entry = dbColumnsCache.get(table);
    if (!entry || Date.now() - entry.at > 60_000) {
      const rows = await sql<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${table}
      `;
      entry = { cols: new Set(rows.map((r) => r.column_name)), at: Date.now() };
      dbColumnsCache.set(table, entry);
    }
    if (entry.cols.size === 0) return payload;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload)) if (entry.cols.has(k)) out[k] = v;
    return out;
  } catch {
    return payload;
  }
}

async function fetchRow(table: string, id: string) {
  const rows = await sql`SELECT * FROM ${sql(table)} WHERE id = ${id}`;
  return rows[0] ?? null;
}

function parseSort(sortParam: string | null): { column: string; dir: "ASC" | "DESC" } | null {
  if (!sortParam) return null;
  const desc = sortParam.startsWith("-");
  const raw = desc ? sortParam.slice(1) : sortParam;
  // base44 convention used across the frontend is "-created_date"; our
  // column is `created_at`.
  const column = raw === "created_date" ? "created_at" : raw;
  return { column, dir: desc ? "DESC" : "ASC" };
}

// v3.144 — entities whose list/filter is limited to the caller's own rows even
// for an admin. SessionSync holds each account's live fishing session (timers,
// rods); the app takes "the active row" from the list, so an admin's list used
// to contain other users' sessions and could load one of them as its own.
// v7.041 — Bait (Инвентар → „Инвентар“: въдици, захранки, стръв…) and UserInventory (Инвентар → „Ръчно въведени“) are
// personal as well: an administrator used to get EVERY user's rows in the list (and then the app copied them into
// the admin's own Инвентар). Nobody — the administrator included — sees another angler's inventory.
const ALWAYS_OWNER_SCOPED = new Set(["SessionSync", "Bait", "UserInventory"]);

// v3.150 — a fishing session nobody has touched for 10 h (no catch recorded,
// and it started more than 10 h ago) is dead: the app closes it by itself at
// that point. An OLDER app version that is still open somewhere (its JS only
// updates on reload) keeps writing its stale local session into the account's
// SessionSync row, and every other device then loaded it again (e.g. a 272 h
// timer). Enforced here so it also protects against clients that were never
// updated: such a write is ignored, and a stale row that is already stored is
// deactivated the next time it is read.
const SESSION_DEAD_MS = 10 * 60 * 60 * 1000;

function isDeadSessionData(sessionData: unknown): boolean {
  if (typeof sessionData !== "string") return false;
  try {
    const d = JSON.parse(sessionData);
    if (!d || d.sessionStartTime == null) return false;
    const ref = Number(d.lastCatchTime) || Number(d.sessionStartTime);
    return !!ref && Date.now() - ref >= SESSION_DEAD_MS;
  } catch {
    return false;
  }
}

// Deactivates (and reports as inactive) every active SessionSync row whose
// stored session is dead.
async function deactivateDeadSessions(rows: Record<string, any>[]): Promise<Record<string, any>[]> {
  for (const r of rows) {
    if (r.is_active && isDeadSessionData(r.session_data)) {
      try {
        await sql`UPDATE session_syncs SET is_active = false WHERE id = ${r.id}`;
        r.is_active = false;
      } catch {
        // best-effort
      }
    }
  }
  return rows;
}

// v6.092 - the competition is a round of a league: the league organizer (leagues.created_by_id) draws the lots and runs the registrations of the
// round, the owner of the water body (who created the competition) does not draw. Null when the competition is not in a league (or the table is not there yet).
async function leagueOrganizerOf(competitionId: unknown): Promise<string | null> {
  if (typeof competitionId !== "string" || !competitionId) return null;
  try {
    const rows = await sql<{ org: string | null }[]>`
      SELECT l.created_by_id::text AS org
      FROM competitions c JOIN leagues l ON l.id::text = to_jsonb(c)->>'league_id'
      WHERE c.id::text = ${competitionId}
    `;
    return rows[0]?.org ?? null;
  } catch {
    return null;
  }
}
const DRAW_FIELDS = ["assigned_sector", "assigned_box", "box_manual", "round_draw"];

// v6.096 - a league that is deleted takes its rounds with it: the competitions that were made for it (with the registrations, the draw), the held boxes,
// the registry of the members, the payments and the history. Nothing of a deleted league stays in "Състезания" / "Състезание в реално време".
async function removeCompetitions(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await sql`DELETE FROM competition_registrations WHERE competition_id::text IN ${sql(ids)}`;
  await sql`DELETE FROM competitions WHERE id::text IN ${sql(ids)}`;
}
async function purgeLeague(leagueId: string): Promise<void> {
  try {
    const rounds = await sql<{ id: string }[]>`SELECT id::text AS id FROM league_rounds WHERE league_id = ${leagueId}`;
    for (const r of rounds) { try { await releaseRoundBoxes(r.id); } catch { /* the boxes are released by the reservation itself later */ } }
    await sql`DELETE FROM league_rounds WHERE league_id = ${leagueId}`;
    const comps = await sql<{ id: string }[]>`SELECT c.id::text AS id FROM competitions c WHERE to_jsonb(c)->>'league_id' = ${leagueId}`;
    await removeCompetitions(comps.map((c) => c.id));
    await sql`DELETE FROM league_members WHERE league_id = ${leagueId}`;
    await sql`DELETE FROM league_payments WHERE league_id = ${leagueId}`;
    await sql`DELETE FROM league_audit WHERE league_id = ${leagueId}`;
  } catch (e) {
    console.warn("[entities] could not clean up a deleted league:", (e as Error)?.message);
  }
}
// the rounds of a league that was deleted before this cleanup existed (they still point to a league that is not there): removed once in a while
let lastOrphanSweep = 0;
async function sweepOrphanRounds(): Promise<void> {
  if (Date.now() - lastOrphanSweep < 10 * 60 * 1000) return;
  lastOrphanSweep = Date.now();
  try {
    const comps = await sql<{ id: string }[]>`
      SELECT c.id::text AS id FROM competitions c
      WHERE COALESCE(to_jsonb(c)->>'league_id', '') <> '' AND NOT EXISTS (SELECT 1 FROM leagues l WHERE l.id::text = to_jsonb(c)->>'league_id')`;
    await removeCompetitions(comps.map((c) => c.id));
    const rounds = await sql<{ id: string }[]>`SELECT r.id::text AS id FROM league_rounds r WHERE NOT EXISTS (SELECT 1 FROM leagues l WHERE l.id::text = r.league_id)`;
    for (const r of rounds) { try { await releaseRoundBoxes(r.id); } catch { /* ok */ } }
    if (rounds.length > 0) await sql`DELETE FROM league_rounds r WHERE NOT EXISTS (SELECT 1 FROM leagues l WHERE l.id::text = r.league_id)`;
  } catch {
    /* no league table (yet) - nothing to clean */
  }
}

// v6.093 - the organizer of a league (by the id of the league)
async function leagueOrganizerById(leagueId: unknown): Promise<string | null> {
  if (typeof leagueId !== "string" || !leagueId) return null;
  try {
    const rows = await sql<{ org: string | null }[]>`SELECT created_by_id::text AS org FROM leagues WHERE id::text = ${leagueId}`;
    return rows[0]?.org ?? null;
  } catch {
    return null;
  }
}
// v6.093 - a competition that is a round of a league belongs to the organizer of the league: the owner of the water body (who created it) changes nothing
// in it - not the data, not the participants, not the draw, he cannot clone or delete it. Only what the race needs on the water stays with him: the pause
// and the messages (a storm, lightning). Returns false when the request has to be refused (a delete); trims the payload of an update.
const LEAGUE_ROUND_OWNER_FIELDS = new Set(["race_pause", "race_notice", "race_msgs"]);
async function guardLeagueCompetition(op: "update" | "delete", payload: Record<string, unknown>, existing: Record<string, any>, user: AuthUser | null | undefined): Promise<boolean> {
  const leagueId = typeof existing.league_id === "string" ? existing.league_id : "";
  if (!leagueId || isAdmin(user ?? null)) return true;
  if ((await leagueOrganizerById(leagueId)) === user?.id) return true;
  if (op === "delete") return false;
  for (const k of Object.keys(payload)) if (!LEAGUE_ROUND_OWNER_FIELDS.has(k)) delete payload[k];
  return true;
}

// the generic update rule + the organizer of the league of the round
async function mayUpdate(entityName: string, entity: any, user: AuthUser | null | undefined, existing: Record<string, any>): Promise<boolean> {
  if (await isAllowed(entity, "update", user, existing)) return true;
  if (entityName === "CompetitionRegistration" && user?.id) return (await leagueOrganizerOf(existing.competition_id)) === user.id;
  if (entityName === "Competition" && user?.id) return (await leagueOrganizerById(existing.league_id)) === user.id; // v6.093
  return false;
}
// delete: the same
async function mayDelete(entityName: string, entity: any, user: AuthUser | null | undefined, existing: Record<string, any>): Promise<boolean> {
  if (entityName === "CompetitionRegistration" && existing.created_by_id !== user?.id && !isAdmin(user ?? null)) {
    const org = await leagueOrganizerOf(existing.competition_id);
    if (org) return org === user?.id; // a round of a league: the organizer of the league (not the owner of the water body)
  }
  if (entityName === "Competition" && existing.league_id && !isAdmin(user ?? null)) {
    return (await leagueOrganizerById(existing.league_id)) === user?.id; // v6.093
  }
  if (await isAllowed(entity, "delete", user, existing)) return true;
  if (entityName === "CompetitionRegistration" && user?.id) return (await leagueOrganizerOf(existing.competition_id)) === user.id;
  return false;
}

// v7.049 — the sponsor banners of a league (League.config.sponsorBanners) and of a competition (Competition.sponsor_banners): a banner written by an
// organizer is "pending" until the administrator approves it, whatever status the request carries (server/lib/sponsorApproval.ts). `existing` = the
// stored row (null for a new record). Called by every way a record is created or updated.
function guardSponsors(entityName: string, payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): void {
  const admin = isAdmin(user ?? null);
  if (entityName === "Competition" && "sponsor_banners" in payload) payload.sponsor_banners = guardSponsorWrite(payload.sponsor_banners, existing ? existing.sponsor_banners : null, admin);
  if (entityName === "League" && "config" in payload) payload.config = guardLeagueConfigSponsors(payload.config, existing ? existing.config : null, admin);
}

// v6.045 — the team of a participant and his places in the rounds of a team competition (team_id, round_draw) are set
// only by the administrator or the organizer of the competition; for anybody else they are dropped from the request
// (the registrant may otherwise edit his own row, which would let him move himself to another team / place).
async function guardTeamFields(entityName: string, payload: Record<string, unknown>, competitionId: unknown, user: AuthUser | null | undefined): Promise<void> {
  if (entityName !== "CompetitionRegistration" || !("team_id" in payload || "round_draw" in payload) || isAdmin(user ?? null)) return;
  let owner: string | null = null;
  if (typeof competitionId === "string" && competitionId) {
    const rows = await sql<{ created_by_id: string | null }[]>`SELECT created_by_id FROM competitions WHERE id = ${competitionId}`;
    owner = rows[0]?.created_by_id ?? null;
  }
  const leagueOrg = await leagueOrganizerOf(competitionId); // v6.092
  if (leagueOrg && leagueOrg !== user?.id) {
    // a round of a league: the lots (round_draw) are the business of the league organizer; the teams stay with the owner of the competition
    delete payload.round_draw;
  }
  if ((!owner || owner !== user?.id) && !(leagueOrg && leagueOrg === user?.id)) {
    delete payload.team_id;
    delete payload.round_draw;
  }
}

// v6.050 — the history of a league. Written only by the server (the entity is read-only for everybody else). A failure
// here never fails the request that caused it.
async function logLeagueAudit(leagueId: unknown, competitionId: unknown, kind: string, user: AuthUser | null | undefined, detail: unknown): Promise<void> {
  if (typeof leagueId !== "string" || !leagueId) return;
  try {
    await ensureLeagueTable();
    await sql`
      INSERT INTO league_audit (league_id, competition_id, kind, actor_id, actor_name, detail, created_by_id)
      VALUES (${leagueId}, ${typeof competitionId === "string" ? competitionId : null}, ${kind}, ${user?.id ?? null}, ${user?.full_name || user?.email || null}, ${JSON.stringify(detail)}, ${user?.id ?? null})
    `;
  } catch (e) {
    console.warn("[entities] could not write the league history:", e);
  }
}

// The league a competition is a round of (an accepted LeagueRound), or null.
async function leagueOfCompetition(competitionId: unknown): Promise<{ league_id: string; round_no: number | null } | null> {
  if (typeof competitionId !== "string" || !competitionId) return null;
  try {
    await ensureLeagueTable();
    const rows = await sql<{ league_id: string; round_no: number | null }[]>`SELECT league_id, round_no FROM league_rounds WHERE competition_id = ${competitionId} AND status = 'accepted' LIMIT 1`;
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

// v6.050 — the regulation of a league (the points, the counting and the tie-break) is versioned and locked from the start of
// the season: when the first round has started or finished, only the administrator can change it. Each change of the rules raises
// the version (set here, never taken from the client) and goes to the history. Names, number of rounds and the registry of
// the participants / teams are not part of the regulation. Returns { error } to refuse, or { audit } to write after the update.
const LEAGUE_DEFAULT_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const LEAGUE_DEFAULT_TIEBREAK = ["wins1", "wins2", "wins3", "weight", "lastRound"];
const LEAGUE_TIEBREAK_KEYS = new Set(LEAGUE_DEFAULT_TIEBREAK);
function leagueRulesOf(raw: unknown): Record<string, unknown> {
  let o: any = raw;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = null; } }
  if (!o || typeof o !== "object") o = {};
  const points = Array.isArray(o.points) ? o.points.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0).slice(0, 100) : [];
  const best = Math.round(Number(o.best));
  const tb = Array.isArray(o.tiebreak) ? [...new Set(o.tiebreak.filter((k: unknown) => typeof k === "string" && LEAGUE_TIEBREAK_KEYS.has(k)))] : LEAGUE_DEFAULT_TIEBREAK;
  return {
    standing: ["individual", "team", "both"].includes(o.standing) ? o.standing : "individual",
    system: ["points", "classic", "french", "percent", "weight"].includes(o.system) ? o.system : "points",
    points: points.length > 0 ? points : LEAGUE_DEFAULT_POINTS,
    counting: o.counting === "best" ? "best" : "all",
    best: Number.isFinite(best) && best >= 1 ? Math.min(best, 30) : 1,
    tiebreak: tb,
    registration: o.registration === "season" ? "season" : "open",
    lateJoin: o.lateJoin !== false,
  };
}
// v6.051 — has the season started: a round has finished or its date has come
async function leagueStartedServer(leagueId: string): Promise<boolean> {
  try {
    const rows = await sql<{ status: string | null; date: string | null }[]>`
      SELECT c.status, c.date FROM league_rounds lr JOIN competitions c ON c.id::text = lr.competition_id
      WHERE lr.league_id = ${leagueId} AND lr.status = 'accepted'
    `;
    const now = Date.now();
    return rows.some((r) => r.status === "completed" || (r.date != null && Number.isFinite(new Date(r.date).getTime()) && new Date(r.date).getTime() <= now));
  } catch {
    return false;
  }
}

// v6.051 — registration of a participant / team for the season of a league (LeagueMember).
// - create: the owner of the league (and the administrator) registers anybody at any time; everybody else only himself
//   (one participant per account, up to 3 teams), only when the league has registration "season", and, when the league
//   does not allow late registration, only before the season starts; the same name cannot be registered twice;
// - update: only the owner of the league / the administrator;
// - delete: the owner of the league / the administrator at any time; the one who registered - until the season starts.
// Returns an error text or null. Sets the name / status of a new record.
const memberNorm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
async function guardLeagueMember(op: "create" | "update" | "delete", payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): Promise<string | null> {
  const uid = user?.id;
  if (!uid) return "Forbidden";
  const admin = isAdmin(user ?? null);
  const leagueId = String((existing ? existing.league_id : payload.league_id) ?? "");
  let league: { id: string; config: string | null; created_by_id: string | null } | undefined;
  try {
    const rows = await sql<{ id: string; config: string | null; created_by_id: string | null }[]>`SELECT id, config, created_by_id FROM leagues WHERE id = ${leagueId}`;
    league = rows[0];
  } catch { return "League not found"; }
  if (!league) return "League not found";
  const owner = admin || league.created_by_id === uid;
  if (op !== "delete" && !admin && leagueArchived(league.config)) return "League is archived";
  if (op === "update") {
    if (!owner) return "Forbidden";
    delete payload.league_id;
    if ("kind" in payload && !["player", "team"].includes(String(payload.kind))) return "Bad kind";
    if ("status" in payload && !["active", "pending"].includes(String(payload.status))) return "Bad status"; // v6.102 - approve = active
    // v6.103 - the organizer corrects the name / the kind of a participant: the name is cleaned the same way and it cannot become the name of another one
    if ("name" in payload) {
      const nm = String(payload.name ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
      if (!nm) return "Name is required";
      payload.name = nm;
    }
    if (existing && ("name" in payload || "kind" in payload)) {
      const kind = String(payload.kind ?? existing.kind ?? "");
      const nm = String(payload.name ?? existing.name ?? "");
      const others = await sql<{ id: string; name: string | null; kind: string | null }[]>`SELECT id::text AS id, name, kind FROM league_members WHERE league_id = ${leagueId}`;
      if (others.some((m) => m.id !== String(existing.id) && m.kind === kind && memberNorm(m.name) === memberNorm(nm))) return "Already registered";
    }
    return null;
  }
  if (op === "delete") {
    if (owner) return null;
    if (existing && existing.created_by_id === uid && String(existing.status ?? "") === "pending") return null; // v6.102 - a waiting registration is withdrawn any time
    if (existing && existing.created_by_id === uid && !(await leagueStartedServer(leagueId))) return null;
    return "Registration can be withdrawn only before the season starts";
  }
  const kind = String(payload.kind ?? "");
  if (!["player", "team"].includes(kind)) return "Bad kind";
  const name = String(payload.name ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name) return "Name is required";
  payload.name = name;
  payload.status = "active";
  const same = await sql<{ name: string | null; kind: string | null; created_by_id: string | null; status: string | null }[]>`SELECT name, kind, created_by_id, status FROM league_members WHERE league_id = ${leagueId}`;
  if (same.some((m) => m.kind === kind && memberNorm(m.name) === memberNorm(name))) return "Already registered";
  if (owner) return null;
  const rules = leagueRulesOf(league.config);
  if (rules.registration !== "season") return "Registration for the season is not open";
  if (leagueApprovalOf(league.config).closed) return "Registration is closed by the organizer"; // v6.103
  if (kind === "player" && same.some((m) => m.kind === "player" && m.created_by_id === uid)) return "Already registered";
  if (kind === "team" && same.filter((m) => m.kind === "team" && m.created_by_id === uid).length >= 3) return "Too many teams";
  if (rules.lateJoin === false && (await leagueStartedServer(leagueId))) return "Registration is closed - the season has started";
  // v6.102 - a league with approval: the registration of an ordinary user waits for the organizer (a name on the member list is approved at once)
  const ap = leagueApprovalOf(league.config);
  if (ap.manual) {
    if (same.filter((m) => String(m.status ?? "") === "pending").length >= MAX_PENDING_MEMBERS) return "Too many registrations are waiting for approval";
    payload.status = isListedName(ap.list, name) ? "active" : "pending";
  }
  return null;
}

// v6.055 — a payment record of a league: only the organizer of the league (or the administrator) writes them
async function guardLeaguePayment(op: "create" | "update" | "delete", payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): Promise<string | null> {
  const uid = user?.id;
  if (!uid) return "Forbidden";
  const leagueId = String((existing ? existing.league_id : payload.league_id) ?? "");
  let owner: string | null | undefined;
  try {
    const rows = await sql<{ created_by_id: string | null }[]>`SELECT created_by_id FROM leagues WHERE id = ${leagueId}`;
    if (rows.length === 0) return "League not found";
    owner = rows[0].created_by_id;
  } catch { return "League not found"; }
  if (!(isAdmin(user ?? null) || owner === uid)) return "Forbidden";
  if (op === "delete") return null;
  delete payload.league_id;
  if (op === "create") payload.league_id = leagueId;
  if (op === "create" || "member_name" in payload) {
    const name = String(payload.member_name ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (!name) return "Name is required";
    payload.member_name = name;
  }
  if (op === "create" || "amount" in payload) {
    const n = Number(payload.amount);
    if (!Number.isFinite(n) || n < 0 || n > 1000000) return "Bad amount";
    payload.amount = Math.round(n * 100) / 100;
  }
  if ("kind" in payload || op === "create") payload.kind = payload.kind === "team" ? "team" : "player";
  if ("note" in payload) payload.note = String(payload.note ?? "").slice(0, 120);
  return null;
}

async function guardLeagueRules(payload: Record<string, unknown>, existing: Record<string, any>, user: AuthUser | null | undefined): Promise<{ error?: string; audit?: Record<string, unknown> }> {
  if (!("config" in payload)) return {};
  let oldCfg: any = {};
  try { oldCfg = existing.config ? JSON.parse(existing.config) : {}; } catch { oldCfg = {}; }
  let newCfg: any = {};
  try { newCfg = typeof payload.config === "string" && payload.config ? JSON.parse(payload.config) : {}; } catch { newCfg = {}; }
  if (!newCfg || typeof newCfg !== "object") newCfg = {};
  const oldVersion = Number(oldCfg.version) >= 1 ? Math.round(Number(oldCfg.version)) : 1;
  const before = leagueRulesOf(oldCfg);
  const after = leagueRulesOf(newCfg);
  if (JSON.stringify(before) === JSON.stringify(after)) {
    newCfg.version = oldVersion; // the version is never set by a client
    payload.config = JSON.stringify(newCfg);
    return {};
  }
  if (!isAdmin(user ?? null)) {
    let locked = false;
    try {
      const rows = await sql<{ status: string | null; date: string | null }[]>`
        SELECT c.status, c.date FROM league_rounds lr JOIN competitions c ON c.id::text = lr.competition_id
        WHERE lr.league_id = ${String(existing.id)} AND lr.status = 'accepted'
      `;
      const now = Date.now();
      locked = rows.some((r) => r.status === "completed" || (r.date != null && Number.isFinite(new Date(r.date).getTime()) && new Date(r.date).getTime() <= now));
    } catch { locked = false; }
    if (locked) return { error: "The regulation of the league is locked - the season has started" };
  }
  newCfg.version = oldVersion + 1;
  payload.config = JSON.stringify(newCfg);
  return { audit: { version: newCfg.version, from: before, to: after } };
}

// v6.049 — the rules of a round of a league (see ensureLeagueTable). Returns an error text, or null when the change is fine.
// - only the owner of the league creates / invites a round; the invitation goes to a water body;
// - only the owner of the water body confirms it ("accepted") and only with a competition of that water body that he owns;
// - the owner of the league cannot confirm for somebody else, and cannot move a round to another league / water body;
// - the owner of the water body (not of the league) changes only the status and the competition of the invitation.
// v6.056 — an archived league (config.archived) is closed: no new rounds / registrations until the organizer takes it out of the archive
const leagueArchived = (config: unknown): boolean => {
  try { const o = typeof config === "string" ? JSON.parse(config) : config; return !!o && typeof o === "object" && (o as any).archived === true; } catch { return false; }
};
async function guardLeagueRound(payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): Promise<string | null> {
  if (isAdmin(user ?? null)) {
    // v6.085 - the request with boxes of an administrator is checked and completed like anybody's (the boxes, the number of them, free on the days);
    // before, the administrator skipped it and the owner of the water got no message and saw the wrong form
    if (!existing && payload.request_sectors != null && payload.request_sectors !== "") {
      const badBoxes = await checkRequestBoxes(payload);
      if (badBoxes) return badBoxes;
      const badSetup = checkCompSetup(payload, payload.request_sectors); // v6.097
      if (badSetup) return badSetup;
      const taken = await roundConflict({ ...payload, status: "invited", id: "" });
      if (taken) return taken;
      payload.status = "invited";
    }
    return null;
  }
  const uid = user?.id;
  if (!uid) return "Forbidden";
  const final: Record<string, any> = { ...(existing || {}), ...payload };
  if (final.status == null || final.status === "") final.status = "invited";
  if (!["invited", "offered", "accepted", "declined"].includes(final.status)) return "Bad status";
  let leagueOwner: string | null = null;
  let leagueRounds = 0;
  try {
    const rows = await sql<{ created_by_id: string | null; config: string | null; rounds_count: number | null }[]>`SELECT created_by_id, config, rounds_count FROM leagues WHERE id = ${String(final.league_id)}`;
    leagueOwner = rows[0]?.created_by_id ?? null;
    if (rows[0] && leagueArchived(rows[0].config)) return "League is archived";
    leagueRounds = Number(rows[0]?.rounds_count) || 0;
  } catch { return "League not found"; }
  if (!leagueOwner) return "League not found";
  let wbOwner: string | null = null;
  try {
    const rows = await sql<{ created_by_id: string | null }[]>`SELECT created_by_id FROM water_bodies WHERE id = ${String(final.water_body_id)}`;
    wbOwner = rows[0]?.created_by_id ?? null;
  } catch { return "Water body not found"; }
  if (!wbOwner) return "Water body not found";
  const isLeagueOwner = leagueOwner === uid;
  const isWbOwner = wbOwner === uid;
  // v6.081 — who writes what: the organizer of the league writes the request (competitors, dates, note) and accepts an offer; the owner of the
  // water writes the answer (the sectors and boxes he offers, another date, a note) or refuses
  const REQUEST_FIELDS = ["round_no", "expected_participants", "date_from", "date_to", "request_note", "status", "competition_id", "comp_sectors", "comp_scoring", "comp_times"];
  const ANSWER_FIELDS = ["status", "competition_id", "offer_sectors", "offer_date_from", "offer_date_to", "owner_note"];
  if (!existing) {
    if (!isLeagueOwner) return "Forbidden";
    // v6.082 — the number of rounds is kept by the server too (the screen only hides the buttons): the rounds that are not declined
    // cannot be more than the league has planned
    if (leagueRounds > 0) {
      try {
        const cnt = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM league_rounds WHERE league_id = ${String(final.league_id)} AND status <> 'declined'`;
        if ((cnt[0]?.n ?? 0) >= leagueRounds) return "The league has all its rounds";
      } catch { /* the table is created with the first round */ }
    }
    const bad = checkRequestFields(payload);
    if (bad) return bad;
    // v6.084 — a request with boxes: the organizer chose them from the scheme of the water and they are held at once (see lib/leagueRoundBoxes.ts)
    if (isWbOwner) delete payload.request_sectors; // his own water: nothing to hold from himself
    else if (payload.request_sectors != null && payload.request_sectors !== "") {
      const badBoxes = await checkRequestBoxes(payload);
      if (badBoxes) return badBoxes;
      const badSetup = checkCompSetup(payload, payload.request_sectors); // v6.097
      if (badSetup) return badSetup;
      const taken = await roundConflict({ ...payload, status: "invited", id: "" });
      if (taken) return taken;
    } else delete payload.request_sectors;
    if (!payload.request_sectors) { delete payload.comp_sectors; delete payload.comp_scoring; delete payload.comp_times; }
    // v6.082 — a request to somebody else's water sends a message and an e-mail to its owner: at most 10 per hour for one organizer and
    // 20 per day (the rounds of one league are few, this only stops somebody who writes to many owners)
    if (!isWbOwner) {
      if ((await isLimited("round_request", uid, 10, 60)) || (await isLimited("round_request_day", uid, 20, 1440))) return "Too many requests - try again later";
      await recordEvent("round_request", uid);
      await recordEvent("round_request_day", uid);
    }
    if ("request_note" in payload) payload.request_note = cleanNote(payload.request_note);
    if (payload.expected_participants != null && payload.expected_participants !== "") payload.expected_participants = String(validParticipants(payload.expected_participants));
    if (!isWbOwner) {
      // a request to somebody else's water: only a request - no answer fields, always "invited" (never offered / accepted from the start)
      for (const k of ANSWER_FIELDS) if (k !== "status" && k !== "competition_id") delete payload[k];
      payload.status = "invited";
      delete payload.competition_id;
    } else if (payload.status === "offered") {
      return "Bad status";
    }
  } else {
    if (!isLeagueOwner && !isWbOwner) return "Forbidden";
    if (payload.league_id !== undefined && payload.league_id !== existing.league_id) return "Cannot move a round";
    if (payload.water_body_id !== undefined && payload.water_body_id !== existing.water_body_id) return "Cannot move a round";
    const allowed = new Set<string>([...(isLeagueOwner ? REQUEST_FIELDS : []), ...(isWbOwner ? ANSWER_FIELDS : [])]);
    for (const k of Object.keys(payload)) if (!allowed.has(k)) delete payload[k];
    // the request can be changed only while the owner has not answered it
    if (isLeagueOwner && existing.status !== "invited") {
      for (const k of ["expected_participants", "date_from", "date_to", "request_note"]) delete payload[k];
    }
    // v6.097 — the setup of the competition (scoring, grouping of the held boxes) can be changed by the organizer until the round is confirmed
    if ("comp_sectors" in payload || "comp_scoring" in payload || "comp_times" in payload) {
      if (existing.status === "accepted" || existing.status === "declined" || !existing.request_sectors) { delete payload.comp_sectors; delete payload.comp_scoring; delete payload.comp_times; }
      else {
        const badSetup = checkCompSetup(payload, existing.request_sectors);
        if (badSetup) return badSetup;
      }
    }
    if (payload.expected_participants != null && payload.expected_participants !== "") payload.expected_participants = String(validParticipants(payload.expected_participants));
    if ("request_note" in payload) payload.request_note = cleanNote(payload.request_note);
    const to = payload.status;
    const from = existing.status || "invited";
    if (to !== undefined && to !== from) {
      const byLeague = isLeagueOwner && ((from === "offered" && to === "accepted") || (isWbOwner && to !== "offered"));
      const byWater = isWbOwner && ((from === "invited" && ((to === "offered" && !isLeagueOwner) || to === "declined" || to === "accepted")) || (from === "offered" && to === "declined"));
      if (!byLeague && !byWater) return "Bad status change";
      if (to === "offered") {
        // v6.084 — the owner confirms the places the organizer holds: the offer IS the request (he cannot change the boxes), only the date can differ
        if (existing.request_sectors) payload.offer_sectors = existing.request_sectors;
        const bad = checkOfferFields({ ...existing, ...payload }, existing);
        if (bad) return bad;
      }
    }
    if ("owner_note" in payload) payload.owner_note = cleanNote(payload.owner_note);
    if ("offer_sectors" in payload || "offer_date_from" in payload || "offer_date_to" in payload) {
      if (existing.status === "accepted" && !isAdmin(user ?? null)) return "The round is already confirmed";
      if (payload.offer_date_from != null || payload.offer_date_to != null) {
        const bad = checkOfferFields({ ...existing, ...payload }, existing);
        if (bad && final.status === "offered") return bad;
      }
    }
    const badReq = checkRequestFields({ ...existing, ...payload });
    if (badReq) return badReq;
    // v6.084 — a round that holds boxes: the period it holds them for must be 1..7 real days and free (a new date moves the boxes)
    if (existing.request_sectors) {
      if ("offer_sectors" in payload || to === "offered") payload.offer_sectors = existing.request_sectors; // the boxes are the ones of the request
      const after = { ...existing, ...payload };
      if (after.status !== "declined") {
        if (heldCells(after).length === 0) return "The period is from 1 to 7 days";
        const was = heldPeriod(existing);
        const now = heldPeriod(after);
        if (!was || !now || was.from !== now.from || was.to !== now.to || existing.status === "declined") {
          const taken = await roundConflict(after);
          if (taken) return taken;
        }
      }
    }
  }
  const changedCompetition = !existing || existing.competition_id !== final.competition_id;
  if (final.status === "accepted" && (!existing || existing.status !== "accepted" || changedCompetition)) {
    if (!final.competition_id) return "A competition is needed";
    let comp: { water_body_id: string | null; created_by_id: string | null } | undefined;
    try {
      const rows = await sql<{ water_body_id: string | null; created_by_id: string | null }[]>`SELECT water_body_id, created_by_id FROM competitions WHERE id = ${String(final.competition_id)}`;
      comp = rows[0];
    } catch { return "Competition not found"; }
    if (!comp || comp.water_body_id !== final.water_body_id || comp.created_by_id !== uid) return "Only the owner of the competition can add it to a league";
  }
  return null;
}

// v6.043 — a participant cannot unregister (cancel / delete his registration) once the competition has finished; the
// organizer of the competition and the administrator still can. Returns true when the change must be refused.
async function lockedAfterFinish(entityName: string, user: AuthUser | null | undefined, existing: Record<string, any>): Promise<boolean> {
  if (entityName !== "CompetitionRegistration" || isAdmin(user ?? null)) return false;
  const rows = await sql<{ status: string | null; date: string | Date | null; created_by_id: string | null }[]>`
    SELECT status, date, created_by_id FROM competitions WHERE id = ${existing.competition_id}
  `;
  const comp = rows[0];
  if (!comp || comp.created_by_id === user?.id) return false;
  return competitionOverServer(comp);
}


// ===================================================================================================================
// v6.071 — security: who may write which field, and who may read the personal data of others
// ===================================================================================================================

const lowerOf = (v: unknown) => String(v ?? "").trim().toLowerCase();

// The organizer of a competition: the one who created it or who owns its water body (the administrator is checked by the callers).
async function competitionInfo(competitionId: unknown): Promise<{ id: string; created_by_id: string | null; wb_owner: string | null; max_participants: number | null; max_reserves: number | null } | null> {
  if (typeof competitionId !== "string" || !competitionId) return null;
  try {
    const rows = await sql<{ id: string; created_by_id: string | null; wb_owner: string | null; max_participants: number | null; max_reserves: number | null }[]>`
      SELECT c.id::text AS id, c.created_by_id::text AS created_by_id, w.created_by_id::text AS wb_owner, c.max_participants, c.max_reserves
      FROM competitions c LEFT JOIN water_bodies w ON w.id::text = c.water_body_id::text
      WHERE c.id::text = ${competitionId}
    `;
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

// v6.118 - live_catch (JSON text): the time of the deletion by the organizer ("clr", 0 = none) and the number of fish
function liveClearedAt(text: unknown): number {
  try {
    const raw = typeof text === "string" ? JSON.parse(text) : text;
    const n = raw && typeof raw === "object" ? Number((raw as Record<string, unknown>).clr) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}
function liveFishOf(text: unknown): number {
  try {
    const raw = typeof text === "string" ? JSON.parse(text) : text;
    const n = raw && typeof raw === "object" ? Number((raw as Record<string, unknown>).fish) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

// the fields only the organizer / the administrator may write on a registration (results, place, payment, team, queue)
const REGISTRATION_ORGANIZER_FIELDS = [
  "payment_status", "slot_type", "assigned_sector", "assigned_box", "box_manual", "catch_results", "catch_results_scale",
  "catch_big", "catch_scale_fish", "team_id", "round_draw", "list_order_at", "approval", "round_status", // v7.050
];
// the only fields a participant writes on his own registration
const REGISTRATION_PARTICIPANT_FIELDS = new Set(["participant_name", "participant_phone", "status", "live_catch", "ack_state", "msg_out"]);

// v6.083 — a guard answers "phone_invalid:<reason>" for a phone number that does not look real; the handler turns it into 400 + code "invalid_phone"
const PHONE_BAD = "phone_invalid:";
const guardAnswer = (bad: string, status: number): Response =>
  bad.startsWith(PHONE_BAD)
    ? json({ error: "Invalid phone number", code: "invalid_phone", reason: bad.slice(PHONE_BAD.length) }, 400)
    : json({ error: bad }, status);

// Registration of a participant (CompetitionRegistration). Returns an error text to refuse the request, or null; fields the caller may not write are
// removed from the payload (the tolerant style of the rest of this file).
//  - create: whoever registers (the organizer too) always starts as "active" / payment "pending" with no result, place or team; main or reserve is
//    decided by the free places, never by the client;
//  - update by the participant: only his own data, the live catch, the messages and the cancellation;
//  - update by the organizer / the administrator: everything (the existing carve-outs for results and teams stay).
async function guardRegistration(op: "create" | "update", payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): Promise<string | null> {
  const adminHere = isAdmin(user ?? null);
  if (adminHere && op === "update") return null;
  const uid = user?.id;
  if (!uid) return "Forbidden";
  const competitionId = existing ? existing.competition_id : payload.competition_id;
  const comp = await competitionInfo(competitionId);
  if (!comp) return "Competition not found";
  // v6.093 - a round of a league: the organizer is the organizer of the league; the owner of the water body is an ordinary user there (he sees no list, draws nothing, edits nothing)
  const leagueOrg = await leagueOrganizerOf(competitionId);
  const organizerHere = adminHere || (leagueOrg ? leagueOrg === uid : (comp.created_by_id === uid || comp.wb_owner === uid));
  if (op === "update") {
    if (organizerHere) return null; // the organizer (of the league, for a round of a league)
    if (leagueOrg && existing && existing.created_by_id !== uid) return "Forbidden"; // the owner of the water body does not touch the registrations of a league round
    for (const k of Object.keys(payload)) if (!REGISTRATION_PARTICIPANT_FIELDS.has(k)) delete payload[k];
    if ("status" in payload && payload.status !== "cancelled") delete payload.status;
    delete payload.competition_id;
    // v6.118 - the catch deleted by the organizer stays deleted: a write that does not carry the mark of the deletion (an old copy of the app) is ignored
    if (existing && "live_catch" in payload) {
      const was = liveClearedAt(existing.live_catch);
      if (was > 0 && liveClearedAt(payload.live_catch) < was) delete payload.live_catch;
    }
    // v6.118 - no catch for a competition that is more than a day and a half away (the app does not allow it; this is for an old copy of it)
    if (existing && typeof payload.live_catch === "string" && liveFishOf(payload.live_catch) > liveFishOf(existing.live_catch)) {
      try {
        const rows = await sql<{ d: string | null }[]>`SELECT to_jsonb(c)->>'date' AS d FROM competitions c WHERE c.id::text = ${String(comp.id)}`;
        const when = rows[0]?.d ? Date.parse(rows[0].d) : NaN;
        if (Number.isFinite(when) && when - Date.now() > 36 * 3600 * 1000) delete payload.live_catch;
      } catch { /* no date: nothing to compare */ }
    }
    return null;
  }
  // v6.103 - a round of a league whose organizer has closed the registration: ordinary users cannot register (the organizer still can)
  if (leagueOrg && !organizerHere) {
    try {
      const lc = await sql<{ config: string | null }[]>`SELECT l.config FROM competitions c JOIN leagues l ON l.id::text = to_jsonb(c)->>'league_id' WHERE c.id::text = ${String(comp.id)}`;
      if (lc[0] && leagueApprovalOf(lc[0].config).closed) return "Registration is closed by the organizer";
    } catch { /* no league table */ }
  }
  // v6.083 — the phone of a participant must look like a real one (the organizer, who may write the phone of somebody who told it to him, is not checked)
  if (!organizerHere) {
    const pc = checkPhone(payload.participant_phone);
    if (!pc.ok) return PHONE_BAD + (pc as { reason: string }).reason;
    payload.participant_phone = pc.e164;
  }
  for (const k of REGISTRATION_ORGANIZER_FIELDS) delete payload[k];
  delete payload.live_catch;
  delete payload.ack_state;
  delete payload.msg_out;
  payload.status = "active";
  payload.payment_status = "pending";
  payload.competition_id = comp.id;
  // v6.091 - a competition whose organizer approves the registrations: a registration of an ordinary user waits ("pending"), unless he is on the
  // list of the members (then he is approved at once, on the places held for the members)
  const setup = await approvalSetup(comp.id);
  // v6.112 - the registration is made by the ONE form of the participants (the organizer has no other way to add somebody): the approval is for EVERYBODY who registers through it -
  // the organizer and the administrator too (they approve their own entry in the queue). Before, their own registrations skipped it, so a test with the account of the organizer
  // looked as if a person who had left registered by himself.
  const byOrganizer = false;
  let member = false;
  // v6.110 - a round of a league whose season registration has an approval: somebody who is not an ACTIVE member of the league (he was never accepted, was declined, or was
  // removed by the organizer) and is not on its list of members waits for the approval again - even when the round itself is set to register automatically
  let leagueBlocked = false;
  if (setup.leagueId && !byOrganizer) {
    try {
      const lg = await sql<{ config: string | null }[]>`SELECT config FROM leagues WHERE id::text = ${setup.leagueId}`;
      const ap = leagueApprovalOf(lg[0]?.config);
      if (lg[0] && ap.manual && leagueRulesOf(lg[0].config).registration === "season") {
        const act = await sql<{ name: string | null }[]>`SELECT name FROM league_members WHERE league_id::text = ${setup.leagueId} AND status = 'active'`;
        leagueBlocked = !isListedName(ap.list, payload.participant_name) && !act.some((m) => memberNorm(m.name) === memberNorm(payload.participant_name));
      }
    } catch { /* no league table */ }
  }
  if ((setup.manual || leagueBlocked) && !byOrganizer) {
    // v6.111 - somebody who already left this competition (withdrew himself, or was declined) and registers again goes through the approval again, even when his name is on the list
    let leftBefore = false;
    try {
      const old = await sql<{ name: string | null }[]>`SELECT participant_name AS name FROM competition_registrations WHERE competition_id::text = ${comp.id} AND status = 'cancelled' AND created_by_id::text = ${uid}`;
      leftBefore = old.some((o) => memberNorm(o.name) === memberNorm(payload.participant_name));
    } catch { /* nothing to compare with */ }
    member = !leagueBlocked && !leftBefore && isMember(setup.members, payload.participant_name, payload.participant_phone);
    if (!member) {
      const waiting = await sql<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM competition_registrations r WHERE r.competition_id::text = ${comp.id} AND r.status = 'active' AND to_jsonb(r)->>'approval' = 'pending'`;
      if ((waiting[0]?.n ?? 0) >= MAX_PENDING) return "Too many registrations are waiting";
      await ensureMerchantBannerColumns("competition_registrations");
      payload.approval = "pending";
      payload.slot_type = "reserve"; // only shown so; it takes no place until it is approved
      return null;
    }
    await ensureMerchantBannerColumns("competition_registrations");
    payload.approval = "approved";
  }
  const counts = await approvedCounts(comp.id);
  const main = counts.main;
  const reserve = counts.reserve;
  const mainFull = main >= Number(comp.max_participants ?? 0);
  const reserveFull = reserve >= Number(comp.max_reserves ?? 0);
  let slot = payload.slot_type === "reserve" ? "reserve" : "main";
  if (slot === "main" && mainFull) slot = "reserve";
  if (slot === "reserve" && reserveFull) return "No free places";
  payload.slot_type = slot;
  return null;
}

// v6.111 - the name of a participant that the organizer removed leaves the member list of the league (config.memberList) / of the round (member_list)
async function dropListedName(leagueId: string, name: unknown, user: AuthUser | null | undefined): Promise<void> {
  if (!leagueId) return;
  const rows = await sql<{ config: string | null; created_by_id: string | null }[]>`SELECT config, created_by_id FROM leagues WHERE id::text = ${leagueId}`;
  if (!(isAdmin(user ?? null) || (!!user?.id && rows[0]?.created_by_id === user.id))) return; // a member who withdraws himself stays on the list
  let cfg: any = rows[0]?.config;
  if (typeof cfg === "string") { try { cfg = JSON.parse(cfg); } catch { return; } }
  if (!cfg || typeof cfg !== "object") return;
  let list: any = cfg.memberList;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { return; } }
  if (!Array.isArray(list)) return;
  const keep = list.filter((m: any) => memberNorm(m && typeof m === "object" ? m.name : m) !== memberNorm(name));
  if (keep.length === list.length) return;
  cfg.memberList = keep;
  await sql`UPDATE leagues SET config = ${JSON.stringify(cfg)} WHERE id::text = ${leagueId}`;
}
async function dropRoundListedName(competitionId: string, name: unknown, phone: unknown): Promise<void> {
  if (!competitionId) return;
  const rows = await sql<{ members: string | null }[]>`SELECT to_jsonb(c)->>'member_list' AS members FROM competitions c WHERE c.id::text = ${competitionId}`;
  const list = parseMembers(rows[0]?.members);
  const keep = list.filter((m) => !matchesMember(m, name, phone));
  if (keep.length === list.length) return;
  await sql`UPDATE competitions SET member_list = ${JSON.stringify(keep)} WHERE id::text = ${competitionId}`;
}

// v6.091 - the setup of the approval of a competition. to_jsonb: works also when the columns were not added yet (nothing set = no approval)
async function approvalSetup(competitionId: string): Promise<{ manual: boolean; members: ReturnType<typeof parseMembers>; leagueId: string }> {
  try {
    const rows = await sql<{ mode: string | null; members: string | null; league: string | null }[]>`SELECT to_jsonb(c)->>'approval_mode' AS mode, to_jsonb(c)->>'member_list' AS members, to_jsonb(c)->>'league_id' AS league FROM competitions c WHERE c.id::text = ${competitionId}`;
    const leagueId = String(rows[0]?.league ?? "");
    // v6.110 - a round of a league waits for the approval unless the organizer of the league has explicitly set the automatic registration ("auto"); an old round without a setting waits too
    return { manual: rows[0]?.mode === "manual" || (!!leagueId && rows[0]?.mode !== "auto"), members: parseMembers(rows[0]?.members), leagueId };
  } catch {
    return { manual: false, members: [], leagueId: "" };
  }
}
// the registrations that take a place: active and not waiting for the approval
async function approvedCounts(competitionId: string): Promise<{ main: number; reserve: number }> {
  const rows = await sql<{ slot_type: string | null; n: number }[]>`
    SELECT slot_type, COUNT(*)::int AS n FROM competition_registrations r
    WHERE r.competition_id::text = ${competitionId} AND r.status = 'active' AND COALESCE(NULLIF(to_jsonb(r)->>'approval', ''), 'approved') = 'approved'
    GROUP BY slot_type
  `;
  return { main: rows.find((c) => c.slot_type === "main")?.n ?? 0, reserve: rows.find((c) => c.slot_type === "reserve")?.n ?? 0 };
}

// v6.091 - the organizer (or the administrator) approves or declines a waiting registration. Returns an error text or null; sets slot_type / status.
// approved: the main list while it has room (the places held for the members who have not registered are kept for them), else the reserves,
// else "No free places". declined: the registration is kept as cancelled with approval "rejected".
async function applyApprovalChange(payload: Record<string, unknown>, existing: Record<string, any>): Promise<string | null> {
  if (!("approval" in payload)) return null;
  const want = payload.approval;
  const was = String(existing.approval ?? "") || "approved";
  if (want !== "approved" && want !== "rejected") { delete payload.approval; return null; }
  if (was === want) { delete payload.approval; return null; }
  if (was === "approved" && want === "rejected") return "The registration is already approved";
  if (want === "rejected") {
    payload.status = "cancelled";
    delete payload.slot_type;
    return null;
  }
  // approved (from pending / rejected)
  const info = await competitionInfo(existing.competition_id);
  if (!info) return "Competition not found";
  const setup = await approvalSetup(info.id);
  const counts = await approvedCounts(info.id);
  const approvedRows = await sql<{ name: string | null; phone: string | null }[]>`
    SELECT participant_name AS name, participant_phone AS phone FROM competition_registrations r
    WHERE r.competition_id::text = ${info.id} AND r.status = 'active' AND COALESCE(NULLIF(to_jsonb(r)->>'approval', ''), 'approved') = 'approved' AND r.id::text <> ${String(existing.id)}
  `;
  const member = isMember(setup.members, existing.participant_name, existing.participant_phone);
  const slot = decideSlot({
    max: Number(info.max_participants ?? 0), maxReserves: Number(info.max_reserves ?? 0), main: counts.main, reserve: counts.reserve,
    hold: heldForMembers(setup.members, approvedRows.map((r) => ({ name: r.name, phone: r.phone }))), member,
  });
  if (!slot) return "No free places";
  payload.slot_type = slot;
  payload.status = "active";
  return null;
}

// the notice that follows a decision (called after the change is saved)
async function noticeApproval(existing: Record<string, any>, saved: Record<string, any>, actorId: string | null): Promise<void> {
  const was = String(existing.approval ?? "") || "approved";
  const now = String(saved.approval ?? "") || "approved";
  if (was === now || was === "approved") return;
  try {
    const rows = await sql<{ title: string | null }[]>`SELECT title FROM competitions WHERE id::text = ${String(saved.competition_id)}`;
    const comp = { id: String(saved.competition_id), title: rows[0]?.title ?? "" };
    if (now === "approved") await notifyRegistration(saved.slot_type === "reserve" ? "okReserve" : "okMain", saved, comp, actorId);
    else if (now === "rejected") {
      const info = await competitionInfo(saved.competition_id);
      const c = await approvedCounts(String(saved.competition_id));
      const full = !!info && c.main >= Number(info.max_participants ?? 0) && c.reserve >= Number(info.max_reserves ?? 0);
      await notifyRegistration(full ? "full" : "no", saved, comp, actorId);
    }
  } catch { /* the notice must not fail the change */ }
}

// Reservation of a box (SectorReservation).
//  - create: the fee and the water body come from the period, a new reservation is always "active" / "pending", and a box that is
//    already reserved for that day cannot be reserved again;
//  - update by the one who reserved: only his own data (name, phone, arrival) and the cancellation;
//  - update by the owner of the water body: also the day, the box and the payment, but not into a box that is taken.
const boxKey = (v: unknown) => String(v ?? "").trim();
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? "")).slice(0, 10);
async function boxTaken(waterBodyId: unknown, date: unknown, box: unknown, exceptId: string | null): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    SELECT id::text AS id FROM sector_reservations
    WHERE water_body_id::text = ${String(waterBodyId ?? "")} AND left(date::text, 10) = ${dayOf(date)} AND sector_number::text = ${boxKey(box)}
      AND status = 'active' AND (${exceptId}::text IS NULL OR id::text <> ${exceptId})
    LIMIT 1
  `;
  return rows.length > 0;
}
async function guardSectorReservation(op: "create" | "update", payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): Promise<string | null> {
  if (isAdmin(user ?? null)) return null;
  const uid = user?.id;
  if (!uid) return "Forbidden";
  if (op === "create") {
    const avRows = await sql<{ id: string; water_body_id: string | null; water_body_name: string | null; fee_per_person: number | null; d: string | null; e: string | null }[]>`
      SELECT id::text AS id, water_body_id::text AS water_body_id, water_body_name, fee_per_person, left(date::text, 10) AS d, left(end_date::text, 10) AS e
      FROM sector_availabilities WHERE id::text = ${String(payload.availability_id ?? "")}
    `;
    const av = avRows[0];
    if (!av) return "Period not found";
    await expireUnpaidReservations(true); // v6.124 - an unpaid reservation that is out of time no longer holds its box
    payload.water_body_id = av.water_body_id;
    if (av.water_body_name) payload.water_body_name = av.water_body_name;
    payload.fee = av.fee_per_person ?? 0;
    payload.payment_status = "pending";
    payload.status = "active";
    // v6.124 - prepayment: whether this day has to be paid beforehand and until when comes only from the rule of the period
    delete payload.pay_required; delete payload.pay_due_at; delete payload.cancel_reason;
    const day = dayOf(payload.date);
    if (Number(av.fee_per_person ?? 0) > 0 && (await prepayColumnsReady())) {
      const pr = await sql<{ prepay_config: string | null }[]>`SELECT prepay_config FROM sector_availabilities WHERE id::text = ${av.id}`;
      const cfg = parsePrepay(pr[0]?.prepay_config);
      if (prepayAppliesOn(cfg, day)) {
        payload.pay_required = true;
        payload.pay_due_at = new Date(prepayDueMs(cfg, Date.now(), day)).toISOString();
      }
    }
    if (!day || (av.d && day < av.d) || day > (av.e || av.d || "9999-12-31")) return "The day is outside the period";
    // v6.125 - a reservation with a subscription card: the card must be the user's own, approved by the owner of this water, valid on this day,
    // the day must be Monday to Friday (public holidays included) and the card is used once a day; then the box costs nothing
    if (payload.card_id) {
      const cid = String(payload.card_id);
      const cr = await sql<{ water_body_id: string | null; created_by_id: string | null; status: string | null; valid_from: string | null; valid_to: string | null }[]>`
        SELECT water_body_id::text AS water_body_id, created_by_id::text AS created_by_id, status, left(valid_from::text, 10) AS valid_from, left(valid_to::text, 10) AS valid_to
        FROM reservation_cards WHERE id::text = ${cid}`;
      const c = cr[0];
      if (!c || c.created_by_id !== uid) return "Card not found";
      if (c.water_body_id !== av.water_body_id) return "The card is for another water";
      if (c.status !== "active") return "The card is not active";
      if (!cardCoversDay(c, day)) return "The card is not valid on this day";
      if (!isCardDay(day)) return "The card is for Monday to Friday";
      // v6.126 - the card works only on the days the water has an open schedule of reservations: a period that the owner closed (bad weather, frozen water) does not
      const st = await sql<{ status: string | null }[]>`SELECT status FROM sector_availabilities WHERE id::text = ${av.id}`;
      if ((st[0]?.status ?? "open") !== "open") return "The water does not work in this period";
      const used = await sql<{ id: string }[]>`SELECT id::text AS id FROM sector_reservations WHERE card_id = ${cid} AND left(date::text, 10) = ${day} AND status = 'active' LIMIT 1`;
      if (used.length > 0) return "The card is already used on this day";
      payload.card_id = cid;
      payload.fee = 0;
      payload.payment_status = "paid";
      delete payload.pay_required; delete payload.pay_due_at;
    } else {
      delete payload.card_id;
    }
    // v6.083 — the phone is optional here, but when it is given it must look like a real one
    if (typeof payload.reserved_by_phone === "string" && payload.reserved_by_phone.trim()) {
      const pc = checkPhone(payload.reserved_by_phone);
      if (!pc.ok) return PHONE_BAD + (pc as { reason: string }).reason;
      payload.reserved_by_phone = pc.e164;
    }
    if (!boxKey(payload.sector_number)) return "Box is required";
    payload.sector_number = boxKey(payload.sector_number); // v6.082 - the same spelling the unique index of the database compares
    if (await boxTaken(av.water_body_id, day, payload.sector_number, null)) return "Box already reserved";
    return null;
  }
  // v6.084 - a box held by a round of a league is changed only through the round (the owner answers it, the organizer removes it), not as a reservation
  if (existing?.league_round_id) return "This box is held by a league round - answer or remove the round in Leagues";
  const wbRows = await sql<{ created_by_id: string | null }[]>`SELECT created_by_id::text AS created_by_id FROM water_bodies WHERE id::text = ${String(existing?.water_body_id ?? "")}`;
  const owner = wbRows[0]?.created_by_id === uid;
  delete payload.water_body_id;
  delete payload.availability_id;
  delete payload.card_id; // v6.125
  if (!owner) {
    for (const k of Object.keys(payload)) if (!["status", "reserved_by_name", "reserved_by_phone", "arrival_time"].includes(k)) delete payload[k];
    if ("status" in payload && payload.status !== "cancelled") delete payload.status;
    return null;
  }
  const nextDate = "date" in payload ? payload.date : existing?.date;
  const nextBox = "sector_number" in payload ? payload.sector_number : existing?.sector_number;
  if (("date" in payload || "sector_number" in payload) && (existing?.status ?? "active") === "active" && (payload.status ?? "active") === "active") {
    if (await boxTaken(existing?.water_body_id, nextDate, nextBox, String(existing?.id))) return "Box already reserved";
  }
  return null;
}

// An advertiser edits only the content of his own banner - never the billing period, the status, the place or the owner.
const AD_OWNER_FIELDS = new Set(["title", "description", "cta", "link", "logo_url", "logo_size", "bg_class", "text_class", "country_content", "language_content"]);

// Requests of a user to the administrators: always start "pending"; the one who made it may only cancel it.
function guardRequest(entityName: string, op: "create" | "update", payload: Record<string, unknown>, user: AuthUser | null | undefined): void {
  if (isAdmin(user ?? null)) return;
  if (op === "create") {
    payload.status = "pending";
    if (entityName === "AdSlotRequest") delete payload.checkout_url;
    return;
  }
  for (const k of Object.keys(payload)) if (k !== "status") delete payload[k];
  if ("status" in payload && payload.status !== "cancelled") delete payload.status;
}

// The personal data of other people is not public: a phone or an e-mail is returned only to the administrator, to the one who wrote the
// row (or whose e-mail it is) and to the organizer / owner it is meant for. Everybody else (and every visitor who is not signed in) gets null.
const MASKED_COLUMNS: Record<string, string[]> = {
  CompetitionRegistration: ["participant_phone", "registered_by_email", "assigned_user_email"],
  // v6.082 — the name of the one who reserved and the payment state of a reservation are not public either (only the one who reserved,
  // the owner of the water body and the administrator see them; the other users only see that the box is taken)
  SectorReservation: ["reserved_by_phone", "reserved_by_name", "payment_status"],
  CustomAd: ["advertiser_email"],
  // v6.082 — phone, e-mail and IBAN of a water body: only for signed-in users (a visitor who is not signed in, a bot, the public pages get null)
  WaterBody: ["contact_phone", "contact_email", "iban"],
};
async function maskRows<T extends Record<string, any>>(entityName: string, rows: T[], user: AuthUser | null | undefined): Promise<T[]> {
  if (entityName === "ReservationCard") return maskCards(rows, user); // v6.125 - a card is seen only by the holder, the owner of the water and the administrator
  // v6.102 - a registration in a league that waits for the approval is seen only by the one who made it, the organizer of the league and the administrator:
  // no list of participants of other users is public before the organizer has confirmed them
  if (entityName === "LeagueMember") {
    if (rows.length === 0 || isAdmin(user ?? null) || !rows.some((r) => String(r.status ?? "") === "pending")) return rows;
    const me = user?.id ?? null;
    let mine = new Set<string>();
    if (me) {
      const ids = [...new Set(rows.filter((r) => String(r.status ?? "") === "pending").map((r) => String(r.league_id ?? "")).filter(Boolean))];
      if (ids.length > 0) {
        try {
          const found = await sql<{ id: string }[]>`SELECT id::text AS id FROM leagues WHERE id::text IN ${sql(ids)} AND created_by_id::text = ${me}`;
          mine = new Set(found.map((f) => f.id));
        } catch (e) {
          console.warn("[entities] could not look up the league organizers for masking:", (e as Error)?.message);
        }
      }
    }
    return rows.filter((r) => String(r.status ?? "") !== "pending" || (!!me && String(r.created_by_id ?? "") === me) || mine.has(String(r.league_id ?? "")));
  }
  const cols = MASKED_COLUMNS[entityName];
  if (!cols || rows.length === 0 || isAdmin(user ?? null)) return rows;
  const uid = user?.id ?? null;
  const email = lowerOf(user?.email);
  let organizerKeys = new Set<string>();
  const hideNames = new Set<string>(); // v6.093 - the rounds of a league that the owner of the water body looks at
  if (uid && (entityName === "CompetitionRegistration" || entityName === "SectorReservation")) {
    const fk = entityName === "CompetitionRegistration" ? "competition_id" : "water_body_id";
    const ids = [...new Set(rows.map((r) => String(r[fk] ?? "")).filter(Boolean))];
    if (ids.length > 0) {
      try {
        const found = entityName === "CompetitionRegistration"
          ? await sql<{ id: string }[]>`
              SELECT c.id::text AS id FROM competitions c LEFT JOIN water_bodies w ON w.id::text = c.water_body_id::text
              WHERE c.id::text IN ${sql(ids)} AND (c.created_by_id::text = ${uid} OR w.created_by_id::text = ${uid})`
          : await sql<{ id: string }[]>`SELECT id::text AS id FROM water_bodies WHERE id::text IN ${sql(ids)} AND created_by_id::text = ${uid}`;
        organizerKeys = new Set(found.map((f) => f.id));
      } catch (e) {
        console.warn("[entities] could not look up the organizers for masking:", (e as Error)?.message);
      }
    }
  }
  // v6.092/6.093/6.096 - a round of a league: its organizer is the organizer of the league. The owner of the water body is not (he never sees names, phones or
  // e-mails, only the places). For everybody else (also a visitor) the names of the participants stay hidden until the organizer has drawn the lots (arranged
  // and announced the list); the one who registered always sees his own.
  if (entityName === "CompetitionRegistration") {
    const cids = [...new Set(rows.map((r) => String(r.competition_id ?? "")).filter(Boolean))];
    if (cids.length > 0) {
      try {
        const lg = await sql<{ id: string; org: string | null; drawn: boolean }[]>`
          SELECT c.id::text AS id, l.created_by_id::text AS org,
                 EXISTS (SELECT 1 FROM competition_registrations r WHERE r.competition_id::text = c.id::text AND r.status = 'active' AND COALESCE(r.assigned_box, '') <> '') AS drawn
          FROM competitions c JOIN leagues l ON l.id::text = to_jsonb(c)->>'league_id'
          WHERE c.id::text IN ${sql(cids)}`;
        for (const f of lg) {
          if (uid && f.org === uid) { organizerKeys.add(f.id); continue; }
          const wasOrganizer = organizerKeys.has(f.id);
          organizerKeys.delete(f.id);
          if (wasOrganizer || !f.drawn) hideNames.add(f.id);
        }
      } catch { /* no league table yet */ }
    }
  }
  // v6.091 - a registration that waits for the approval of the organizer (or was declined) is seen only by the one who made it, the organizer and the
  // administrator: no list of participants of other users is public before the organizer has confirmed them
  if (entityName === "CompetitionRegistration") {
    rows = rows.filter((r) => {
      const a = String(r.approval ?? "");
      if (a !== "pending" && a !== "rejected") return true;
      if (!!uid && String(r.created_by_id ?? "") === uid) return true;
      if (!!email && lowerOf(r.registered_by_email) === email) return true;
      return organizerKeys.has(String(r.competition_id ?? ""));
    });
  }
  return rows.map((r) => {
    let visible = !!uid && String(r.created_by_id ?? "") === uid;
    if (!visible && entityName === "CompetitionRegistration") visible = (!!email && lowerOf(r.registered_by_email) === email) || organizerKeys.has(String(r.competition_id ?? ""));
    if (!visible && entityName === "SectorReservation") visible = organizerKeys.has(String(r.water_body_id ?? ""));
    if (!visible && entityName === "CustomAd") visible = !!uid && String(r.advertiser_id ?? "") === uid;
    if (entityName === "WaterBody") visible = !!uid;
    if (visible) return r;
    const out: Record<string, any> = { ...r };
    for (const c of cols) if (c in out) out[c] = null;
    if (entityName === "CompetitionRegistration" && hideNames.has(String(r.competition_id ?? ""))) { out.participant_name = null; out.assigned_user_email = null; }
    return out as T;
  });
}

export async function handleEntitiesRoute(
  req: Request,
  path: string[], // e.g. ["Catch"] or ["Catch", "abc-123"] or ["Catch", "filter"]
  user: AuthUser | null,
): Promise<Response> {
  const [entityName, sub] = path;

  // "User" isn't in the generic ENTITIES registry — it's the auth table, with
  // sensitive columns (password_hash, google_id) and admin/self semantics
  // that don't fit the generic owner/public/admin_only rule shapes. Handled
  // separately so a generic entity name never accidentally resolves to it.
  if (entityName === "User") {
    return handleUserEntityRoute(req, path.slice(1), user);
  }

  const entity = ENTITIES[entityName];
  if (!entity) return json({ error: `Unknown entity: ${entityName}` }, 404);
  const table = entity.table;
  const cols = columnNames(entity);
  if (entityName === "League" || entityName === "LeagueRound" || entityName === "LeagueAudit" || entityName === "LeagueMember" || entityName === "LeaguePayment") await ensureLeagueTable(); // v6.048

  // ---- LIST: GET /api/entities/:name ----
  if (req.method === "GET" && !sub) {
    if (!(await isAllowed(entity, "read", user))) return json({ error: "Forbidden" }, 403);
    if (entityName === "Competition") await sweepOrphanRounds(); // v6.096
    if (entityName === "SectorReservation") await expireUnpaidReservations(); // v6.124
    const url = absoluteUrl(req);
    const sort = parseSort(url.searchParams.get("sort"));
    const limit = Math.min(Number(url.searchParams.get("limit")) || 200, 1000);

    let whereClause = sql``;
    const rule = entity.rules.read;
    if (rule.kind === "owner" && (!isAdmin(user) || ALWAYS_OWNER_SCOPED.has(entityName))) {
      whereClause = sql`WHERE ${sql(rule.field)} = ${user?.id ?? "___none___"}`;
    }

    let rows;
    if (sort && cols.includes(sort.column)) {
      rows = sort.dir === "DESC"
        ? await sql`SELECT * FROM ${sql(table)} ${whereClause} ORDER BY ${sql(sort.column)} DESC LIMIT ${limit}`
        : await sql`SELECT * FROM ${sql(table)} ${whereClause} ORDER BY ${sql(sort.column)} ASC LIMIT ${limit}`;
    } else {
      rows = await sql`SELECT * FROM ${sql(table)} ${whereClause} ORDER BY created_at DESC LIMIT ${limit}`;
    }
    if (entityName === "SessionSync") await deactivateDeadSessions(rows as unknown as Record<string, any>[]);
    return json(await maskRows(entityName, rows as unknown as Record<string, any>[], user));
  }

  // ---- FILTER: POST /api/entities/:name/filter  (body = { field: value, ... }) ----
  if (req.method === "POST" && sub === "filter") {
    if (!(await isAllowed(entity, "read", user))) return json({ error: "Forbidden" }, 403);
    const body = await req.json().catch(() => ({}));
    const criteria = sanitizePayload(entity, body);

    const rule = entity.rules.read;
    const scoped = rule.kind === "owner" && (!isAdmin(user) || ALWAYS_OWNER_SCOPED.has(entityName));

    // v3.167 — the ownership scope and the simple criteria (string / number /
    // boolean / null) are applied in SQL. This used to load the WHOLE table
    // (every user's catches, every device's session_data JSON) and filter in
    // memory — for every page that asks for "my" rows, and for the Admin Users
    // page twice — which got slower with every new user. Anything that cannot
    // be expressed (objects/arrays) and any SQL error (e.g. a value that does
    // not fit the column type) falls back to the old behaviour below.
    let rows: Record<string, any>[] | null = null;
    try {
      const conds: any[] = [];
      if (scoped) conds.push(sql`${sql(rule.field)} = ${user?.id ?? "___none___"}`);
      const rest: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(criteria)) {
        if (v === null) conds.push(sql`${sql(k)} IS NULL`);
        else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") conds.push(sql`${sql(k)} = ${v}`);
        else rest[k] = v;
      }
      const where = conds.length ? sql`WHERE ${conds.reduce((a, b) => sql`${a} AND ${b}`)}` : sql``;
      rows = (await sql`SELECT * FROM ${sql(table)} ${where}`) as unknown as Record<string, any>[];
      if (Object.keys(rest).length) {
        rows = rows.filter((r) => Object.entries(rest).every(([k, v]) => r[k] === v));
      }
    } catch (e) {
      console.warn(`[entities] SQL filter fell back to in-memory for ${entityName}:`, (e as Error)?.message);
      rows = null;
    }
    if (rows === null) {
      let all = (await sql`SELECT * FROM ${sql(table)}`) as unknown as Record<string, any>[];
      if (scoped) all = all.filter((r) => r[rule.field] === user?.id);
      rows = all.filter((r) => Object.entries(criteria).every(([k, v]) => r[k] === v));
    }
    if (entityName === "SessionSync") {
      // a dead session is flipped to inactive here, so criteria such as
      // { is_active: true } must be applied again to what is returned
      await deactivateDeadSessions(rows);
      rows = rows.filter((r) => Object.entries(criteria).every(([k, v]) => r[k] === v));
    }
    return json(await maskRows(entityName, rows, user));
  }

  // ---- GET ONE: GET /api/entities/:name/:id ----
  if (req.method === "GET" && sub) {
    const row = await fetchRow(table, sub);
    if (!row) return json({ error: "Not found" }, 404);
    if (!(await isAllowed(entity, "read", user, row))) return json({ error: "Forbidden" }, 403);
    // v7.041 — another angler's inventory is not shown to anybody (the administrator included), not even by its id
    if ((entityName === "Bait" || entityName === "UserInventory") && (row as unknown as Record<string, any>).created_by_id !== user?.id) return json({ error: "Not found" }, 404);
    if (entityName === "SessionSync") await deactivateDeadSessions([row as unknown as Record<string, any>]);
    const one = (await maskRows(entityName, [row as unknown as Record<string, any>], user))[0];
    if (!one) return json({ error: "Not found" }, 404); // v6.091 - a registration that waits for the approval is not shown to others
    return json(one);
  }

  // ---- CREATE: POST /api/entities/:name ----
  if (req.method === "POST" && !sub) {
    const body = await req.json().catch(() => ({}));
    if (!(await isAllowed(entity, "create", user, body)) && !(entityName === "Competition" && (await leagueMayCreateCompetition(user, body)))) return json({ error: "Forbidden" }, 403); // v6.081 - a league organizer creates the round on a water that confirmed his request
    // v6.125 - the cards need the tables / the column of the migration v6.125: without them a card is refused, never silently dropped
    if ((entityName === "ReservationCard" || entityName === "ReservationCardType" || (entityName === "SectorReservation" && body && (body as Record<string, unknown>).card_id)) && !(await cardsReady())) return json({ error: "cards_not_ready" }, 409);
    const payload = await stripMissingColumns(table, sanitizePayload(entity, body));
    // v6.125 - the cache of the columns may be a minute older than the migration: the card is kept (the guard checks it) once cardsReady() has said the column is there
    if (entityName === "SectorReservation" && body && (body as Record<string, unknown>).card_id) payload.card_id = String((body as Record<string, unknown>).card_id);
    payload.created_by_id = user?.id ?? null;
    await guardTeamFields(entityName, payload, payload.competition_id, user);
    guardSponsors(entityName, payload, null, user); // v7.049
    if (entityName === "ReservationCardType") {
      const bad = guardCardType(payload, null, user); // v6.125
      if (bad) return json({ error: bad }, 400);
    }
    if (entityName === "ReservationCard") {
      const bad = await guardReservationCard("create", payload, null, user); // v6.125
      if (bad) return json({ error: bad }, 409);
    }
    if (entityName === "CompetitionRegistration") {
      const bad = await guardRegistration("create", payload, null, user); // v6.071
      if (bad) return guardAnswer(bad, 403);
    }
    if (entityName === "SectorReservation") {
      const bad = await guardSectorReservation("create", payload, null, user); // v6.071
      if (bad) return guardAnswer(bad, 409);
    }
    if (entityName === "RoleRequest" || entityName === "AdSlotRequest") guardRequest(entityName, "create", payload, user); // v6.071
    if (entityName === "LeagueMember") {
      const bad = await guardLeagueMember("create", payload, null, user); // v6.051
      if (bad) return json({ error: bad }, 403);
    }
    if (entityName === "LeaguePayment") {
      const bad = await guardLeaguePayment("create", payload, null, user); // v6.055
      if (bad) return json({ error: bad }, 403);
    }
    if (entityName === "LeagueRound") {
      const bad = await guardLeagueRound(payload, null, user); // v6.049
      if (bad) return json({ error: bad }, 403);
      if (payload.status == null || payload.status === "") payload.status = "invited";
    }
    if (APPROVAL_ENTITIES.has(entityName) && !isAdmin(user)) payload.status = "pending";
    // v3.150 — a dead (10 h+ untouched) session is stored as closed, never live.
    if (entityName === "SessionSync" && isDeadSessionData(payload.session_data)) payload.is_active = false;

    const keys = Object.keys(payload);
    let rows;
    try {
      rows = await sql`
        INSERT INTO ${sql(table)} ${sql(payload, ...keys)}
        RETURNING *
      `;
    } catch (e) {
      // v6.082 — two requests for the same box at the same moment: the unique index (migration v6.082-unique-active-box) lets one through
      if (entityName === "SectorReservation" && (e as { code?: string })?.code === "23505") return json({ error: "Box already reserved" }, 409);
      throw e;
    }
    if (entityName === "LeagueRound" && (rows[0] as Record<string, any>).request_sectors) { // v6.084 - the boxes of the request are held at once
      const r = rows[0] as Record<string, any>;
      try {
        await syncRoundBoxes(r);
      } catch (e) {
        await sql`DELETE FROM league_rounds WHERE id::text = ${String(r.id)}`; // somebody took a box a moment ago: no half-made request
        await releaseRoundBoxes(r.id);
        if ((e as { code?: string })?.code === "23505") return json({ error: "Box already reserved" }, 409);
        throw e;
      }
    }
    if (entityName === "LeagueRound") { // v6.050
      const r = rows[0] as Record<string, any>;
      await logLeagueAudit(r.league_id, r.competition_id, "round", user, { round_no: r.round_no, water_body: r.water_body_name, status: r.status, was: null });
      await notifyLeagueRound(null, r, user); // v6.081
    }
    if (entityName === "LeagueMember") { // v6.051
      const r = rows[0] as Record<string, any>;
      if (String(r.status ?? "") === "pending") await notifyLeagueMember("pending", r, user?.id ?? null); // v6.102 - the organizer is told; it is in the history when approved
      else await logLeagueAudit(r.league_id, null, "member", user, { op: "added", kind: r.kind, name: r.name });
    }
    if (entityName === "ReservationCard") notifyCard("requested", rows[0] as Record<string, any>); // v6.125 - the owner is told
    return json(rows[0], 201);
  }

  // ---- BULK CREATE: POST /api/entities/:name/bulk-create  (body = { records: [...] }) ----
  if (req.method === "POST" && sub === "bulk-create") {
    if (entityName === "LeagueRound" || entityName === "LeagueMember" || entityName === "LeaguePayment" || entityName === "ReservationCard" || entityName === "ReservationCardType") return json({ error: "Not supported" }, 405); // v6.049 - every round / member goes through its guard
    if (entityName === "CompetitionRegistration" || entityName === "SectorReservation" || entityName === "RoleRequest" || entityName === "AdSlotRequest") return json({ error: "Not supported" }, 405); // v6.071 - one record at a time, through its guard
    const body = await req.json().catch(() => ({ records: [] }));
    const records = Array.isArray(body.records) ? body.records : [];
    if (!(await isAllowed(entity, "create", user))) return json({ error: "Forbidden" }, 403);
    const created = [];
    for (const rec of records) {
      const payload = await stripMissingColumns(table, sanitizePayload(entity, rec));
      payload.created_by_id = user?.id ?? null;
      await guardTeamFields(entityName, payload, payload.competition_id, user);
      guardSponsors(entityName, payload, null, user); // v7.049
      if (APPROVAL_ENTITIES.has(entityName) && !isAdmin(user)) payload.status = "pending";
      const keys = Object.keys(payload);
      const rows = await sql`INSERT INTO ${sql(table)} ${sql(payload, ...keys)} RETURNING *`;
      created.push(rows[0]);
    }
    return json(created, 201);
  }

  // ---- UPDATE: PUT/PATCH /api/entities/:name/:id ----
  if ((req.method === "PUT" || req.method === "PATCH") && sub && sub !== "bulk-update") {
    const existing = await fetchRow(table, sub);
    if (!existing) return json({ error: "Not found" }, 404);
    if (!(await mayUpdate(entityName, entity, user, existing))) return json({ error: "Forbidden" }, 403);
    const body = await req.json().catch(() => ({}));
    const payload = await stripMissingColumns(table, sanitizePayload(entity, body));
    if (payload.status === "cancelled" && existing.status !== "cancelled" && (await lockedAfterFinish(entityName, user, existing))) {
      return json({ error: "The competition has finished - unregistering is not possible", code: "competition_finished" }, 403);
    }
    if (entityName === "Competition" && !(await guardLeagueCompetition("update", payload, existing, user))) return json({ error: "Forbidden" }, 403); // v6.093
    await guardTeamFields(entityName, payload, existing.competition_id, user);
    guardSponsors(entityName, payload, existing, user); // v7.049
    if (entityName === "CompetitionRegistration") {
      const bad = await guardRegistration("update", payload, existing, user); // v6.071
      if (bad) return json({ error: bad }, 403);
      const badApproval = await applyApprovalChange(payload, existing); // v6.091
      if (badApproval) return json({ error: badApproval }, 403);
    }
    if (entityName === "SectorReservation") {
      const bad = await guardSectorReservation("update", payload, existing, user); // v6.071
      if (bad) return json({ error: bad }, 409);
    }
    if (entityName === "ReservationCardType") {
      const bad = guardCardType(payload, existing, user); // v6.125
      if (bad) return json({ error: bad }, 400);
    }
    if (entityName === "ReservationCard") {
      const bad = await guardReservationCard("update", payload, existing, user); // v6.125
      if (bad) return json({ error: bad }, 403);
    }
    if (entityName === "CustomAd" && !isAdmin(user)) for (const k of Object.keys(payload)) if (!AD_OWNER_FIELDS.has(k)) delete payload[k]; // v6.071
    if (entityName === "RoleRequest" || entityName === "AdSlotRequest") guardRequest(entityName, "update", payload, user); // v6.071
    if (entityName === "LeagueRound") {
      const bad = await guardLeagueRound(payload, existing, user); // v6.049
      if (bad) return json({ error: bad }, 403);
    }
    if (entityName === "LeagueMember") {
      const bad = await guardLeagueMember("update", payload, existing, user); // v6.051
      if (bad) return json({ error: bad }, 403);
    }
    if (entityName === "LeaguePayment") {
      const bad = await guardLeaguePayment("update", payload, existing, user); // v6.055
      if (bad) return json({ error: bad }, 403);
    }
    let leagueRulesAudit: Record<string, unknown> | undefined;
    if (entityName === "League") {
      const res = await guardLeagueRules(payload, existing, user); // v6.050
      if (res.error) return json({ error: res.error, code: "league_locked" }, 403);
      leagueRulesAudit = res.audit;
    }
    // v2.90 — catch_results (the weigh-in results a competition is ranked
    // on) must only ever be entered by an admin or the competition's own
    // organizer, never by the registrant who merely submitted the
    // registration — even though CompetitionRegistration's `update` rule
    // (owner_or_relation) otherwise lets the registrant edit their own row.
    // The generic entity system has no per-field access rule (see
    // AccessRule above), so this one field gets a narrow, hand-written
    // carve-out instead of a whole new endpoint. Silently dropped rather
    // than rejecting the whole request, same tolerant style as sanitizePayload.
    if (entityName === "CompetitionRegistration" && "catch_results" in payload && !isAdmin(user)) {
      const compRows = await sql<{ created_by_id: string | null }[]>`
        SELECT created_by_id FROM competitions WHERE id = ${existing.competition_id}
      `;
      if (compRows[0]?.created_by_id !== user?.id && (await leagueOrganizerOf(existing.competition_id)) !== user?.id) {
        delete payload.catch_results;
      }
    }
    // v3.150 — ignore a write that would (re)store a dead session as the live
    // one (an old app version pushing its stale local state); if the stored
    // row is itself such a leftover, close it.
    if (entityName === "SessionSync" && payload.is_active !== false && isDeadSessionData(payload.session_data)) {
      const stored = existing as unknown as Record<string, any>;
      await deactivateDeadSessions([stored]);
      return json(stored);
    }
    if (APPROVAL_ENTITIES.has(entityName) && !isAdmin(user)) delete payload.status;
    payload.updated_at = new Date();
    const keys = Object.keys(payload);
    if (keys.length === 0) return json(existing);
    let rows;
    try {
      rows = await sql`
        UPDATE ${sql(table)} SET ${sql(payload, ...keys)} WHERE id = ${sub} RETURNING *
      `;
    } catch (e) {
      if (entityName === "SectorReservation" && (e as { code?: string })?.code === "23505") return json({ error: "Box already reserved" }, 409); // v6.082
      throw e;
    }
    // Only when the photo actually changed to a DIFFERENT one — editing any
    // other field of a catch leaves photo_url untouched (still equal to
    // itself) and never triggers this, so a catch never loses its photo
    // just because something else about it was edited.
    if (
      entityName === "Catch" &&
      "photo_url" in payload &&
      existing.photo_url &&
      existing.photo_url !== payload.photo_url
    ) {
      await gcOldCatchPhoto(existing.photo_url);
    }
    // v6.038 — a cancelled registration frees a place; more places in the competition too
    if (entityName === "CompetitionRegistration" && payload.status === "cancelled" && existing.status !== "cancelled") {
      await rebalanceSafe(existing.competition_id, user?.id ?? null);
    }
    if (entityName === "CompetitionRegistration" && "approval" in payload) await noticeApproval(existing, rows[0] as Record<string, any>, user?.id ?? null); // v6.091
    if (entityName === "ReservationCard" && String(existing.status ?? "") === "requested") { // v6.125 - the holder is told what the owner decided
      const next = String((rows[0] as Record<string, any>).status ?? "");
      if (next === "active") notifyCard("approved", rows[0] as Record<string, any>);
      else if (next === "rejected") notifyCard("rejected", rows[0] as Record<string, any>);
    }
    if (entityName === "LeagueMember" && String(existing.status ?? "") === "pending" && String((rows[0] as Record<string, any>).status ?? "") === "active") { // v6.102 - approved
      const r = rows[0] as Record<string, any>;
      await logLeagueAudit(r.league_id, null, "member", user, { op: "added", kind: r.kind, name: r.name });
      await notifyLeagueMember("approved", r, user?.id ?? null);
    }
    if (entityName === "Competition" && "max_participants" in payload) {
      await rebalanceSafe(sub, user?.id ?? null);
    }
    // v6.050 — the history of the league
    if (leagueRulesAudit) await logLeagueAudit(sub, null, "rules", user, leagueRulesAudit);
    if (entityName === "LeagueRound" && existing.request_sectors) { // v6.084 - a new date moves the held boxes, a refusal frees them
      const r = rows[0] as Record<string, any>;
      try {
        await syncRoundBoxes(r);
      } catch (e) {
        await sql`UPDATE league_rounds SET status = ${existing.status ?? "invited"}, offer_sectors = ${existing.offer_sectors ?? null}, offer_date_from = ${existing.offer_date_from ?? null}, offer_date_to = ${existing.offer_date_to ?? null} WHERE id::text = ${String(r.id)}`;
        if ((e as { code?: string })?.code === "23505") return json({ error: "Box already reserved" }, 409);
        throw e;
      }
    }
    if (entityName === "LeagueRound") {
      const r = rows[0] as Record<string, any>;
      if (existing.status !== r.status || existing.round_no !== r.round_no || existing.competition_id !== r.competition_id) {
        await logLeagueAudit(r.league_id, r.competition_id, "round", user, { round_no: r.round_no, water_body: r.water_body_name, status: r.status, was: existing.status, was_round_no: existing.round_no });
      }
      await notifyLeagueRound(existing, r, user); // v6.081
    }
    if (entityName === "CompetitionRegistration") {
      const fields = ["catch_results", "catch_results_scale", "catch_big", "catch_scale_fish", "round_status"].filter((k) => k in payload && (existing[k] ?? null) !== (payload[k] ?? null));
      if (fields.length > 0) {
        const lg = await leagueOfCompetition(existing.competition_id);
        if (lg) {
          const comp = await sql<{ status: string | null; date: string | null }[]>`SELECT status, date FROM competitions WHERE id = ${existing.competition_id}`;
          if (competitionOverServer(comp[0])) {
            for (const k of fields) {
              await logLeagueAudit(lg.league_id, existing.competition_id, "result", user, { round_no: lg.round_no, name: existing.participant_name, field: k, old: existing[k] ?? null, new: payload[k] ?? null });
            }
          }
        }
      }
    }
    return json(rows[0]);
  }

  // ---- BULK UPDATE: PUT /api/entities/:name/bulk-update (body = { records: [{id, ...}] }) ----
  if (req.method === "PUT" && sub === "bulk-update") {
    // v6.071 - League too: its rules are locked / versioned / written to the history only by the single update above
    if (entityName === "LeagueRound" || entityName === "LeagueMember" || entityName === "LeaguePayment" || entityName === "League" || entityName === "SectorReservation" || entityName === "CustomAd" || entityName === "RoleRequest" || entityName === "AdSlotRequest" || entityName === "ReservationCard" || entityName === "ReservationCardType") return json({ error: "Not supported" }, 405); // v6.049
    const body = await req.json().catch(() => ({ records: [] }));
    const records = Array.isArray(body.records) ? body.records : [];
    const updated = [];
    for (const rec of records) {
      const { id, ...rest } = rec;
      const existing = await fetchRow(table, id);
      if (!existing) continue;
      if (!(await mayUpdate(entityName, entity, user, existing))) continue;
      const payload = await stripMissingColumns(table, sanitizePayload(entity, rest));
      if (payload.status === "cancelled" && existing.status !== "cancelled" && (await lockedAfterFinish(entityName, user, existing))) continue;
      if (entityName === "Competition" && !(await guardLeagueCompetition("update", payload, existing, user))) continue; // v6.093
      await guardTeamFields(entityName, payload, existing.competition_id, user);
      guardSponsors(entityName, payload, existing, user); // v7.049
      if (entityName === "CompetitionRegistration" && (await guardRegistration("update", payload, existing, user))) continue; // v6.071
      if (entityName === "CompetitionRegistration") delete payload.approval; // v6.091 - an approval is made one by one (it assigns the place and tells the participant)
      // v2.90 — same catch_results carve-out as the single-record UPDATE
      // branch above (see its comment): bulk-update is currently only used
      // by the draw/reset flows (assigned_sector/assigned_box), but nothing
      // stops a future or crafted call from smuggling catch_results through
      // here instead, so the same guard applies.
      if (entityName === "CompetitionRegistration" && "catch_results" in payload && !isAdmin(user)) {
        const compRows = await sql<{ created_by_id: string | null }[]>`
          SELECT created_by_id FROM competitions WHERE id = ${existing.competition_id}
        `;
        if (compRows[0]?.created_by_id !== user?.id && (await leagueOrganizerOf(existing.competition_id)) !== user?.id) {
          delete payload.catch_results;
        }
      }
      if (APPROVAL_ENTITIES.has(entityName) && !isAdmin(user)) delete payload.status;
      payload.updated_at = new Date();
      const keys = Object.keys(payload);
      const rows = await sql`UPDATE ${sql(table)} SET ${sql(payload, ...keys)} WHERE id = ${id} RETURNING *`;
      updated.push(rows[0]);
      if (
        entityName === "Catch" &&
        "photo_url" in payload &&
        existing.photo_url &&
        existing.photo_url !== payload.photo_url
      ) {
        await gcOldCatchPhoto(existing.photo_url);
      }
      if (entityName === "CompetitionRegistration" && payload.status === "cancelled" && existing.status !== "cancelled") {
        await rebalanceSafe(existing.competition_id, user?.id ?? null);
      }
    }
    return json(updated);
  }

  // ---- DELETE: DELETE /api/entities/:name/:id ----
  if (req.method === "DELETE" && sub) {
    const existing = await fetchRow(table, sub);
    if (!existing) return json({ error: "Not found" }, 404);
    if (!(await mayDelete(entityName, entity, user, existing))) return json({ error: "Forbidden" }, 403); // v6.093
    if (existing.status !== "cancelled" && (await lockedAfterFinish(entityName, user, existing))) {
      return json({ error: "The competition has finished - unregistering is not possible", code: "competition_finished" }, 403);
    }
    if (entityName === "SectorReservation" && existing.league_round_id && !isAdmin(user)) return json({ error: "This box is held by a league round - answer or remove the round in Leagues" }, 409); // v6.084
    if (entityName === "LeagueMember") {
      const bad = await guardLeagueMember("delete", {}, existing, user); // v6.051
      if (bad) return json({ error: bad }, 403);
    }
    if (entityName === "LeaguePayment") {
      const bad = await guardLeaguePayment("delete", {}, existing, user); // v6.055
      if (bad) return json({ error: bad }, 403);
    }
    await sql`DELETE FROM ${sql(table)} WHERE id = ${sub}`;
    // v6.111 - whoever the organizer REMOVES is taken off the list of members too (else the list would register him again by itself at the next registration)
    if (entityName === "LeagueMember") await dropListedName(String(existing.league_id ?? ""), existing.name, user).catch(() => {});
    if (entityName === "CompetitionRegistration") await dropRoundListedName(String(existing.competition_id ?? ""), existing.participant_name, existing.participant_phone).catch(() => {});
    if (entityName === "League") await purgeLeague(String(sub)); // v6.096
    if (entityName === "Catch" && existing.photo_url) {
      await gcOldCatchPhoto(existing.photo_url);
    }
    // v6.038 — a registration removed by the organizer frees its place too
    // (only while the competition is open: deleting a finished competition removes all its registrations one by one)
    if (entityName === "CompetitionRegistration" && existing.status !== "cancelled" && existing.slot_type !== "reserve") {
      await rebalanceSafe(existing.competition_id, user?.id ?? null, ["open"]);
    }
    // v6.050 — the history of the league: a round removed, a registration of a finished round removed
    if (entityName === "LeagueRound") {
      if (existing.request_sectors) await releaseRoundBoxes(existing.id); // v6.084 - the held boxes are free again
      await logLeagueAudit(existing.league_id, existing.competition_id, "round", user, { round_no: existing.round_no, water_body: existing.water_body_name, status: "removed", was: existing.status });
    }
    if (entityName === "LeagueMember") {
      if (String(existing.status ?? "") === "pending") await notifyLeagueMember("declined", existing, user?.id ?? null); // v6.102 - declined by the organizer (nothing when the one who registered withdraws)
      else await logLeagueAudit(existing.league_id, null, "member", user, { op: "removed", kind: existing.kind, name: existing.name });
    }
    if (entityName === "CompetitionRegistration") {
      const lg = await leagueOfCompetition(existing.competition_id);
      if (lg) {
        const comp = await sql<{ status: string | null; date: string | null }[]>`SELECT status, date FROM competitions WHERE id = ${existing.competition_id}`;
        if (competitionOverServer(comp[0])) {
          await logLeagueAudit(lg.league_id, existing.competition_id, "result", user, { round_no: lg.round_no, name: existing.participant_name, field: "registration", old: existing.participant_name, new: null });
        }
      }
    }
    return json({ success: true });
  }

  return json({ error: "Not found" }, 404);
}
