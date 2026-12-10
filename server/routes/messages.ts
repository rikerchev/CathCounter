import { sql } from "../db.js";
import { tablesSecured, hasColumn, enableRls } from "../lib/rls.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { absoluteUrl } from "../lib/url.js";
import { ensurePushTables, getVapidKeys, sendWebPush } from "../lib/webPush.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

// v6.061 — the messages inside the app ("Съобщения"): an organizer writes to the participants of a competition or of a
// league, the message waits in the inbox of every participant who has an account (it does not depend on a session, on the
// Competition mode or on a time limit), a push notification is sent to the phones that allowed it, and the organizer sees
// for every recipient what happened with it. Tables are created on first use (nothing to apply by hand):
//   inbox_messages   — the message (scope "competition" | "league", the text, who sent it)
//   inbox_recipients — one row per person: user_id (NULL = no account, cannot receive), push counters, delivered_at, read_at
//
//   GET  /api/messages/inbox?limit=N          the signed-in user's messages + the number of unread ones (marks them delivered)
//   POST /api/messages/read {id} | {all:true} marks messages read
//   GET  /api/messages/recipients?scope&scope_id   who a message to this competition / league would reach (organizer)
//   POST /api/messages/send {scope, scope_id, title?, text, to?[]}   the organizer / admin sends a message
//   GET  /api/messages/sent[?scope&scope_id]  the sent messages with the counts (organizer)
//   GET  /api/messages/sent/<id>              one sent message with the status of every recipient

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 1000;
const MAX_TITLE = 80;
const KEEP_DAYS = 180;

let tablesEnsured: Promise<void> | null = null;
export function ensureInboxTables(): Promise<void> {
  if (!tablesEnsured) {
    tablesEnsured = (async () => {
      // v6.072 — when everything is already in place (the normal case) nothing is run: the ALTER TABLE statements below take a
      // lock on the tables, and a cold instance doing it made the other requests of the inbox wait for the 9 s timeout
      const ready = await Promise.all([tablesSecured(["inbox_messages", "inbox_recipients"]), hasColumn("inbox_messages", "i18n")])
        .then(([a, b]) => a && b)
        .catch(() => false);
      if (ready) return;
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS inbox_messages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          ext_key TEXT UNIQUE,
          sender_id UUID REFERENCES users(id) ON DELETE SET NULL,
          sender_name TEXT,
          scope TEXT NOT NULL,
          scope_id TEXT NOT NULL,
          scope_title TEXT,
          kind TEXT,
          title TEXT,
          body TEXT NOT NULL,
          link TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_inbox_messages_scope ON inbox_messages(scope, scope_id, created_at DESC)`);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_inbox_messages_sender ON inbox_messages(sender_id, created_at DESC)`);
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS inbox_recipients (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          message_id UUID NOT NULL REFERENCES inbox_messages(id) ON DELETE CASCADE,
          user_id UUID REFERENCES users(id) ON DELETE CASCADE,
          name TEXT,
          reason TEXT,
          push_devices INTEGER NOT NULL DEFAULT 0,
          push_sent INTEGER NOT NULL DEFAULT 0,
          push_failed INTEGER NOT NULL DEFAULT 0,
          delivered_at TIMESTAMPTZ,
          read_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_inbox_recipients_user ON inbox_recipients(user_id, created_at DESC)`);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_inbox_recipients_message ON inbox_recipients(message_id)`);
      // v6.070 — a message made of fixed texts (reservations) keeps {k, v} here, so every reader sees it in the language of HIS app
      await sql.unsafe(`ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS i18n TEXT`);
      // v6.071 — Row Level Security like every other table (the app is the owner of the tables and is exempt; it closes the automatic API of Supabase)
      await enableRls(["inbox_messages", "inbox_recipients"], "messages");
    })().catch((e) => {
      tablesEnsured = null;
      throw e;
    });
  }
  return tablesEnsured;
}

/** One person (or team) a message can be addressed to. id: "r:<registration id>" or "m:<league member id>". */
export interface Unit {
  id: string;
  name: string;
  userId: string | null;
}

interface ScopeInfo {
  title: string;
  owners: string[];
  link: string;
}

