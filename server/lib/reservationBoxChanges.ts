import { waitUntil } from "@vercel/functions";
import { sql } from "../db.js";
import { sendEmail } from "./email.js";
import { escapeHtml } from "./competitionMailText.js";
import { addColumns } from "./columns.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { createMessage } from "../routes/messages.js";
import { changeText, fillText } from "./reservationChangeText.js";
import { stringifyPrepay } from "./prepay.js"; // v6.124
import { prepayColumnsReady } from "./reservationExpiry.js"; // v6.124

// v6.063 — the owner of a water changes the boxes that can be reserved (adds, renames, moves on the map, removes them)
// at any time. This function saves the period, brings the reservations in line and tells the people who reserved an
// edited box (in-app inbox + push + e-mail):
//   - a box that is RENAMED: its reservations get the new label and the person is told;
//   - a box that is REMOVED while it is reserved for today or later: the owner gave every such reservation either a new free
//     box for the same day (`reassign` -> to: "<label>") or cancelled it (to: null); the person is told;
//   - a box that is MOVED on the map of the water (more than 8 m): the people who reserved it for today or later are told.
// Past reservations are history and stay as they are. Only reservations are touched (competitions are not).

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MOVE_THRESHOLD_M = 8;

export const normLabel = (s: unknown): string => String(s ?? "").replace(/\s+/g, "").toLowerCase();

export interface Pin { label: string; lat: number; lng: number }

/** The pins of a v2 (real map) box_map; anything else (v1 picture, empty, malformed) has no geographic pins. */
export function parseGeoPins(raw: unknown): Pin[] {
  if (!raw) return [];
  try {
    const m = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!m || typeof m !== "object" || (m as { v?: number }).v !== 2 || !Array.isArray((m as { pins?: unknown }).pins)) return [];
    const out: Pin[] = [];
    const seen = new Set<string>();
    for (const p of (m as { pins: unknown[] }).pins) {
      if (!p || typeof p !== "object") continue;
      const q = p as { label?: unknown; lat?: unknown; lng?: unknown };
      const label = String(q.label ?? "").trim();
      const lat = Number(q.lat);
      const lng = Number(q.lng);
      if (!label || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      const k = normLabel(label);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ label, lat, lng });
    }
    return out;
  } catch {
    return [];
  }
}

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Pins present in both maps whose place changed by more than the threshold: normLabel -> label. */
export function movedPins(oldPins: Pin[], newPins: Pin[], thresholdM = MOVE_THRESHOLD_M): Map<string, string> {
  const before = new Map(oldPins.map((p) => [normLabel(p.label), p]));
  const out = new Map<string, string>();
  for (const p of newPins) {
    const k = normLabel(p.label);
    const o = before.get(k);
    if (o && distanceM(o, p) > thresholdM) out.set(k, p.label);
  }
  return out;
}

interface Group { name: string; boxes: string[] }

function parseGroups(json: unknown): Group[] {
  if (!json) return [];
  try {
    const parsed = typeof json === "string" ? JSON.parse(json) : json;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && typeof s === "object")
      .map((s) => ({
        name: String((s as { name?: unknown }).name ?? ""),
        boxes: Array.isArray((s as { boxes?: unknown }).boxes) ? ((s as { boxes: unknown[] }).boxes).map((b) => String(b ?? "")) : [],
      }))
      .filter((s) => s.name.trim() && s.boxes.length > 0);
  } catch {
    return [];
  }
}

/** Every box label of a period — the same rule as src/lib/sectorLabels.js boxLabelsFor(). */
export function labelsOfAvailability(a: { sectors_config?: unknown; box_labels?: unknown; total_sectors?: unknown }): string[] {
  const groups = parseGroups(a.sectors_config);
  if (groups.length > 0) return groups.flatMap((g) => g.boxes.map((b) => (g.name ? `${g.name}-${b}` : b)));
  if (a.box_labels) {
    try {
      const arr = typeof a.box_labels === "string" ? JSON.parse(a.box_labels) : a.box_labels;
      if (Array.isArray(arr) && arr.length > 0) return arr.map((x) => String(x ?? "").trim());
    } catch {
      /* fall through to the count */
    }
  }
  const count = Math.max(0, Number(a.total_sectors) || 0);
  return Array.from({ length: count }, (_, i) => String(i + 1));
}

export interface PlanReservation {
  id: string;
  date: string;
  sector_number: string;
  created_by_id: string | null;
  reserved_by_name: string | null;
}

