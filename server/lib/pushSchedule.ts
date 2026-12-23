import { sql } from "../db.js";
import { env } from "../env.js";
import { tablesSecured, enableRls } from "./rls.js";
import { getVapidKeys, ensurePushTables, sendWebPush } from "./webPush.js";
import type { VapidKeys, PushSubscriptionRow } from "./webPush.js";

// v7.031 - the signals of the timers for a PWA whose screen is locked: the page cannot ring then (the phone freezes it), so the page tells
// the server WHEN the signal is due and the server sends a Web Push at that moment (public/sw.js shows it).
//
// The server cannot wait by itself (a serverless function does not live for minutes), so the moments are kept in a table and woken from
// outside: Supabase Cron (pg_cron + pg_net, see server/schema/push-timer-cron.sql) calls POST /api/push/due every few seconds, but only when
// a moment is about to come. The call claims what is due in the next few seconds, waits until the exact moment and sends.
//
//   scheduled_pushes - one row per moment of one device (push endpoint): group ("alerts" / "rods" / "test"), key (the page's id of the moment),
//                      the moment, the text. The page sends the WHOLE set of a group each time it changes: what is not in it is deleted.

export const GROUPS = ["alerts", "rods", "test"] as const;
export type PushGroup = (typeof GROUPS)[number];
export const MAX_ITEMS = 60;
export const LOOK_AHEAD_S = 6; // what is due within these seconds is claimed by a call of /due and waited for
const PAST_GRACE_MS = 3000; // a moment that has gone more than this ago is not accepted (the page asked too late)
const FUTURE_MAX_MS = 36 * 3600 * 1000;
const STALE_MS = 90 * 1000; // a claimed moment that is later than this is dropped (the cron was down): a late "the countdown is over" misleads
const SEND_EARLY_MS = 400; // the push service needs a moment to deliver: sent a little before
const MAX_WAIT_MS = 7500;
const SAME_MOMENT_MS = 1500; // a moment that moved by less than this is the same one (the page resends it)
const CLIENT_CLOCK_MAX_OFF_MS = 7 * 24 * 3600 * 1000;

export interface ScheduleItem {
  key: string;
  at: number;
  title: string;
  body: string;
  tag: string | null;
}