async function loadScope(scope: string, scopeId: string): Promise<ScopeInfo | null> {
  if (!UUID_RE.test(scopeId)) return null;
  if (scope === "competition") {
    const comps = await sql<{ title: string | null; created_by_id: string | null; water_body_id: string | null }[]>`
      SELECT title, created_by_id, water_body_id FROM competitions WHERE id = ${scopeId}
    `;
    const comp = comps[0];
    if (!comp) return null;
    const owners: string[] = [];
    if (comp.created_by_id) owners.push(comp.created_by_id);
    if (comp.water_body_id) {
      const wbs = await sql<{ created_by_id: string | null }[]>`SELECT created_by_id FROM water_bodies WHERE id = ${comp.water_body_id}`;
      if (wbs[0] && wbs[0].created_by_id && !owners.includes(wbs[0].created_by_id)) owners.push(wbs[0].created_by_id);
    }
    return { title: String(comp.title || "").slice(0, 120), owners, link: "/competitions" };
  }
  if (scope === "league") {
    try {
      const leagues = await sql<{ name: string | null; created_by_id: string | null }[]>`SELECT name, created_by_id FROM leagues WHERE id = ${scopeId}`;
      const league = leagues[0];
      if (!league) return null;
      return { title: String(league.name || "").slice(0, 120), owners: league.created_by_id ? [league.created_by_id] : [], link: "/leagues" };
    } catch {
      return null; // the leagues table does not exist yet: there is no league
    }
  }
  return null;
}

function mayOrganize(user: AuthUser, info: ScopeInfo): boolean {
  return isAdmin(user) || info.owners.includes(user.id);
}

interface RegRow {
  id: string;
  participant_name: string | null;
  created_by_id: string | null;
  registered_by_email: string | null;
}

// The person who receives what is sent to a registration: the account the registration belongs to (created_by_id; the organizer
// can give it to a participant with "assigned user"); when that is the organizer himself (he registered the person), the account whose
// e-mail was recorded with the registration. Nobody else = the person has no account and cannot receive an in-app message.
async function unitsOfRegistrations(regs: RegRow[], exclude: Set<string>): Promise<Unit[]> {
  const emails = Array.from(new Set(regs.filter((r) => (!r.created_by_id || exclude.has(r.created_by_id)) && r.registered_by_email).map((r) => String(r.registered_by_email).toLowerCase())));
  const byEmail = new Map<string, string>();
  if (emails.length > 0) {
    const users = await sql<{ id: string; email: string }[]>`SELECT id, lower(email) AS email FROM users WHERE lower(email) IN ${sql(emails)}`;
    for (const u of users) byEmail.set(u.email, u.id);
  }
  return regs.map((r) => {
    let userId: string | null = null;
    if (r.created_by_id && !exclude.has(r.created_by_id)) userId = r.created_by_id;
    else if (r.registered_by_email) {
      const found = byEmail.get(String(r.registered_by_email).toLowerCase());
      if (found && !exclude.has(found)) userId = found;
    }
    return { id: `r:${r.id}`, name: String(r.participant_name || "").trim() || "—", userId };
  });
}

