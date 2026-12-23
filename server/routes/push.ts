import { sql } from "../db.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { ensureNotifyColumn } from "../lib/competitionNotify.js";
import { ensurePushTables, getVapidKeys, sendWebPush } from "../lib/webPush.js";
import { pauseText } from "../lib/pushText.js";
import { cleanItems, saveSchedule, runDue, clientClock, diagnoseDevice, GROUPS } from "../lib/pushSchedule.js";
import type { PushGroup } from "../lib/pushSchedule.js";
import { countEvents, recordEvent } from "../lib/rateLimit.js";
import { env } from "../env.js";
import { timingSafeEqual } from "node:crypto";
import { saveRaceCopy, applyPushTally } from "./messages.js";

// v6.071 — the push services of the browsers: Chrome / Edge / Samsung (FCM), Firefox, Safari, Windows
function isPushServiceEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
    const h = u.hostname.toLowerCase();
    return (
      h === "fcm.googleapis.com" ||
      h === "android.googleapis.com" ||
      h === "updates.push.services.mozilla.com" ||
      h.endsWith(".push.services.mozilla.com") ||
      h === "web.push.apple.com" ||
      h.endsWith(".push.apple.com") ||
      h.endsWith(".notify.windows.com")
    );
  } catch {
    return false;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

// v6.012 — push notifications, so that "the race is paused" reaches a phone with a locked screen
// (see server/lib/webPush.ts and public/sw.js):
//   GET  /api/push/key                       -> { publicKey }   (the VAPID public key the browser subscribes with)
//   POST /api/push/subscribe   {endpoint, keys:{p256dh, auth}}  -> { ok }   (the signed-in user's device)
//   POST /api/push/unsubscribe {endpoint}                       -> { ok }
//   POST /api/push/competition-pause {competition_id}           -> { recipients, devices, sent, failed, removed }
//        the organizer / admin: sends the CURRENT state of the pause (Competition.race_pause) to the devices of the
//        participants registered in the competition. The state is read from the database, never taken from the caller.
//   POST /api/push/competition-message {competition_id}         -> same answer; v6.013: sends the CURRENT message of the
//        organizer (Competition.race_notice) the same way

// v6.013 — Competition.race_notice: {"id","text","at"}
// v6.018 — kind "times": the message the app writes by itself when the organizer changes the times of the race
function parseRaceNotice(raw: unknown): { id: string; text: string; kind: string } | null {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (v && typeof v === "object") {
      const o = v as { id?: unknown; text?: unknown; kind?: unknown };
      const text = String(o.text || "").trim().slice(0, 500);
      const id = String(o.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
      if (text && id) return { id, text, kind: o.kind === "times" ? "times" : "notice" };
    }
  } catch {
    // no message
  }
  return null;
}

// v6.020 — Competition.race_msgs: the private messages of the organizer, [{id,text,at,to:[registration ids]}]
function parseRaceMsgs(raw: unknown): { id: string; text: string; to: string[] }[] {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(v)) return [];
    const out: { id: string; text: string; to: string[] }[] = [];
    for (const m of v) {
      if (!m || typeof m !== "object") continue;
      const o = m as { id?: unknown; text?: unknown; to?: unknown };
      const id = String(o.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
      const text = String(o.text || "").trim().slice(0, 500);
      const to = Array.isArray(o.to) ? o.to.map((x) => String(x)).filter((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x)).slice(0, 300) : [];
      if (id && text && to.length > 0) out.push({ id, text, to });
    }
    return out;
  } catch {
    return [];
  }
}