export interface Change {
  id: string;
  userId: string | null;
  name: string;
  type: "renamed" | "moved" | "reassigned" | "cancelled" | "edited";
  from: string;
  to: string;
  date: string;
  /** only `edited`: the day of the reservation before the change */
  oldDate?: string;
}

export interface Update {
  id: string;
  sector_number?: string;
  cancel?: boolean;
}

export interface PlanResult {
  ok: boolean;
  error?: string;
  detail?: unknown;
  updates: Update[];
  changes: Change[];
  unresolved: { id: string; date: string; label: string; name: string }[];
  /** the label every reservation of the period has afterwards (cancelled ones are absent) */
  finalLabel: Map<string, string>;
}

/**
 * Pure planning of what happens to the reservations of ONE period when its boxes change.
 *  newLabels  the boxes of the period after the change
 *  renames    [{from, to}]  boxes that keep their place but get another label
 *  reassign   [{reservation_id, to}]  for reservations whose box is removed (to: null = cancel the reservation)
 */
export function planReservationChanges(input: {
  today: string;
  newLabels: string[];
  renames: { from: string; to: string }[];
  reassign: { reservation_id: string; to: string | null }[];
  reservations: PlanReservation[];
}): PlanResult {
  const res: PlanResult = { ok: true, updates: [], changes: [], unresolved: [], finalLabel: new Map() };
  const newSet = new Set(input.newLabels);
  const renameMap = new Map<string, string>();
  for (const r of input.renames || []) {
    if (!r || typeof r.from !== "string" || typeof r.to !== "string") continue;
    if (r.from === r.to) continue;
    if (!newSet.has(r.to)) return { ...res, ok: false, error: "rename_target_missing", detail: r.to };
    renameMap.set(r.from, r.to);
  }
  const reassignMap = new Map<string, string | null>();
  for (const a of input.reassign || []) {
    if (a && typeof a.reservation_id === "string") reassignMap.set(a.reservation_id, a.to === null || a.to === undefined ? null : String(a.to));
  }

  const occupied = new Map<string, Set<string>>();
  const occupy = (date: string, label: string) => {
    let s = occupied.get(date);
    if (!s) occupied.set(date, (s = new Set()));
    s.add(label);
  };
  const pending: PlanReservation[] = [];

  for (const r of input.reservations) {
    const cur = String(r.sector_number);
    const after = renameMap.has(cur) ? (renameMap.get(cur) as string) : cur;
    if (newSet.has(after)) {
      res.finalLabel.set(r.id, after);
      occupy(r.date, after);
      if (after !== cur) {
        res.updates.push({ id: r.id, sector_number: after });
        if (r.date >= input.today) res.changes.push({ id: r.id, userId: r.created_by_id, name: r.reserved_by_name || "", type: "renamed", from: cur, to: after, date: r.date });
      }
    } else if (r.date < input.today) {
      // history: the reservation of a past day keeps its old label
      res.finalLabel.set(r.id, cur);
    } else {
      pending.push(r);
    }
  }

  for (const r of pending) {
    const cur = String(r.sector_number);
    if (!reassignMap.has(r.id)) {
      res.unresolved.push({ id: r.id, date: r.date, label: cur, name: r.reserved_by_name || "" });
      continue;
    }
    const to = reassignMap.get(r.id) as string | null;
    if (to === null) {
      res.updates.push({ id: r.id, cancel: true });
      res.changes.push({ id: r.id, userId: r.created_by_id, name: r.reserved_by_name || "", type: "cancelled", from: cur, to: "", date: r.date });
      continue;
    }
    if (!newSet.has(to) || (occupied.get(r.date) && (occupied.get(r.date) as Set<string>).has(to))) {
      return { ...res, ok: false, error: "target_taken", detail: { id: r.id, to } };
    }
    occupy(r.date, to);
    res.finalLabel.set(r.id, to);
    res.updates.push({ id: r.id, sector_number: to });
    res.changes.push({ id: r.id, userId: r.created_by_id, name: r.reserved_by_name || "", type: "reassigned", from: cur, to, date: r.date });
  }

  if (res.unresolved.length > 0) return { ...res, ok: false, error: "unresolved" };
  return res;
}