let ensured: Promise<void> | null = null;
export function ensureScheduleTable(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await ensurePushTables(); // push_subscriptions
      // 7.035: the column with what happened to the moment (shown by the check in Настройки); a table made by an earlier version gets it here
      await sql.unsafe(`ALTER TABLE IF EXISTS scheduled_pushes ADD COLUMN IF NOT EXISTS result TEXT`).catch(() => {});
      // already in place (the normal case): nothing is run, see lib/rls.ts
      if (await tablesSecured(["scheduled_pushes"]).catch(() => false)) return;
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS scheduled_pushes (
          id BIGSERIAL PRIMARY KEY,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          endpoint TEXT NOT NULL,
          grp TEXT NOT NULL,
          key TEXT NOT NULL,
          due_at TIMESTAMPTZ NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          tag TEXT,
          sent_at TIMESTAMPTZ,
          result TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (endpoint, grp, key)
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_scheduled_pushes_due ON scheduled_pushes (due_at) WHERE sent_at IS NULL`);
      await enableRls(["scheduled_pushes"], "pushSchedule");
    })().catch((e) => {
      ensured = null;
      throw e;
    });
  }
  return ensured;
}

/** test helper */
export function __resetPushSchedule(): void {
  ensured = null;
}

const clip = (v: unknown, n: number): string => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, n);

/** the items of a request, checked and cut to size; what is wrong is left out (never an error: the page sends the whole set each time) */
export function cleanItems(raw: unknown, nowMs = Date.now()): ScheduleItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ScheduleItem[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as { key?: unknown; at?: unknown; title?: unknown; body?: unknown; tag?: unknown };
    const key = clip(o.key, 120);
    const at = Math.round(Number(o.at));
    if (!key || seen.has(key) || !Number.isFinite(at)) continue;
    if (at < nowMs - PAST_GRACE_MS || at > nowMs + FUTURE_MAX_MS) continue;
    const title = clip(o.title, 120).trim();
    if (!title) continue;
    const tag = o.tag == null || o.tag === "" ? null : clip(o.tag, 80).replace(/[^A-Za-z0-9_:.-]/g, "");
    seen.add(key);
    out.push({ key, at, title, body: clip(o.body, 300), tag: tag || null });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/**
 * Replaces the moments of one group of one device with `items`. Returns null when the device is not a subscription of this user.
 * A moment that is already sent stays sent (it is not sent again when the page repeats it); the same key with ANOTHER moment is a new one.
 */
/**
 * The moments are in the CLOCK OF THE PAGE (items[].at). clientNowMs = that clock at the moment of the request: the server stores each
 * moment as "the database's clock now + (at - clientNowMs)", so a phone whose clock is some seconds off (the carrier's time) still
 * gets its signal when the page itself would have rung. Without clientNowMs the moments are taken as they are.
 */
export function clientClock(raw: unknown, serverNow = Date.now()): number {
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n - serverNow) < CLIENT_CLOCK_MAX_OFF_MS ? Math.round(n) : serverNow;
}

export async function saveSchedule(userId: string, endpoint: string, group: PushGroup, items: ScheduleItem[], clientNowMs?: number): Promise<{ count: number } | null> {
  await ensureScheduleTable();
  const own = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM push_subscriptions WHERE endpoint = ${endpoint} AND user_id = ${userId}`;
  if (!own[0] || own[0].n === 0) return null;
  await sql.begin(async (tx) => {
    if (items.length === 0) {
      await tx`DELETE FROM scheduled_pushes WHERE endpoint = ${endpoint} AND grp = ${group}`;
      return;
    }
    const keys = items.map((i) => i.key);
    await tx`DELETE FROM scheduled_pushes WHERE endpoint = ${endpoint} AND grp = ${group} AND key NOT IN ${tx(keys)}`;
    // the clock of the database is the one that decides when a moment comes (not the clock of the phone, nor of the function)
    const [{ db_now }] = await tx<{ db_now: number }[]>`SELECT (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::float8 AS db_now`;
    const offset = clientNowMs === undefined ? 0 : Number(db_now) - clientNowMs;
    const rows = items.map((i) => ({
      user_id: userId,
      endpoint,
      grp: group,
      key: i.key,
      due_at: new Date(Math.round(i.at + offset)),
      title: i.title,
      body: i.body,
      tag: i.tag,
    }));
    await tx`
      INSERT INTO scheduled_pushes ${tx(rows, "user_id", "endpoint", "grp", "key", "due_at", "title", "body", "tag")}
      ON CONFLICT (endpoint, grp, key) DO UPDATE SET
        user_id = EXCLUDED.user_id,
        sent_at = CASE WHEN abs(EXTRACT(EPOCH FROM (scheduled_pushes.due_at - EXCLUDED.due_at))) < ${SAME_MOMENT_MS / 1000} THEN scheduled_pushes.sent_at ELSE NULL END,
        due_at = CASE WHEN abs(EXTRACT(EPOCH FROM (scheduled_pushes.due_at - EXCLUDED.due_at))) < ${SAME_MOMENT_MS / 1000} THEN scheduled_pushes.due_at ELSE EXCLUDED.due_at END,
        title = EXCLUDED.title, body = EXCLUDED.body, tag = EXCLUDED.tag
    `;
  });
  return { count: items.length };
}

export interface DueResult {
  claimed: number;
  sent: number;
  failed: number;
  removed: number;
  stale: number;
  /** moments not sent because the counter / rod reminder is no longer running in the account's session (reset or stopped on another device) */
  cancelled: number;
  /** the worst delay between the moment and the hand-over to the push service, ms (server side only) */
  lateMs: number;
  /** how long before the first moment this call started, ms; negative = the call (the cron) came after the moment; null = nothing claimed */
  leadMs: number | null;
}

interface DueRow {
  id: string;
  user_id: string;
  grp: string;
  key: string;
  created_at: Date;
  endpoint: string;
  due_at: Date;
  title: string;
  body: string;
  tag: string | null;
  lead_ms: number; // from the database's clock at the claim: how many ms until the moment (negative = already past)
}

/**
 * Is the thing this moment belongs to still going on in the account's session (the one the devices mirror through the cloud)?
 * true / false, or null = cannot tell (an unknown kind of moment). The moments of a countdown are keyed "c:<c<castId>|p<spot>:<castId>>:<ts>",
 * of a rod reminder "rod<id>". A counter reset / landed / replaced by a new cast on ANOTHER device makes its old moments false.
 */
export function stillGoing(grp: string, key: string, state: any): boolean | null {
  if (!state || typeof state !== "object") return false; // no live session any more
  if (grp === "alerts") {
    let m = /^c:c(\d+):\d+$/.exec(key);
    if (m) {
      const c = state.competition;
      const cd = c && c.enabled ? c.cd : null;
      return !!(cd && cd.startTs && !cd.landingAt && Number(cd.castId) === Number(m[1]));
    }
    m = /^c:p(\d+):(\d+):\d+$/.exec(key);
    if (m) {
      const tm = state.spotLog && state.spotLog.timers ? state.spotLog.timers[m[1]] : null;
      return !!(tm && tm.startTs && !tm.landingAt && Number(tm.castId) === Number(m[2]));
    }
    return null;
  }
  if (grp === "rods") {
    const m = /^rod(\d+)$/.exec(key);
    if (!m) return null;
    const t = state.rodTimers ? state.rodTimers[m[1]] : null;
    return !!(t && t.isRunning && Number(t.reminderMinutes) > 0 && !t.reminderTriggered);
  }
  return null;
}

function parseSessionState(text: unknown): any {
  try {
    const v = JSON.parse(String(text ?? ""));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

interface Hooks {
  send?: (sub: PushSubscriptionRow, message: unknown, keys: VapidKeys) => Promise<number>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Called from outside every few seconds (only while something is about to come): claims the moments due in the next LOOK_AHEAD_S seconds
 * (so that two calls never send the same one), waits until the exact moment of each and sends it to its device.
 */
export async function runDue(hooks: Hooks = {}): Promise<DueResult> {
  const send = hooks.send || sendWebPush;
  const sleep = hooks.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  // a monotonic clock: only differences are used (how long this call has been waiting), so a clock of the function that is off or jumps changes nothing
  const now = hooks.now || (() => performance.now());
  const res: DueResult = { claimed: 0, sent: 0, failed: 0, removed: 0, stale: 0, cancelled: 0, lateMs: 0, leadMs: null };
  await ensureScheduleTable();
  // what happened to a moment, kept in its row (the check in Настройки reads it)
  const note = async (id: string, text: string) => {
    try {
      await sql`UPDATE scheduled_pushes SET result = ${text.slice(0, 300)} WHERE id = ${id}`;
    } catch {
      // only a note
    }
  };
  const claimed: DueRow[] = await sql<DueRow[]>`
    UPDATE scheduled_pushes SET sent_at = now()
    WHERE id IN (
      SELECT id FROM scheduled_pushes
      WHERE sent_at IS NULL AND due_at <= now() + make_interval(secs => ${LOOK_AHEAD_S})
      ORDER BY due_at LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    RETURNING id, user_id, grp, key, created_at, endpoint, due_at, title, body, tag, (EXTRACT(EPOCH FROM (due_at - clock_timestamp())) * 1000)::float8 AS lead_ms
  `;
  res.claimed = claimed.length;
  // A counter that was reset / landed on ANOTHER device (or its session closed) must not ring here: look at the account's session in the
  // cloud, which every device writes. Judged only when that copy is newer than the moment was scheduled (an older copy cannot know it).
  if (claimed.length > 0) {
    const verdicts = new Map<string, { state: any; at: number } | null>();
    const keep: DueRow[] = [];
    for (const c of claimed) {
      let v = verdicts.get(c.user_id);
      if (v === undefined) {
        try {
          const rows = await sql<{ session_data: string; is_active: boolean; at: number }[]>`
            SELECT session_data, is_active, (EXTRACT(EPOCH FROM updated_at) * 1000)::float8 AS at
            FROM session_syncs WHERE created_by_id = ${c.user_id} ORDER BY updated_at DESC LIMIT 1`;
          v = rows[0] ? { state: rows[0].is_active ? parseSessionState(rows[0].session_data) : null, at: Number(rows[0].at) } : null;
        } catch {
          v = null; // no table / no answer: send as before
        }
        verdicts.set(c.user_id, v);
      }
      const scheduledAt = new Date(c.created_at).getTime();
      if (v && v.at > scheduledAt + 1000 && stillGoing(c.grp, c.key, v.state) === false) {
        res.cancelled++;
        await note(c.id, "отменен: броячът е нулиран или спрян на друго устройство (сесията в облака вече не го съдържа)");
        continue;
      }
      keep.push(c);
    }
    claimed.length = 0;
    claimed.push(...keep);
  }
  if (claimed.length > 0) {
    const endpoints = [...new Set(claimed.map((c) => c.endpoint))];
    const subs = await sql<PushSubscriptionRow[]>`SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint IN ${sql(endpoints)}`;
    const subOf = new Map(subs.map((s) => [s.endpoint, s]));
    const keys = await getVapidKeys();
    // the moments in order; every group of the same moment goes out together. lead = ms from the claim to the moment (the database's clock)
    const byMoment = new Map<number, DueRow[]>();
    for (const c of [...claimed].sort((a, b) => a.lead_ms - b.lead_ms)) {
      const t = new Date(c.due_at).getTime();
      byMoment.set(t, [...(byMoment.get(t) || []), c]);
    }
    const t0 = now();
    for (const [dueMs, group] of byMoment) {
      const lead = Math.min(...group.map((c) => Number(c.lead_ms)));
      if (res.leadMs === null || lead < res.leadMs) res.leadMs = Math.round(lead);
      if (-lead > STALE_MS) {
        res.stale += group.length;
        for (const c of group) await note(c.id, `пропуснат: сървърът го взе ${Math.round(-lead / 1000)} s след момента`);
        continue;
      }
      const wait = Math.min(lead - SEND_EARLY_MS - (now() - t0), MAX_WAIT_MS);
      if (wait > 0) await sleep(wait);
      await Promise.all(
        group.map(async (c) => {
          const sub = subOf.get(c.endpoint);
          if (!sub) {
            await note(c.id, "устройството не е в сървъра (липсва абонамент)");
            return; // the device is gone
          }
          try {
            // due / sent: the moment it was meant to come and the moment the server handed it to the push service (the test notification of the app
            // shows them next to the moment the phone got it, to tell a late server from a late phone / push service)
            const late = Math.round(now() - t0 - lead); // > 0: after the moment, < 0: before it (normally about -400)
            if (late > res.lateMs) res.lateMs = late;
            const sentAt = dueMs + late; // the database's clock
            const status = await send(sub, { kind: "timer", title: c.title, body: c.body, tag: c.tag || "catchcount-timer", url: "/", due: dueMs, sent: sentAt }, keys);
            await note(c.id, `push услугата отговори ${status}; предадено ${late >= 0 ? late + " ms след" : -late + " ms преди"} момента`);
            if (status >= 200 && status < 300) res.sent++;
            else if (status === 404 || status === 410) {
              await sql`DELETE FROM push_subscriptions WHERE endpoint = ${c.endpoint}`;
              await sql`DELETE FROM scheduled_pushes WHERE endpoint = ${c.endpoint}`;
              res.removed++;
            } else {
              res.failed++;
              console.warn("[pushSchedule] push service answered", status);
            }
          } catch (e) {
            res.failed++;
            await note(c.id, `грешка при изпращане: ${(e as Error)?.message || e}`);
            console.warn("[pushSchedule] send failed:", (e as Error)?.message);
          }
        }),
      );
    }
  }
  // what has been done with is cleared after a day
  await sql`DELETE FROM scheduled_pushes WHERE sent_at < now() - interval '1 day' OR due_at < now() - interval '1 day'`;
  return res;
}

export interface DiagRow {
  grp: string;
  title: string;
  due_in_s: number; // > 0: still ahead
  claimed_after_due_s: number | null; // when the server took it (relative to the moment); null = not taken
  result: string | null;
  age_s: number;
}

/** what the server knows about one device: its latest moments and what happened to them (for the check in Настройки) */
export async function diagnoseDevice(endpoint: string): Promise<{ secretSet: boolean; rows: DiagRow[] }> {
  await ensureScheduleTable();
  const rows = await sql<DiagRow[]>`
    SELECT grp, title, result,
           EXTRACT(EPOCH FROM (due_at - clock_timestamp()))::float8 AS due_in_s,
           EXTRACT(EPOCH FROM (sent_at - due_at))::float8 AS claimed_after_due_s,
           EXTRACT(EPOCH FROM (clock_timestamp() - created_at))::float8 AS age_s
    FROM scheduled_pushes WHERE endpoint = ${endpoint} ORDER BY created_at DESC, id DESC LIMIT 8
  `;
  return { secretSet: String(env.PUSH_CRON_SECRET || "").length >= 16, rows: [...rows] };
}
