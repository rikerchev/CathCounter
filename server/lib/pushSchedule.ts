import { sql } from "../db.js";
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
export async function saveSchedule(userId: string, endpoint: string, group: PushGroup, items: ScheduleItem[]): Promise<{ count: number } | null> {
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
    const rows = items.map((i) => ({
      user_id: userId,
      endpoint,
      grp: group,
      key: i.key,
      due_at: new Date(i.at),
      title: i.title,
      body: i.body,
      tag: i.tag,
    }));
    await tx`
      INSERT INTO scheduled_pushes ${tx(rows, "user_id", "endpoint", "grp", "key", "due_at", "title", "body", "tag")}
      ON CONFLICT (endpoint, grp, key) DO UPDATE SET
        user_id = EXCLUDED.user_id,
        sent_at = CASE WHEN scheduled_pushes.due_at = EXCLUDED.due_at THEN scheduled_pushes.sent_at ELSE NULL END,
        due_at = EXCLUDED.due_at, title = EXCLUDED.title, body = EXCLUDED.body, tag = EXCLUDED.tag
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
}

interface DueRow {
  id: string;
  endpoint: string;
  due_at: Date;
  title: string;
  body: string;
  tag: string | null;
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
  const now = hooks.now || Date.now;
  const res: DueResult = { claimed: 0, sent: 0, failed: 0, removed: 0, stale: 0 };
  await ensureScheduleTable();
  const claimed: DueRow[] = await sql<DueRow[]>`
    UPDATE scheduled_pushes SET sent_at = now()
    WHERE id IN (
      SELECT id FROM scheduled_pushes
      WHERE sent_at IS NULL AND due_at <= now() + make_interval(secs => ${LOOK_AHEAD_S})
      ORDER BY due_at LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    RETURNING id, endpoint, due_at, title, body, tag
  `;
  res.claimed = claimed.length;
  if (claimed.length > 0) {
    const endpoints = [...new Set(claimed.map((c) => c.endpoint))];
    const subs = await sql<PushSubscriptionRow[]>`SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint IN ${sql(endpoints)}`;
    const subOf = new Map(subs.map((s) => [s.endpoint, s]));
    const keys = await getVapidKeys();
    // the moments in order; every group of the same moment goes out together
    const byMoment = new Map<number, DueRow[]>();
    for (const c of [...claimed].sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())) {
      const t = new Date(c.due_at).getTime();
      byMoment.set(t, [...(byMoment.get(t) || []), c]);
    }
    const started = now();
    for (const [dueMs, group] of byMoment) {
      if (started - dueMs > STALE_MS) {
        res.stale += group.length;
        continue;
      }
      const wait = Math.min(dueMs - SEND_EARLY_MS - now(), MAX_WAIT_MS);
      if (wait > 0) await sleep(wait);
      await Promise.all(
        group.map(async (c) => {
          const sub = subOf.get(c.endpoint);
          if (!sub) return; // the device is gone
          try {
            const status = await send(sub, { kind: "timer", title: c.title, body: c.body, tag: c.tag || "catchcount-timer", url: "/" }, keys);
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