/** Reservations (today or later) of the boxes that were moved on the map and are not already told about something else. */
export function planMoves(input: {
  today: string;
  moved: Map<string, string>;
  reservations: (PlanReservation & { label: string })[];
  skipIds: Set<string>;
}): Change[] {
  const out: Change[] = [];
  if (input.moved.size === 0) return out;
  for (const r of input.reservations) {
    if (input.skipIds.has(r.id) || r.date < input.today) continue;
    if (!input.moved.has(normLabel(r.label))) continue;
    out.push({ id: r.id, userId: r.created_by_id, name: r.reserved_by_name || "", type: "moved", from: r.label, to: r.label, date: r.date });
  }
  return out;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || "");
}

// v6.082 — five ALTER TABLE statements ran on EVERY call (each one locks the table even when the column exists); now once per instance and
// only for columns that are really missing (lib/columns.ts)
let periodColumnsReady = false;
async function ensureColumns(): Promise<void> {
  if (periodColumnsReady) return;
  const a = await addColumns("water_bodies", [{ name: "box_map", type: "TEXT" }, { name: "default_sectors_config", type: "TEXT" }], "save-reservation-period");
  const b = await addColumns("sector_availabilities", [{ name: "sectors_config", type: "TEXT" }, { name: "box_labels", type: "TEXT" }, { name: "working_hours", type: "TEXT" }], "save-reservation-period");
  periodColumnsReady = a && b;
}

interface Body {
  availability_id?: string;
  water_body_id?: string;
  today?: string;
  patch?: {
    date?: string;
    end_date?: string;
    total_sectors?: number;
    fee_per_person?: number;
    sectors_config?: string;
    box_labels?: string;
    working_hours?: string;
    prepay_config?: string;
  };
  box_map?: string | null;
  default_sectors_config?: string | null;
  default_prepay_config?: string | null;
  renames?: { from: string; to: string }[];
  reassign?: { reservation_id: string; to: string | null }[];
}

