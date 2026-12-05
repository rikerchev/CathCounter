import { sql } from "../db.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { ensureNotifyColumn } from "../lib/competitionNotify.js";
import { ensurePushTables, getVapidKeys, sendWebPush } from "../lib/webPush.js";
import { pauseText } from "../lib/pushText.js";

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

  if (!user) return json({ error: "Not authenticated" }, 401);

  if (action === "subscribe" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    const p256dh = body.keys && typeof body.keys.p256dh === "string" ? body.keys.p256dh : "";
    const auth = body.keys && typeof body.keys.auth === "string" ? body.keys.auth : "";
    if (!/^https:\/\//i.test(endpoint) || endpoint.length > 2000 || !p256dh || !auth) return json({ error: "Invalid subscription" }, 400);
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

  if ((action === "competition-pause" || action === "competition-message") && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const competitionId = typeof body.competition_id === "string" ? body.competition_id : "";
    if (!competitionId) return json({ error: "competition_id is required" }, 400);

    const comps = await sql<{ id: string; title: string | null; created_by_id: string | null; water_body_id: string | null; race_pause: string | null; race_notice?: string | null }[]>`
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
    if (action === "competition-pause") {
      const state = parseRacePause(comp.race_pause);
      paused = state.paused;
      build = (text) =>
        state.paused
          ? { kind: "pause", title: text.pauseTitle, body: state.reason ? `${state.reason} — ${text.pauseBody}` : text.pauseBody, tag: "catchcount-comp-pause", competitionId, url: "/active-session" }
          : { kind: "resume", title: text.resumeTitle, body: text.resumeBody, tag: "catchcount-comp-pause", competitionId, url: "/active-session" };
    } else {
      const notice = parseRaceNotice(comp.race_notice);
      if (!notice) return json({ error: "No message" }, 400);
      build = (text) => ({ kind: "notice", title: notice.kind === "times" ? text.timesTitle : text.noticeTitle, body: notice.text, tag: `catchcount-comp-notice-${notice.id}`, competitionId, url: "/active-session" });
    }

    await ensurePushTables();
    await ensureNotifyColumn(); // users.language
    const keys = await getVapidKeys();

    // the devices of the people registered in the competition (their own registration, or one made for them)
    const devices = await sql<{ endpoint: string; p256dh: string; auth: string; language: string | null }[]>`
      SELECT s.endpoint, s.p256dh, s.auth, u.language
      FROM push_subscriptions s
      JOIN users u ON u.id = s.user_id
      WHERE s.user_id IN (
        SELECT r.created_by_id FROM competition_registrations r
        WHERE r.competition_id = ${competitionId} AND r.status <> 'cancelled' AND r.created_by_id IS NOT NULL
        UNION
        SELECT u2.id FROM users u2
        JOIN competition_registrations r2 ON lower(u2.email) = lower(r2.registered_by_email)
        WHERE r2.competition_id = ${competitionId} AND r2.status <> 'cancelled'
      )
    `;

    let sent = 0;
    let failed = 0;
    let removed = 0;
    await Promise.all(
      devices.map(async (d: { endpoint: string; p256dh: string; auth: string; language: string | null }) => {
        const message = build(pauseText(d.language));
        try {
          const status = await sendWebPush(d, message, keys);
          if (status >= 200 && status < 300) sent += 1;
          else if (status === 404 || status === 410) {
            // the device unsubscribed / the app was removed: forget it
            removed += 1;
            await sql`DELETE FROM push_subscriptions WHERE endpoint = ${d.endpoint}`;
          } else failed += 1;
        } catch (e) {
          console.warn("[push] send failed:", e);
          failed += 1;
        }
      }),
    );
    return json({ paused, devices: devices.length, sent, failed, removed });
  }

  return json({ error: "Not found" }, 404);
}