function dedupe(units: Unit[], byName: boolean): Unit[] {
  const seen = new Set<string>();
  const out: Unit[] = [];
  for (const u of units) {
    const key = u.userId ? `u:${u.userId}` : byName ? `n:${u.name.toLowerCase()}` : `i:${u.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(u);
  }
  return out;
}

export async function unitsFor(scope: string, scopeId: string, exclude: Set<string>): Promise<Unit[]> {
  if (scope === "competition") {
    const regs = await sql<RegRow[]>`
      SELECT id, participant_name, created_by_id, registered_by_email FROM competition_registrations
      WHERE competition_id = ${scopeId} AND status <> 'cancelled' AND COALESCE(NULLIF(to_jsonb(competition_registrations)->>'approval', ''), 'approved') = 'approved' ORDER BY participant_name
    `;
    return dedupe(await unitsOfRegistrations(regs, exclude), false);
  }
  // a league: the participants registered in the competitions of its accepted rounds + the registry of the season
  const rounds = await sql<{ competition_id: string | null }[]>`
    SELECT competition_id FROM league_rounds WHERE league_id = ${scopeId} AND status = 'accepted' AND competition_id IS NOT NULL
  `;
  const compIds = rounds.map((r) => String(r.competition_id || "")).filter((x) => UUID_RE.test(x));
  const regs = compIds.length
    ? await sql<RegRow[]>`
        SELECT id, participant_name, created_by_id, registered_by_email FROM competition_registrations
        WHERE competition_id IN ${sql(compIds)} AND status <> 'cancelled' AND COALESCE(NULLIF(to_jsonb(competition_registrations)->>'approval', ''), 'approved') = 'approved' ORDER BY participant_name
      `
    : [];
  const units = await unitsOfRegistrations(regs, exclude);
  const members = await sql<{ id: string; name: string | null; created_by_id: string | null }[]>`
    SELECT id, name, created_by_id FROM league_members WHERE league_id = ${scopeId} AND COALESCE(status, 'active') <> 'pending' ORDER BY name
  `;
  for (const m of members) {
    units.push({ id: `m:${m.id}`, name: String(m.name || "").trim() || "—", userId: m.created_by_id && !exclude.has(m.created_by_id) ? m.created_by_id : null });
  }
  return dedupe(units, true);
}

export interface CreateResult {
  id: string;
  duplicate: boolean;
  total: number;
  deliverable: number;
  no_account: number;
  push_devices: number;
  push_sent: number;
  push_failed: number;
}

interface CreateInput {
  senderId: string | null;
  senderName: string;
  scope: string;
  scopeId: string;
  scopeTitle: string;
  kind: string;
  title: string;
  body: string;
  link: string;
  units: Unit[];
  extKey?: string;
  push: boolean;
  /** v6.070 — the message as a fixed text: { k: key of the text, v: values, hint?: the line "confirm or decline" follows } (the body stays as the text in the language of the recipient's account, for push / e-mail) */
  i18n?: { k: string; v: Record<string, string>; hint?: boolean };
}

async function pushTo(messageId: string, userIds: string[], note: { title: string; body: string }): Promise<{ devices: number; sent: number; failed: number }> {
  const total = { devices: 0, sent: 0, failed: 0 };
  if (userIds.length === 0) return total;
  await ensurePushTables();
  const keys = await getVapidKeys();
  const devices = await sql<{ endpoint: string; p256dh: string; auth: string; user_id: string }[]>`
    SELECT endpoint, p256dh, auth, user_id FROM push_subscriptions WHERE user_id IN ${sql(userIds)}
  `;
  const tally = new Map<string, { devices: number; sent: number; failed: number }>();
  const message = { kind: "message", title: note.title, body: note.body, tag: `catchcount-msg-${messageId}`, url: "/messages" };
  for (let i = 0; i < devices.length; i += 20) {
    await Promise.all(
      devices.slice(i, i + 20).map(async (d) => {
        const t = tally.get(d.user_id) || { devices: 0, sent: 0, failed: 0 };
        tally.set(d.user_id, t);
        t.devices += 1;
        try {
          const status = await sendWebPush(d, message, keys);
          if (status >= 200 && status < 300) t.sent += 1;
          else {
            t.failed += 1;
            if (status === 404 || status === 410) await sql`DELETE FROM push_subscriptions WHERE endpoint = ${d.endpoint}`;
          }
        } catch (e) {
          console.warn("[messages] push failed:", e);
          t.failed += 1;
        }
      }),
    );
  }
  await applyPushTally(messageId, tally);
  for (const t of tally.values()) {
    total.devices += t.devices;
    total.sent += t.sent;
    total.failed += t.failed;
  }
  return total;
}

/** Adds the result of sending push notifications for a message to the rows of its recipients (additive: a message can be re-sent). */
export async function applyPushTally(messageId: string, tally: Map<string, { devices: number; sent: number; failed: number }>): Promise<void> {
  for (const [userId, t] of tally) {
    if (t.devices <= 0) continue;
    await sql`
      UPDATE inbox_recipients SET push_devices = push_devices + ${t.devices}, push_sent = push_sent + ${t.sent}, push_failed = push_failed + ${t.failed}
      WHERE message_id = ${messageId} AND user_id = ${userId}
    `;
  }
}

export async function createMessage(o: CreateInput): Promise<CreateResult> {
  await ensureInboxTables();
  await sql.unsafe(`DELETE FROM inbox_messages WHERE created_at < now() - interval '${KEEP_DAYS} days'`);
  const inserted = await sql<{ id: string }[]>`
    INSERT INTO inbox_messages (ext_key, sender_id, sender_name, scope, scope_id, scope_title, kind, title, body, link, i18n)
    VALUES (${o.extKey || null}, ${o.senderId}, ${o.senderName}, ${o.scope}, ${o.scopeId}, ${o.scopeTitle}, ${o.kind}, ${o.title}, ${o.body}, ${o.link}, ${o.i18n ? JSON.stringify(o.i18n) : null})
    ON CONFLICT (ext_key) DO NOTHING RETURNING id
  `;
  if (!inserted[0]) {
    const old = await sql<{ id: string }[]>`SELECT id FROM inbox_messages WHERE ext_key = ${o.extKey || ""}`;
    return { id: old[0] ? old[0].id : "", duplicate: true, total: 0, deliverable: 0, no_account: 0, push_devices: 0, push_sent: 0, push_failed: 0 };
  }
  const id = inserted[0].id;
  const rows: { message_id: string; user_id: string | null; name: string; reason: string | null }[] = [];
  const seenUsers = new Set<string>();
  for (const u of o.units) {
    if (u.userId) {
      if (seenUsers.has(u.userId)) continue;
      seenUsers.add(u.userId);
    }
    rows.push({ message_id: id, user_id: u.userId, name: u.name.slice(0, 120), reason: u.userId ? null : "no_account" });
  }
  for (let i = 0; i < rows.length; i += 100) {
    await sql`INSERT INTO inbox_recipients ${sql(rows.slice(i, i + 100), "message_id", "user_id", "name", "reason")}`;
  }
  const userIds = Array.from(seenUsers);
  let pushed = { devices: 0, sent: 0, failed: 0 };
  if (o.push && userIds.length > 0) {
    try {
      pushed = await pushTo(id, userIds, { title: o.scopeTitle || "CatchCount", body: (o.title ? `${o.title}: ` : "") + o.body.slice(0, 280) });
    } catch (e) {
      console.warn("[messages] push step failed:", e);
    }
  }
  return {
    id,
    duplicate: false,
    total: rows.length,
    deliverable: userIds.length,
    no_account: rows.length - userIds.length,
    push_devices: pushed.devices,
    push_sent: pushed.sent,
    push_failed: pushed.failed,
  };
}

/**
 * v6.061 — a copy in the inbox of the participants of what the organizer sends from the live screen (the general message / a private
 * message of a competition, routes/push.ts "competition-message"): the pop-up of the Competition mode stays as it was, but the message
 * no longer disappears with the session and the organizer sees who received and read it. Never throws (the push must not fail because of it).
 */
export async function saveRaceCopy(o: { sender: AuthUser; competitionId: string; extId: string; kind: "notice" | "private"; text: string; onlyRegIds: string[] | null }): Promise<string | null> {
  try {
    if (!UUID_RE.test(o.competitionId)) return null;
    const info = await loadScope("competition", o.competitionId);
    if (!info) return null;
    const exclude = new Set<string>([...info.owners, o.sender.id]);
    let units = await unitsFor("competition", o.competitionId, exclude);
    if (o.onlyRegIds) {
      const want = new Set(o.onlyRegIds.filter((x) => UUID_RE.test(x)).map((x) => `r:${x}`));
      units = units.filter((u) => want.has(u.id));
    }
    if (units.length === 0) return null;
    const res = await createMessage({
      senderId: o.sender.id,
      senderName: String(o.sender.full_name || "").slice(0, 120),
      scope: "competition",
      scopeId: o.competitionId,
      scopeTitle: info.title,
      kind: o.kind,
      title: "",
      body: o.text.slice(0, MAX_TEXT),
      link: info.link,
      units,
      extKey: `race:${o.competitionId}:${o.extId}`,
      push: false,
    });
    return res.id || null;
  } catch (e) {
    console.warn("[messages] could not save the copy of a live message:", e);
    return null;
  }
}

function clampInt(raw: string | null, def: number, min: number, max: number): number {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : def;
}

// the counters of a sent message (built on every call: a fragment of the live client, never kept at module level)
const counts = () => sql`
  count(r.id)::int AS total,
  count(r.id) FILTER (WHERE r.user_id IS NULL)::int AS no_account,
  count(r.id) FILTER (WHERE r.delivered_at IS NOT NULL)::int AS delivered,
  count(r.id) FILTER (WHERE r.read_at IS NOT NULL)::int AS read,
  count(r.id) FILTER (WHERE r.push_sent > 0)::int AS push_ok,
  count(r.id) FILTER (WHERE r.user_id IS NOT NULL AND r.push_devices = 0)::int AS push_none
`;

export async function handleMessagesRoute(req: Request, path: string[], user: AuthUser | null): Promise<Response> {
  if (!user) return json({ error: "Not authenticated" }, 401);
  const action = path[0];
  const url = absoluteUrl(req);
  const q = url.searchParams;

  await ensureInboxTables();

  if (action === "inbox" && req.method === "GET") {
    const limit = clampInt(q.get("limit"), 20, 1, 100);
    const rows = await sql<{ id: string; delivered_at: string | null; read_at: string | null }[]>`
      SELECT r.id, r.delivered_at, r.read_at, m.id AS message_id, m.kind, m.title, m.body, m.i18n, m.scope, m.scope_id, m.scope_title, m.link, m.sender_name, m.created_at
      FROM inbox_recipients r JOIN inbox_messages m ON m.id = r.message_id
      WHERE r.user_id = ${user.id} ORDER BY m.created_at DESC LIMIT ${limit}
    `;
    // v6.068 — a message about a changed reservation (scope_id = the reservation) carries the state of the answer, so that the inbox can show
    // "Потвърждавам" / "Отказвам резервацията" (only under the newest message of a reservation, only for the person who reserved)
    const items: Record<string, unknown>[] = rows.map((r) => ({ ...r }));
    try {
      const resIds = [...new Set(rows.filter((r: any) => r.scope === "reservation" && r.kind === "reservation" && UUID_RE.test(String(r.scope_id || ""))).map((r: any) => String(r.scope_id)))];
      if (resIds.length > 0) {
        const st = await sql<{ id: string; status: string | null; change_status: string | null }[]>`
          SELECT id, status, change_status FROM sector_reservations WHERE id IN ${sql(resIds)} AND created_by_id = ${user.id}
        `;
        const byRes = new Map(st.map((x) => [x.id, x]));
        const seen = new Set<string>();
        for (const it of items as any[]) {
          if (it.scope !== "reservation" || it.kind !== "reservation") continue;
          const x = byRes.get(String(it.scope_id));
          if (!x || seen.has(x.id)) continue;
          seen.add(x.id);
          let state = "";
          if (x.status === "cancelled") state = x.change_status === "declined" ? "declined" : "";
          else if (x.change_status === "pending" || x.change_status === "confirmed") state = x.change_status;
          if (state) it.action = { type: "reservation", reservation_id: x.id, state };
        }
      }
    } catch {
      // the answer column does not exist yet (no change was ever made): no buttons
    }
    const counts = await sql<{ unread: number }[]>`SELECT count(*)::int AS unread FROM inbox_recipients WHERE user_id = ${user.id} AND read_at IS NULL`;
    const fresh = rows.filter((r) => !r.delivered_at).map((r) => r.id);
    if (fresh.length > 0) await sql`UPDATE inbox_recipients SET delivered_at = now() WHERE user_id = ${user.id} AND delivered_at IS NULL AND id IN ${sql(fresh)}`;
    return json({ items, unread: counts[0] ? counts[0].unread : 0 });
  }

  if (action === "read" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    if (body && body.all === true) {
      await sql`UPDATE inbox_recipients SET read_at = COALESCE(read_at, now()), delivered_at = COALESCE(delivered_at, now()) WHERE user_id = ${user.id} AND read_at IS NULL`;
      return json({ ok: true });
    }
    const id = body && typeof body.id === "string" ? body.id : "";
    if (!UUID_RE.test(id)) return json({ error: "Invalid id" }, 400);
    await sql`UPDATE inbox_recipients SET read_at = COALESCE(read_at, now()), delivered_at = COALESCE(delivered_at, now()) WHERE user_id = ${user.id} AND id = ${id}`;
    return json({ ok: true });
  }

  if (action === "recipients" && req.method === "GET") {
    const scope = q.get("scope") || "";
    const scopeId = q.get("scope_id") || "";
    const info = await loadScope(scope, scopeId);
    if (!info) return json({ error: "Not found" }, 404);
    if (!mayOrganize(user, info)) return json({ error: "Forbidden" }, 403);
    const units = await unitsFor(scope, scopeId, new Set([...info.owners, user.id]));
    return json({ title: info.title, units: units.map((u) => ({ id: u.id, name: u.name, can: !!u.userId })) });
  }

  if (action === "send" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const scope = typeof body.scope === "string" ? body.scope : "";
    const scopeId = typeof body.scope_id === "string" ? body.scope_id : "";
    const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
    const title = typeof body.title === "string" ? body.title.trim().slice(0, MAX_TITLE) : "";
    if (!text) return json({ error: "text is required" }, 400);
    const info = await loadScope(scope, scopeId);
    if (!info) return json({ error: "Not found" }, 404);
    if (!mayOrganize(user, info)) return json({ error: "Forbidden" }, 403);
    const exclude = new Set<string>([...info.owners, user.id]);
    let units = await unitsFor(scope, scopeId, exclude);
    if (Array.isArray(body.to) && body.to.length > 0) {
      const want = new Set(body.to.map((x: unknown) => String(x)));
      units = units.filter((u) => want.has(u.id));
    }
    if (units.length === 0) return json({ error: "No recipients" }, 400);
    const result = await createMessage({
      senderId: user.id,
      senderName: String(user.full_name || "").slice(0, 120),
      scope,
      scopeId,
      scopeTitle: info.title,
      kind: "message",
      title,
      body: text,
      link: info.link,
      units,
      push: true,
    });
    return json(result);
  }

  if (action === "sent" && req.method === "GET") {
    if (path[1]) {
      const id = path[1];
      if (!UUID_RE.test(id)) return json({ error: "Invalid id" }, 400);
      const msgs = await sql<{ id: string; sender_id: string | null; scope: string; scope_id: string; kind: string | null; title: string | null; body: string; i18n: string | null; scope_title: string | null; sender_name: string | null; created_at: string }[]>`SELECT id, sender_id, scope, scope_id, kind, title, body, i18n, scope_title, sender_name, created_at FROM inbox_messages WHERE id = ${id}`;
      const msg = msgs[0];
      if (!msg) return json({ error: "Not found" }, 404);
      if (msg.sender_id !== user.id) {
        const info = await loadScope(msg.scope, msg.scope_id);
        if (!info || !mayOrganize(user, info)) return json({ error: "Forbidden" }, 403);
      }
      const recipients = await sql`
        SELECT name, (user_id IS NOT NULL) AS has_account, push_devices, push_sent, push_failed, delivered_at, read_at
        FROM inbox_recipients WHERE message_id = ${id} ORDER BY (read_at IS NOT NULL), (delivered_at IS NOT NULL), name
      `;
      const { sender_id: _sender, ...message } = msg;
      return json({ message, recipients });
    }
    const scope = q.get("scope") || "";
    const scopeId = q.get("scope_id") || "";
    if (scope && scopeId) {
      const info = await loadScope(scope, scopeId);
      if (!info) return json({ error: "Not found" }, 404);
      if (!mayOrganize(user, info)) return json({ error: "Forbidden" }, 403);
      const items = await sql`
        SELECT m.id, m.kind, m.title, m.body, m.i18n, m.scope, m.scope_id, m.scope_title, m.sender_name, m.created_at, ${counts()}
        FROM inbox_messages m LEFT JOIN inbox_recipients r ON r.message_id = m.id
        WHERE m.scope = ${scope} AND m.scope_id = ${scopeId} GROUP BY m.id ORDER BY m.created_at DESC LIMIT 50
      `;
      return json({ items });
    }
    const items = await sql`
      SELECT m.id, m.kind, m.title, m.body, m.i18n, m.scope, m.scope_id, m.scope_title, m.sender_name, m.created_at, ${counts()}
      FROM inbox_messages m LEFT JOIN inbox_recipients r ON r.message_id = m.id
      WHERE m.sender_id = ${user.id} GROUP BY m.id ORDER BY m.created_at DESC LIMIT 50
    `;
    return json({ items });
  }

  return json({ error: "Not found" }, 404);
}