export async function handleSaveReservationPeriod(req: Request, user: AuthUser | null): Promise<Response> {
  try {
    if (!user) return json({ error: "Unauthorized" }, 401);
    const body = ((await req.json().catch(() => ({}))) || {}) as Body;
    const today = typeof body.today === "string" && DATE_RE.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
    await ensureColumns();

    let avail: Record<string, unknown> | null = null;
    if (body.availability_id) {
      const rows = await sql`SELECT * FROM sector_availabilities WHERE id = ${body.availability_id}`;
      if (!rows.length) return json({ error: "Period not found" }, 404);
      avail = rows[0] as Record<string, unknown>;
    }
    const wbId = String(avail ? avail.water_body_id : body.water_body_id || "");
    if (!wbId) return json({ error: "Missing water body" }, 400);
    const wbRows = await sql`SELECT * FROM water_bodies WHERE id = ${wbId}`;
    if (!wbRows.length) return json({ error: "Water body not found" }, 404);
    const wb = wbRows[0] as Record<string, unknown>;
    const allowed = isAdmin(user) || wb.created_by_id === user.id || (avail && avail.created_by_id === user.id);
    if (!allowed) return json({ error: "Forbidden" }, 403);

    const patch = body.patch;
    if (avail && !patch) return json({ error: "Missing patch" }, 400);

    // ---- the period and its reservations
    let plan: PlanResult | null = null;
    let periodReservations: PlanReservation[] = [];
    if (avail && patch) {
      const date = String(patch.date || "");
      const endDate = String(patch.end_date || patch.date || "");
      if (!DATE_RE.test(date) || !DATE_RE.test(endDate) || endDate < date) return json({ error: "invalid_dates" }, 400);
      const total = Math.floor(Number(patch.total_sectors));
      if (!Number.isFinite(total) || total < 1) return json({ error: "need_one_box" }, 400);
      const sectorsConfig = String(patch.sectors_config ?? "").slice(0, 60000);
      const boxLabels = String(patch.box_labels ?? "").slice(0, 60000);
      const newLabels = labelsOfAvailability({ sectors_config: sectorsConfig, box_labels: boxLabels, total_sectors: total });
      if (new Set(newLabels.map(normLabel)).size !== newLabels.length) return json({ error: "duplicate_labels" }, 400);

      const rrows = await sql<{ id: string; date: string; sector_number: unknown; created_by_id: string | null; reserved_by_name: string | null }[]>`
        SELECT id, date, sector_number, created_by_id, reserved_by_name FROM sector_reservations
        WHERE availability_id = ${String(avail.id)} AND status = 'active'
      `;
      periodReservations = rrows.map((r) => ({ id: r.id, date: String(r.date), sector_number: String(r.sector_number), created_by_id: r.created_by_id, reserved_by_name: r.reserved_by_name }));
      const outside = periodReservations.filter((r) => r.date < date || r.date > endDate);
      if (outside.length > 0) return json({ error: "outside_dates", dates: [...new Set(outside.map((r) => r.date))] }, 409);

      plan = planReservationChanges({
        today,
        newLabels,
        renames: Array.isArray(body.renames) ? body.renames : [],
        reassign: Array.isArray(body.reassign) ? body.reassign : [],
        reservations: periodReservations,
      });
      if (!plan.ok) {
        return json({ error: plan.error || "plan_failed", detail: plan.detail ?? null, unresolved: plan.unresolved }, plan.error === "unresolved" ? 409 : 400);
      }
    }

    // ---- boxes moved on the map of the water
    const mapProvided = body.box_map !== undefined && body.box_map !== null;
    const newMap = mapProvided ? String(body.box_map).slice(0, 400000) : "";
    const moved = mapProvided ? movedPins(parseGeoPins(wb.box_map), parseGeoPins(newMap)) : new Map<string, string>();
    let moveChanges: Change[] = [];
    if (moved.size > 0) {
      const wrows = await sql<{ id: string; date: string; sector_number: unknown; availability_id: string | null; created_by_id: string | null; reserved_by_name: string | null }[]>`
        SELECT id, date, sector_number, availability_id, created_by_id, reserved_by_name FROM sector_reservations
        WHERE water_body_id = ${wbId} AND status = 'active' AND date >= ${today}
      `;
      const cancelledIds = new Set((plan ? plan.updates : []).filter((u) => u.cancel).map((u) => u.id));
      const told = new Set((plan ? plan.changes : []).map((c) => c.id));
      moveChanges = planMoves({
        today,
        moved,
        skipIds: new Set([...cancelledIds, ...told]),
        reservations: wrows.map((r) => ({
          id: r.id,
          date: String(r.date),
          sector_number: String(r.sector_number),
          created_by_id: r.created_by_id,
          reserved_by_name: r.reserved_by_name,
          label: plan && plan.finalLabel.has(r.id) ? (plan.finalLabel.get(r.id) as string) : String(r.sector_number),
        })),
      });
    }

    // v6.124 - the rule of the prepayment (only when its columns exist: the migration v6.124 was applied)
    const prepayOk = await prepayColumnsReady();
    const prepayPatch = prepayOk && patch && typeof patch.prepay_config === "string" ? stringifyPrepay(patch.prepay_config) : null;
    const prepayDefault = prepayOk && typeof body.default_prepay_config === "string" ? stringifyPrepay(body.default_prepay_config) : null;

    // ---- save, all or nothing
    await sql.begin(async (tx) => {
      if (avail && patch && plan) {
        const total = Math.floor(Number(patch.total_sectors));
        await tx`
          UPDATE sector_availabilities SET
            date = ${String(patch.date)}, end_date = ${String(patch.end_date || patch.date)}, total_sectors = ${total},
            fee_per_person = ${Number(patch.fee_per_person) || 0},
            sectors_config = ${String(patch.sectors_config ?? "")}, box_labels = ${String(patch.box_labels ?? "")},
            working_hours = ${String(patch.working_hours ?? "")}, updated_at = now()
          WHERE id = ${String(avail.id)}
        `;
        if (prepayPatch !== null) await tx`UPDATE sector_availabilities SET prepay_config = ${prepayPatch} WHERE id = ${String(avail.id)}`;
        for (const u of plan.updates) {
          if (u.cancel) await tx`UPDATE sector_reservations SET status = 'cancelled', updated_at = now() WHERE id = ${u.id}`;
          else if (u.sector_number !== undefined) await tx`UPDATE sector_reservations SET sector_number = ${u.sector_number}, updated_at = now() WHERE id = ${u.id}`;
        }
      }
      if (mapProvided) await tx`UPDATE water_bodies SET box_map = ${newMap}, updated_at = now() WHERE id = ${wbId}`;
      if (prepayDefault !== null) await tx`UPDATE water_bodies SET default_prepay_config = ${prepayDefault} WHERE id = ${wbId}`;
      if (typeof body.default_sectors_config === "string") {
        await tx`UPDATE water_bodies SET default_sectors_config = ${body.default_sectors_config.slice(0, 60000)}, updated_at = now() WHERE id = ${wbId}`;
      }
    });

    // ---- tell the people (after the save; never fails the request)
    const changes = [...(plan ? plan.changes : []), ...moveChanges].filter((c) => c.userId && c.userId !== user.id);
    const people = new Set(changes.map((c) => c.userId as string));
    if (changes.length > 0) {
      waitUntil(notifyPeople(changes, user, String(wb.name || ""), wbId, String(avail ? avail.id : wbId)));
    }
    const count = (t: Change["type"]) => [...(plan ? plan.changes : []), ...moveChanges].filter((c) => c.type === t).length;
    return json({
      ok: true,
      notified: people.size,
      // v6.124 - false when the owner asked for a rule of prepayment but the columns are not there yet (the migration v6.124)
      prepay_saved: prepayOk,
      renamed: plan ? plan.updates.filter((u) => u.sector_number !== undefined).length - count("reassigned") : 0,
      reassigned: count("reassigned"),
      cancelled: count("cancelled"),
      moved: count("moved"),
    });
  } catch (e) {
    console.error("[save-reservation-period]", e);
    return json({ error: (e as Error).message }, 500);
  }
}