// v6.020 — CompetitionRegistration.msg_out: {"v":1,"items":[{id,k:"msg"|"scale",t,w,at,done}]}
function parseOutItems(raw: unknown): { id: string; k: string; t: string; w: number; at: number; done: number }[] {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    const items = v && typeof v === "object" && Array.isArray((v as { items?: unknown }).items) ? (v as { items: unknown[] }).items : [];
    const out: { id: string; k: string; t: string; w: number; at: number; done: number }[] = [];
    for (const m of items) {
      if (!m || typeof m !== "object") continue;
      const o = m as { id?: unknown; k?: unknown; t?: unknown; w?: unknown; at?: unknown; done?: unknown };
      const id = String(o.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
      if (!id) continue;
      out.push({ id, k: o.k === "scale" ? "scale" : "msg", t: String(o.t || "").slice(0, 500), w: Number(o.w) || 0, at: Number(o.at) || 0, done: Number(o.done) || 0 });
    }
    return out;
  } catch {
    return [];
  }
}

function parseRacePause(raw: unknown): { paused: boolean; reason: string } {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (v && typeof v === "object") {
      const o = v as { paused?: unknown; since?: unknown; reason?: unknown };
      return { paused: o.paused === true && Number(o.since) > 0, reason: String(o.reason || "").slice(0, 200) };
    }
  } catch {
    // no pause
  }
  return { paused: false, reason: "" };
}