let changeColumnsReady: Promise<void> | null = null;
/** v6.068 — the state of the answer of the person who reserved: pending | confirmed | declined (null = no change was made). */
export function ensureChangeColumns(): Promise<void> {
  if (!changeColumnsReady) {
    changeColumnsReady = (async () => {
      // v6.082 — only the missing columns, without waiting for the lock of the table (lib/columns.ts)
      const ok = await addColumns("sector_reservations", [{ name: "change_status", type: "TEXT" }, { name: "change_at", type: "TIMESTAMPTZ" }], "reservationBoxChanges");
      if (!ok) throw new Error("the columns of sector_reservations could not be added");
    })().catch((e) => {
      changeColumnsReady = null;
      throw e;
    });
  }
  return changeColumnsReady;
}

// v6.068 — one message PER changed reservation (scope_id = the reservation): the inbox shows the buttons "Потвърждавам" /
// "Отказвам резервацията" under it (routes/messages.ts adds the state of the answer to the item; the answer is given with
// the function answer-reservation-change). A reservation that was cancelled by the owner needs no answer.
async function notifyPeople(changes: Change[], owner: AuthUser, wbName: string, wbId: string, _scopeId: string): Promise<void> {
  const ids = [...new Set(changes.map((c) => c.userId as string))];
  let users: { id: string; email: string | null; language?: string | null }[] = [];
  try {
    users = await sql<{ id: string; email: string | null; language: string | null }[]>`SELECT id, email, language FROM users WHERE id IN ${sql(ids)}`;
  } catch {
    try {
      users = await sql<{ id: string; email: string | null }[]>`SELECT id, email FROM users WHERE id IN ${sql(ids)}`;
    } catch (e) {
      console.warn("[save-reservation-period] users could not be read:", (e as Error).message);
      return;
    }
  }
  let canAsk = true;
  try {
    await ensureChangeColumns();
  } catch (e) {
    canAsk = false;
    console.warn("[save-reservation-period] answer columns could not be added:", (e as Error).message);
  }
  const byId = new Map(users.map((u) => [u.id, u]));
  for (const c of changes) {
    const uid = c.userId as string;
    const u = byId.get(uid);
    const txt = changeText(u ? u.language : null);
    const ask = canAsk && c.type !== "cancelled";
    let body = fillText(txt[c.type], { wb: wbName, from: c.from, to: c.to, date: formatDate(c.date), olddate: formatDate(c.oldDate || c.date) });
    if (ask) {
      body += `\n${txt.confirmHint}`;
      try {
        await sql`UPDATE sector_reservations SET change_status = 'pending', change_at = now() WHERE id = ${c.id}`;
      } catch (e) {
        console.warn("[save-reservation-period] change state failed:", (e as Error).message);
      }
    }
    try {
      await createMessage({
        senderId: owner.id,
        senderName: owner.full_name || owner.email || "",
        scope: "reservation",
        scopeId: c.id,
        scopeTitle: wbName,
        kind: "reservation",
        title: txt.title,
        body,
        link: `/sector-reservations?water_body=${encodeURIComponent(wbId)}`,
        units: [{ id: `u:${uid}`, name: c.name || "—", userId: uid }],
        push: true,
        i18n: { k: c.type, v: { wb: wbName, from: c.from, to: c.to, date: formatDate(c.date), olddate: formatDate(c.oldDate || c.date) }, hint: ask },
      });
    } catch (e) {
      console.warn("[save-reservation-period] inbox message failed:", (e as Error).message);
    }
    if (u && u.email) {
      try {
        await sendEmail({
          to: u.email,
          subject: `${txt.title} — ${wbName}`,
          html: `<p>${escapeHtml(body).replace(/\n/g, "<br>")}</p>`,
        });
      } catch (e) {
        console.error(`[save-reservation-period] e-mail to ${u.email} failed:`, (e as Error).message);
      }
    }
  }
}

/**
 * v6.064 — the owner of a water corrected ONE reservation by hand (another box and / or another day; the entity update is done
 * by the client): the person who reserved is told (inbox + push + e-mail, own language).
 * Body: { reservation_id, from_box, from_date }  (the state before the change; the new one is read from the reservation).
 */
export async function handleNotifyReservationEdit(req: Request, user: AuthUser | null): Promise<Response> {
  try {
    if (!user) return json({ error: "Unauthorized" }, 401);
    const body = ((await req.json().catch(() => ({}))) || {}) as { reservation_id?: string; from_box?: string; from_date?: string };
    if (!body.reservation_id) return json({ error: "Missing reservation" }, 400);
    const rrows = await sql`SELECT * FROM sector_reservations WHERE id = ${body.reservation_id}`;
    if (!rrows.length) return json({ error: "Reservation not found" }, 404);
    const r = rrows[0] as Record<string, unknown>;
    const wbRows = await sql`SELECT * FROM water_bodies WHERE id = ${String(r.water_body_id || "")}`;
    if (!wbRows.length) return json({ error: "Water body not found" }, 404);
    const wb = wbRows[0] as Record<string, unknown>;
    let availCreator: unknown = null;
    if (r.availability_id) {
      const arows = await sql`SELECT created_by_id FROM sector_availabilities WHERE id = ${String(r.availability_id)}`;
      availCreator = arows.length ? (arows[0] as Record<string, unknown>).created_by_id : null;
    }
    if (!(isAdmin(user) || wb.created_by_id === user.id || (availCreator && availCreator === user.id))) return json({ error: "Forbidden" }, 403);

    const toBox = String(r.sector_number ?? "");
    const toDate = String(r.date ?? "").slice(0, 10);
    const fromBox = String(body.from_box ?? toBox);
    const fromDate = DATE_RE.test(String(body.from_date || "")) ? String(body.from_date) : toDate;
    const holder = r.created_by_id ? String(r.created_by_id) : "";
    if (r.status === "cancelled" || !holder || holder === user.id || (fromBox === toBox && fromDate === toDate)) {
      return json({ ok: true, notified: 0 });
    }
    const change: Change = { id: String(r.id), userId: holder, name: String(r.reserved_by_name || ""), type: "edited", from: fromBox, to: toBox, date: toDate, oldDate: fromDate };
    waitUntil(notifyPeople([change], user, String(wb.name || ""), String(wb.id), String(r.availability_id || wb.id)));
    return json({ ok: true, notified: 1 });
  } catch (e) {
    console.error("[notify-reservation-edit]", e);
    return json({ error: (e as Error).message }, 500);
  }
}

/**
 * v6.068 — the person who reserved answers the change of his reservation: "confirm" keeps it (the owner is told), "decline" cancels
 * it (the box is free again; the owner is told). Body: { reservation_id, answer: "confirm" | "decline" }.
 */