export async function handlePushRoute(req: Request, path: string[], user: AuthUser | null): Promise<Response> {
  const action = path[0];

  if (action === "key" && req.method === "GET") {
    const keys = await getVapidKeys();
    return json({ publicKey: keys.publicKey });
  }

  // v7.031 - called by Supabase Cron (not by a signed-in user): sends the timer signals that are due, see lib/pushSchedule.ts
  if (action === "due" && req.method === "POST") {
    const secret = String(env.PUSH_CRON_SECRET || "");
    if (secret.length < 16) return json({ error: "Not configured" }, 503); // no secret = nothing is ever sent from here
    const given = Buffer.from((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
    const want = Buffer.from(secret);
    if (given.length !== want.length || !timingSafeEqual(given, want)) return json({ error: "Forbidden" }, 403);
    return json(await runDue());
  }

  if (!user) return json({ error: "Not authenticated" }, 401);

  // v7.031 - the page of a signed-in user hands over the moments of its timer signals (the whole set of one group; what is not in it is
  // taken back). Sent as a push at the moment while the phone is locked.
  if (action === "schedule" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    const group = String(body.group || "") as PushGroup;
    if (!endpoint || endpoint.length > 2000 || !(GROUPS as readonly string[]).includes(group)) return json({ error: "Invalid request" }, 400);
    // a device that sends too much (a loop in the page) is slowed down: the page itself sends only when something changed
    if ((await countEvents("push_schedule", user.id, 10)) > 300) return json({ error: "Too many requests" }, 429);
    await recordEvent("push_schedule", user.id);
    // the moments are in the clock of the page; body.now = that clock when the request was made (see saveSchedule)
    const clientNow = body.now === undefined ? undefined : clientClock(body.now);
    const saved = await saveSchedule(user.id, endpoint, group, cleanItems(body.items, clientNow ?? Date.now()), clientNow);
    if (!saved) return json({ error: "No subscription" }, 400);
    return json({ ok: true, count: saved.count });
  }

  // v7.035 - the check in Настройки: is this device known to the server, did the cron take its latest moments, and a push RIGHT NOW (tells a
  // broken delivery path from a broken schedule)
  if (action === "diagnose" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    if (!endpoint || endpoint.length > 2000) return json({ error: "Invalid request" }, 400);
    if ((await countEvents("push_schedule", user.id, 10)) > 300) return json({ error: "Too many requests" }, 429);
    await recordEvent("push_schedule", user.id);
    await ensurePushTables();
    const subs = await sql<{ endpoint: string; p256dh: string; auth: string }[]>`SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = ${endpoint} AND user_id = ${user.id}`;
    const out: Record<string, unknown> = { device: subs.length > 0 };
    Object.assign(out, await diagnoseDevice(endpoint));
    if (subs.length > 0 && body.direct) {
      try {
        const status = await sendWebPush(subs[0], { kind: "timer", title: "CatchCount", body: "Проверка: известие, изпратено веднага от сървъра", tag: "catchcount-timer-diag", url: "/" }, await getVapidKeys());
        out.direct = status;
        if (status === 404 || status === 410) await sql`DELETE FROM push_subscriptions WHERE endpoint = ${endpoint}`;
      } catch (e) {
        out.direct = `грешка: ${(e as Error)?.message || e}`;
      }
    }
    return json(out);
  }

  if (action === "subscribe" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    const p256dh = body.keys && typeof body.keys.p256dh === "string" ? body.keys.p256dh : "";
    const auth = body.keys && typeof body.keys.auth === "string" ? body.keys.auth : "";
    if (!/^https:\/\//i.test(endpoint) || endpoint.length > 2000 || !p256dh || !auth) return json({ error: "Invalid subscription" }, 400);
    // v6.071 — the server later POSTs to this address: only the push services of the browsers are accepted (not any https address)
    if (!isPushServiceEndpoint(endpoint)) return json({ error: "Invalid subscription" }, 400);
    await ensurePushTables();
    // the same device can change hands (another account on the same phone): the endpoint is the key
    await sql`
      INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
      VALUES (${user.id}, ${endpoint}, ${p256dh}, ${auth})
      ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, updated_at = now()
    `;
    return json({ ok: true });
  }

  if (action === "unsubscribe" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    if (!endpoint) return json({ error: "Invalid subscription" }, 400);
    await ensurePushTables();
    await sql`DELETE FROM push_subscriptions WHERE endpoint = ${endpoint} AND user_id = ${user.id}`;
    return json({ ok: true });
  }

  // v6.020 — a participant tells the organizer (a message, or a "scale fish" alert): the item is read from HIS
  // registration in the database (never taken from the caller) and sent to the phones of the organizer
  if (action === "competition-inbox" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const competitionId = typeof body.competition_id === "string" ? body.competition_id : "";
    const registrationId = typeof body.registration_id === "string" ? body.registration_id : "";
    const itemId = typeof body.item_id === "string" ? body.item_id : "";
    if (!competitionId || !registrationId || !itemId) return json({ error: "competition_id, registration_id and item_id are required" }, 400);
    const regs = await sql<{ id: string; competition_id: string; participant_name: string | null; created_by_id: string | null; registered_by_email: string | null; assigned_sector: string | null; assigned_box: string | number | null; msg_out?: string | null }[]>`
      SELECT * FROM competition_registrations WHERE id = ${registrationId} AND competition_id = ${competitionId}
    `;
    const reg = regs[0];
    if (!reg) return json({ error: "Not found" }, 404);
    const mine = reg.created_by_id === user.id || (!!reg.registered_by_email && reg.registered_by_email.toLowerCase() === String(user.email || "").toLowerCase());
    if (!isAdmin(user) && !mine) return json({ error: "Forbidden" }, 403);
    const item = parseOutItems(reg.msg_out).find((x) => x.id === itemId);
    if (!item || item.done || (item.at && Date.now() - item.at > 2 * 3600 * 1000)) return json({ error: "No message" }, 400);
    const comps = await sql<{ id: string; created_by_id: string | null; water_body_id: string | null }[]>`SELECT id, created_by_id, water_body_id FROM competitions WHERE id = ${competitionId}`;
    const comp = comps[0];
    if (!comp) return json({ error: "Not found" }, 404);
    const organizers: string[] = [];
    if (comp.created_by_id) organizers.push(comp.created_by_id);
    if (comp.water_body_id) {
      const wbs = await sql<{ created_by_id: string | null }[]>`SELECT created_by_id FROM water_bodies WHERE id = ${comp.water_body_id}`;
      if (wbs[0] && wbs[0].created_by_id && !organizers.includes(wbs[0].created_by_id)) organizers.push(wbs[0].created_by_id);
    }
    if (organizers.length === 0) return json({ devices: 0, sent: 0, failed: 0, removed: 0 });
    await ensurePushTables();
    await ensureNotifyColumn(); // users.language, users.notify_organizer
    const keys = await getVapidKeys();
    // v6.024 — an administrator who switched the organizer alerts off (Профил) gets no push notifications of this kind
    const devices = await sql<{ endpoint: string; p256dh: string; auth: string; language: string | null }[]>`
      SELECT s.endpoint, s.p256dh, s.auth, u.language
      FROM push_subscriptions s JOIN users u ON u.id = s.user_id
      WHERE s.user_id IN ${sql(organizers)} AND u.notify_organizer IS NOT FALSE
    `;
    const who = String(reg.participant_name || "").trim() || "—";
    const place = [reg.assigned_sector ? String(reg.assigned_sector).trim() : "", reg.assigned_box != null && String(reg.assigned_box).trim() ? String(reg.assigned_box).trim() : ""].filter(Boolean).join("·");
    let sent = 0;
    let failed = 0;
    let removed = 0;
    await Promise.all(
      devices.map(async (d: { endpoint: string; p256dh: string; auth: string; language: string | null }) => {
        const text = pauseText(d.language);
        const message =
          item.k === "scale"
            ? { kind: "inbox", title: text.scaleTitle, body: `${who}${place ? ` (${place})` : ""}${item.w > 0 ? ` — ${item.w} kg` : ""}`, tag: `catchcount-inbox-${item.id}`, competitionId, url: "/competition-live" }
            : { kind: "inbox", title: text.inboxTitle, body: `${who}: ${item.t}`.slice(0, 300), tag: `catchcount-inbox-${item.id}`, competitionId, url: "/competition-live" };
        try {
          const status = await sendWebPush(d, message, keys);
          if (status >= 200 && status < 300) sent += 1;
          else if (status === 404 || status === 410) {
            removed += 1;
            await sql`DELETE FROM push_subscriptions WHERE endpoint = ${d.endpoint}`;
          } else failed += 1;
        } catch (e) {
          console.warn("[push] inbox send failed:", e);
          failed += 1;
        }
      }),
    );
    return json({ devices: devices.length, sent, failed, removed });
  }

  if ((action === "competition-pause" || action === "competition-message") && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const competitionId = typeof body.competition_id === "string" ? body.competition_id : "";
    if (!competitionId) return json({ error: "competition_id is required" }, 400);

    const comps = await sql<{ id: string; title: string | null; created_by_id: string | null; water_body_id: string | null; race_pause: string | null; race_notice?: string | null; race_msgs?: string | null }[]>`
      SELECT * FROM competitions WHERE id = ${competitionId}
    `;
    const comp = comps[0];
    if (!comp) return json({ error: "Not found" }, 404);

    if (!isAdmin(user) && comp.created_by_id !== user.id) {
      // the owner of the water body organizes its competitions too
      const wbs = comp.water_body_id
        ? await sql<{ created_by_id: string | null }[]>`SELECT created_by_id FROM water_bodies WHERE id = ${comp.water_body_id}`
        : [];
      if (!wbs[0] || wbs[0].created_by_id !== user.id) return json({ error: "Forbidden" }, 403);
    }

    // v6.013 — what is sent comes from the database (the organizer saved it in the competition first), never from the caller
    let build: (text: ReturnType<typeof pauseText>) => Record<string, unknown>;
    let paused = false;
    // v6.020 — a private message goes only to the registrations it is for (null = everybody registered)
    let onlyTo: string[] | null = null;
    // v6.061 — what is also kept in the inbox of the participants: [extId, kind, text]
    let inboxCopy: { extId: string; kind: "notice" | "private"; text: string } | null = null;
    if (action === "competition-pause") {
      const state = parseRacePause(comp.race_pause);
      paused = state.paused;
      build = (text) =>
        state.paused
          ? { kind: "pause", title: text.pauseTitle, body: state.reason ? `${state.reason} — ${text.pauseBody}` : text.pauseBody, tag: "catchcount-comp-pause", competitionId, url: "/active-session" }
          : { kind: "resume", title: text.resumeTitle, body: text.resumeBody, tag: "catchcount-comp-pause", competitionId, url: "/active-session" };
    } else {
      const messageId = typeof body.message_id === "string" ? body.message_id : "";
      if (messageId) {
        const msg = parseRaceMsgs(comp.race_msgs).find((m) => m.id === messageId);
        if (!msg) return json({ error: "No message" }, 400);
        onlyTo = msg.to;
        inboxCopy = { extId: msg.id, kind: "private", text: msg.text };
        build = (text) => ({ kind: "notice", title: text.privateTitle, body: msg.text, tag: `catchcount-comp-notice-${msg.id}`, competitionId, url: "/active-session" });
      } else {
        const notice = parseRaceNotice(comp.race_notice);
        if (!notice) return json({ error: "No message" }, 400);
        if (notice.kind !== "times") inboxCopy = { extId: notice.id, kind: "notice", text: notice.text };
        build = (text) => ({ kind: "notice", title: notice.kind === "times" ? text.timesTitle : text.noticeTitle, body: notice.text, tag: `catchcount-comp-notice-${notice.id}`, competitionId, url: "/active-session" });
      }
    }

    await ensurePushTables();
    await ensureNotifyColumn(); // users.language
    const keys = await getVapidKeys();

    // the devices of the people registered in the competition (their own registration, or one made for them)
    const only1 = onlyTo ? sql`AND r.id IN ${sql(onlyTo)}` : sql``;
    const only2 = onlyTo ? sql`AND r2.id IN ${sql(onlyTo)}` : sql``;
    // v6.061 — the copy in the inbox of the participants (they see it after the pop-up is gone; the organizer sees who received it)
    const copyId = inboxCopy ? await saveRaceCopy({ sender: user, competitionId, extId: inboxCopy.extId, kind: inboxCopy.kind, text: inboxCopy.text, onlyRegIds: onlyTo }) : null;
    const tally = new Map<string, { devices: number; sent: number; failed: number }>();
    const devices = await sql<{ endpoint: string; p256dh: string; auth: string; language: string | null; user_id: string }[]>`
      SELECT s.endpoint, s.p256dh, s.auth, u.language, s.user_id
      FROM push_subscriptions s
      JOIN users u ON u.id = s.user_id
      WHERE s.user_id IN (
        SELECT r.created_by_id FROM competition_registrations r
        WHERE r.competition_id = ${competitionId} AND r.status <> 'cancelled' AND COALESCE(NULLIF(to_jsonb(r)->>'approval', ''), 'approved') = 'approved' AND r.created_by_id IS NOT NULL ${only1}
        UNION
        SELECT u2.id FROM users u2
        JOIN competition_registrations r2 ON lower(u2.email) = lower(r2.registered_by_email)
        WHERE r2.competition_id = ${competitionId} AND r2.status <> 'cancelled' AND COALESCE(NULLIF(to_jsonb(r2)->>'approval', ''), 'approved') = 'approved' ${only2}
      )
    `;

    let sent = 0;
    let failed = 0;
    let removed = 0;
    await Promise.all(
      devices.map(async (d: { endpoint: string; p256dh: string; auth: string; language: string | null; user_id: string }) => {
        const message = build(pauseText(d.language));
        const t = tally.get(d.user_id) || { devices: 0, sent: 0, failed: 0 };
        tally.set(d.user_id, t);
        t.devices += 1;
        try {
          const status = await sendWebPush(d, message, keys);
          if (status >= 200 && status < 300) {
            sent += 1;
            t.sent += 1;
          } else if (status === 404 || status === 410) {
            // the device unsubscribed / the app was removed: forget it
            removed += 1;
            t.failed += 1;
            await sql`DELETE FROM push_subscriptions WHERE endpoint = ${d.endpoint}`;
          } else {
            failed += 1;
            t.failed += 1;
          }
        } catch (e) {
          console.warn("[push] send failed:", e);
          failed += 1;
          t.failed += 1;
        }
      }),
    );
    if (copyId) {
      try {
        await applyPushTally(copyId, tally);
      } catch (e) {
        console.warn("[push] could not save the result of the push for the inbox:", e);
      }
    }
    return json({ paused, devices: devices.length, sent, failed, removed });
  }

  return json({ error: "Not found" }, 404);
}