export async function handleAnswerReservationChange(req: Request, user: AuthUser | null): Promise<Response> {
  try {
    if (!user) return json({ error: "Unauthorized" }, 401);
    const body = ((await req.json().catch(() => ({}))) || {}) as { reservation_id?: string; answer?: string };
    const answer = body.answer === "confirm" ? "confirm" : body.answer === "decline" ? "decline" : "";
    if (!body.reservation_id || !answer) return json({ error: "Missing reservation or answer" }, 400);
    await ensureChangeColumns();
    const rrows = await sql`SELECT * FROM sector_reservations WHERE id = ${body.reservation_id}`;
    if (!rrows.length) return json({ error: "Reservation not found" }, 404);
    const r = rrows[0] as Record<string, unknown>;
    if (!r.created_by_id || r.created_by_id !== user.id) return json({ error: "Forbidden" }, 403);
    if (r.status === "cancelled") return json({ ok: true, state: "gone" });
    if (r.change_status === "confirmed" && answer === "confirm") return json({ ok: true, state: "confirmed" });

    if (answer === "confirm") await sql`UPDATE sector_reservations SET change_status = 'confirmed', change_at = now() WHERE id = ${String(r.id)}`;
    else await sql`UPDATE sector_reservations SET status = 'cancelled', change_status = 'declined', change_at = now() WHERE id = ${String(r.id)}`;

    // the owner(s) of the water / of the period are told
    const wbRows = await sql`SELECT * FROM water_bodies WHERE id = ${String(r.water_body_id || "")}`;
    const wb = (wbRows[0] || {}) as Record<string, unknown>;
    const ownerIds = new Set<string>();
    if (wb.created_by_id) ownerIds.add(String(wb.created_by_id));
    if (r.availability_id) {
      const arows = await sql`SELECT created_by_id FROM sector_availabilities WHERE id = ${String(r.availability_id)}`;
      const c = arows.length ? (arows[0] as Record<string, unknown>).created_by_id : null;
      if (c) ownerIds.add(String(c));
    }
    ownerIds.delete(user.id);
    const ids = [...ownerIds];
    if (ids.length > 0) {
      waitUntil(notifyOwnersOfAnswer(ids, user, r, wb, answer));
    }
    return json({ ok: true, state: answer === "confirm" ? "confirmed" : "declined", notified: ids.length });
  } catch (e) {
    console.error("[answer-reservation-change]", e);
    return json({ error: (e as Error).message }, 500);
  }
}

async function notifyOwnersOfAnswer(ownerIds: string[], holder: AuthUser, r: Record<string, unknown>, wb: Record<string, unknown>, answer: string): Promise<void> {
  let users: { id: string; email: string | null; language?: string | null }[] = [];
  try {
    users = await sql<{ id: string; email: string | null; language: string | null }[]>`SELECT id, email, language FROM users WHERE id IN ${sql(ownerIds)}`;
  } catch {
    try {
      users = await sql<{ id: string; email: string | null }[]>`SELECT id, email FROM users WHERE id IN ${sql(ownerIds)}`;
    } catch (e) {
      console.warn("[answer-reservation-change] owners could not be read:", (e as Error).message);
      return;
    }
  }
  const wbName = String(wb.name || r.water_body_name || "");
  const name = String(r.reserved_by_name || holder.full_name || holder.email || "");
  for (const u of users) {
    const txt = changeText(u.language);
    const text = fillText(answer === "confirm" ? txt.answerConfirmed : txt.answerDeclined, {
      wb: wbName, name, to: String(r.sector_number ?? ""), date: formatDate(String(r.date ?? "")),
    });
    try {
      await createMessage({
        senderId: holder.id,
        senderName: holder.full_name || holder.email || "",
        scope: "reservation",
        scopeId: String(wb.id || r.water_body_id || ""),
        scopeTitle: wbName,
        kind: "reservation",
        title: txt.answerTitle,
        body: text,
        link: "/water-body-management",
        units: [{ id: `u:${u.id}`, name: "—", userId: u.id }],
        push: true,
        i18n: { k: answer === "confirm" ? "answerConfirmed" : "answerDeclined", v: { wb: wbName, name, to: String(r.sector_number ?? ""), date: formatDate(String(r.date ?? "")) } },
      });
    } catch (e) {
      console.warn("[answer-reservation-change] inbox message failed:", (e as Error).message);
    }
    if (u.email) {
      try {
        await sendEmail({ to: u.email, subject: `${txt.answerTitle} — ${wbName}`, html: `<p>${escapeHtml(text)}</p>` });
      } catch (e) {
        console.error(`[answer-reservation-change] e-mail to ${u.email} failed:`, (e as Error).message);
      }
    }
  }
}

/**
 * v6.069 — the owner(s) of the water (and the creator of the period) are told when somebody reserves a box ("created": inbox + push; the
 * e-mail of a new reservation is sent by notify-sector-reservation) and when the person cancels his reservation ("cancelled": inbox +
 * push + e-mail). Own language of every owner. Never throws.
 */
export async function notifyOwnersOfReservationEvent(r: Record<string, unknown>, holder: AuthUser, event: "created" | "cancelled"): Promise<number> {
  try {
    const wbRows = await sql`SELECT * FROM water_bodies WHERE id = ${String(r.water_body_id || "")}`;
    const wb = (wbRows[0] || {}) as Record<string, unknown>;
    const ownerIds = new Set<string>();
    if (wb.created_by_id) ownerIds.add(String(wb.created_by_id));
    if (r.availability_id) {
      const arows = await sql`SELECT created_by_id FROM sector_availabilities WHERE id = ${String(r.availability_id)}`;
      const c = arows.length ? (arows[0] as Record<string, unknown>).created_by_id : null;
      if (c) ownerIds.add(String(c));
    }
    ownerIds.delete(holder.id);
    const ids = [...ownerIds];
    if (ids.length === 0) return 0;
    let users: { id: string; email: string | null; language?: string | null }[] = [];
    try {
      users = await sql<{ id: string; email: string | null; language: string | null }[]>`SELECT id, email, language FROM users WHERE id IN ${sql(ids)}`;
    } catch {
      users = await sql<{ id: string; email: string | null }[]>`SELECT id, email FROM users WHERE id IN ${sql(ids)}`;
    }
    const wbName = String(wb.name || r.water_body_name || "");
    const name = String(r.reserved_by_name || holder.full_name || holder.email || "");
    const extra = [String(r.reserved_by_phone || "").trim(), String(r.arrival_time || "").trim()].filter(Boolean).join(", ");
    const who = extra ? ` (${extra})` : "";
    for (const u of users) {
      const txt = changeText(u.language);
      const title = event === "created" ? txt.newResTitle : txt.cancelResTitle;
      const text = fillText(event === "created" ? txt.newResBody : txt.cancelResBody, {
        wb: wbName, name, who, to: String(r.sector_number ?? ""), date: formatDate(String(r.date ?? "")),
      });
      let duplicate = false;
      try {
        const res = await createMessage({
          senderId: holder.id,
          senderName: holder.full_name || holder.email || "",
          scope: "reservation",
          scopeId: String(wb.id || r.water_body_id || ""),
          scopeTitle: wbName,
          kind: "reservation",
          title,
          body: text,
          link: "/water-body-management",
          units: [{ id: `u:${u.id}`, name: "—", userId: u.id }],
          extKey: `res-${event}:${String(r.id)}:${u.id}`,
          push: true,
          i18n: { k: event === "created" ? "newRes" : "cancelRes", v: { wb: wbName, name, who, to: String(r.sector_number ?? ""), date: formatDate(String(r.date ?? "")) } },
        });
        duplicate = !!res.duplicate;
      } catch (e) {
        console.warn(`[reservation ${event}] inbox message failed:`, (e as Error).message);
      }
      if (event === "cancelled" && !duplicate && u.email) {
        try {
          await sendEmail({ to: u.email, subject: `${title} — ${wbName}`, html: `<p>${escapeHtml(text)}</p>` });
        } catch (e) {
          console.error(`[reservation ${event}] e-mail to ${u.email} failed:`, (e as Error).message);
        }
      }
    }
    return ids.length;
  } catch (e) {
    console.error(`[reservation ${event}] owners could not be told:`, (e as Error).message);
    return 0;
  }
}

/** POST notify-reservation-event { reservation_id, event: "cancelled" } — called by the person who cancelled his own reservation. */
export async function handleReservationEvent(req: Request, user: AuthUser | null): Promise<Response> {
  try {
    if (!user) return json({ error: "Unauthorized" }, 401);
    const body = ((await req.json().catch(() => ({}))) || {}) as { reservation_id?: string; event?: string };
    if (!body.reservation_id) return json({ error: "Missing reservation" }, 400);
    if (body.event !== "cancelled") return json({ error: "Unknown event" }, 400);
    const rrows = await sql`SELECT * FROM sector_reservations WHERE id = ${body.reservation_id}`;
    if (!rrows.length) return json({ error: "Reservation not found" }, 404);
    const r = rrows[0] as Record<string, unknown>;
    if (!r.created_by_id || (r.created_by_id !== user.id && !isAdmin(user))) return json({ error: "Forbidden" }, 403);
    if (r.status !== "cancelled") return json({ ok: true, notified: 0 });
    waitUntil(notifyOwnersOfReservationEvent(r, user, "cancelled"));
    return json({ ok: true, notified: 1 });
  } catch (e) {
    console.error("[notify-reservation-event]", e);
    return json({ error: (e as Error).message }, 500);
  }
}
