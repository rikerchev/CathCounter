import { waitUntil } from "@vercel/functions";
import { sql } from "../db.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { sendEmail } from "./email.js";
import { escapeHtml } from "./competitionMailText.js";
import { createMessage } from "../routes/messages.js";
import { fillText } from "./reservationChangeText.js";
import { cardText } from "./cardText.js";
import { cardValidTo, CARD_DAYS_MAX, seasonRange, seasonYears } from "./cards.js";

// v6.125 — rules of the subscription cards of a water (see server/lib/cards.ts). The generic entity rules say who may write at all; here
// is what each side may write: the one who asks for a card only asks (and may withdraw it), the owner of the water decides, the system sets
// the price, the name of the water and the days of validity - never the client.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const todayIso = () => new Date().toISOString().slice(0, 10);
const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

async function ownsWater(waterBodyId: unknown, uid: string): Promise<boolean> {
  const r = await sql<{ created_by_id: string | null }[]>`SELECT created_by_id::text AS created_by_id FROM water_bodies WHERE id::text = ${String(waterBodyId ?? "")}`;
  return r[0]?.created_by_id === uid;
}

/** A kind of card, written by the owner of the water (the entity rule "relation_owner" has already checked that the water is his). */
export function guardCardType(payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): string | null {
  if (!user?.id) return "Forbidden";
  if (existing) delete payload.water_body_id;
  if (!existing || "name" in payload) {
    const name = clean(payload.name, 80);
    if (!name) return "Name is required";
    payload.name = name;
  }
  if ("description" in payload) payload.description = clean(payload.description, 300);
  if (!existing || "price" in payload) {
    const price = Number(payload.price);
    if (!Number.isFinite(price) || price < 0 || price > 100000) return "Wrong price";
    payload.price = Math.round(price * 100) / 100;
  }
  // v6.126 - a season card: the calendar year, so the number of days does not matter (kept at 365 for the lists)
  if ("season" in payload) payload.season = payload.season === true || payload.season === "true";
  const season = "season" in payload ? payload.season === true : existing?.season === true;
  if (season) {
    payload.valid_days = 365;
  } else if (!existing || "valid_days" in payload) {
    const d = Math.floor(Number(payload.valid_days));
    if (!Number.isFinite(d) || d < 1 || d > CARD_DAYS_MAX) return "Wrong number of days";
    payload.valid_days = d;
  }
  if ("status" in payload && payload.status !== "active" && payload.status !== "archived") payload.status = "active";
  if (!existing && !payload.status) payload.status = "active";
  return null;
}

/** A card of a user: asked (create), decided by the owner or withdrawn by the holder (update). */
export async function guardReservationCard(op: "create" | "update", payload: Record<string, unknown>, existing: Record<string, any> | null, user: AuthUser | null | undefined): Promise<string | null> {
  const uid = user?.id;
  if (!uid) return "Forbidden";
  const admin = isAdmin(user ?? null);
  if (op === "create") {
    const tr = await sql<{ id: string; water_body_id: string | null; name: string | null; price: number | null; status: string | null; season: boolean | null }[]>`
      SELECT id::text AS id, water_body_id::text AS water_body_id, name, price, status, season FROM reservation_card_types WHERE id::text = ${String(payload.card_type_id ?? "")}`;
    const ty = tr[0];
    if (!ty || (ty.status ?? "active") !== "active") return "Card type not found";
    const holder = clean(payload.holder_name, 120);
    if (!holder) return "Name is required";
    // v6.126 - a season card is asked for a calendar year (this one or the next); a card of days has no year
    let year: number | null = null;
    if (ty.season === true) {
      year = Math.floor(Number(payload.season_year));
      if (!seasonYears().includes(year)) year = seasonYears()[0];
    }
    payload.season_year = year;
    const dup = year !== null
      ? await sql<{ id: string }[]>`
          SELECT id::text AS id FROM reservation_cards
          WHERE created_by_id::text = ${uid} AND card_type_id = ${ty.id} AND season_year = ${year} AND status IN ('requested', 'active') LIMIT 1`
      : await sql<{ id: string }[]>`
          SELECT id::text AS id FROM reservation_cards
          WHERE created_by_id::text = ${uid} AND card_type_id = ${ty.id}
            AND (status = 'requested' OR (status = 'active' AND valid_to >= ${todayIso()})) LIMIT 1`;
    if (dup.length > 0) return "You already have this card";
    payload.water_body_id = ty.water_body_id;
    payload.card_type_name = ty.name;
    payload.price = ty.price ?? 0;
    payload.holder_name = holder;
    payload.note = clean(payload.note, 300);
    payload.status = "requested";
    payload.payment_status = "pending";
    delete payload.valid_from; delete payload.valid_to;
    return null;
  }
  const owner = admin || (await ownsWater(existing?.water_body_id, uid));
  const mine = String(existing?.created_by_id ?? "") === uid;
  for (const k of ["water_body_id", "card_type_id", "card_type_name", "price", "holder_name", "created_by_id", "note", "season_year"]) delete payload[k];
  const cur = String(existing?.status ?? "requested");
  if (owner) {
    if ("status" in payload) {
      const next = String(payload.status);
      const okMove = (cur === "requested" && (next === "active" || next === "rejected")) || (cur === "active" && next === "cancelled") || next === cur;
      if (!okMove) return "Wrong change of the status";
    }
    if (payload.status === "active" && cur === "requested") {
      const sy = Number(existing?.season_year);
      if (Number.isInteger(sy) && sy > 2000) {
        // v6.126 - a season card is valid for the whole calendar year (it works only on the days of the published schedule of the water)
        const r = seasonRange(sy);
        payload.valid_from = r.from;
        payload.valid_to = r.to;
      } else {
        let from = String(payload.valid_from ?? "");
        if (!DATE_RE.test(from)) from = todayIso();
        const ty = await sql<{ valid_days: number | null }[]>`SELECT valid_days FROM reservation_card_types WHERE id::text = ${String(existing?.card_type_id ?? "")}`;
        payload.valid_from = from;
        payload.valid_to = cardValidTo(from, ty[0]?.valid_days ?? 30);
      }
    } else if (cur === "active" && "valid_to" in payload) {
      const to = String(payload.valid_to ?? "");
      if (!DATE_RE.test(to) || to < String(existing?.valid_from ?? "").slice(0, 10)) return "Wrong date";
      delete payload.valid_from;
    } else {
      delete payload.valid_from; delete payload.valid_to;
    }
    if ("payment_status" in payload && payload.payment_status !== "paid" && payload.payment_status !== "pending") delete payload.payment_status;
    return null;
  }
  if (mine) {
    for (const k of Object.keys(payload)) if (k !== "status") delete payload[k];
    if ("status" in payload && !(payload.status === "cancelled" && (cur === "requested" || cur === "active"))) delete payload.status;
    return null;
  }
  return "Forbidden";
}

/** Only the holder and the owner of the water see a card (a list of users of a water is not public). */
export async function maskCards<T extends Record<string, any>>(rows: T[], user: AuthUser | null | undefined): Promise<T[]> {
  if (rows.length === 0 || isAdmin(user ?? null)) return rows;
  const me = user?.id ?? null;
  if (!me) return [];
  const ids = [...new Set(rows.map((r) => String(r.water_body_id ?? "")).filter(Boolean))];
  let owned = new Set<string>();
  if (ids.length > 0) {
    const found = await sql<{ id: string }[]>`SELECT id::text AS id FROM water_bodies WHERE id::text IN ${sql(ids)} AND created_by_id::text = ${me}`;
    owned = new Set(found.map((f) => f.id));
  }
  return rows.filter((r) => String(r.created_by_id ?? "") === me || owned.has(String(r.water_body_id ?? "")));
}

const fmt = (iso: unknown) => {
  const [y, m, d] = String(iso ?? "").slice(0, 10).split("-");
  return d && m && y ? `${d}.${m}.${y}` : String(iso ?? "");
};

/** requested → the owner is told; approved / rejected → the holder is told (inbox + push + e-mail, in the language of the user). */
export function notifyCard(kind: "requested" | "approved" | "rejected", card: Record<string, any>): void {
  waitUntil(sendCardNotice(kind, card).catch((e) => console.warn("[cards] notice failed:", (e as Error).message)));
}

async function sendCardNotice(kind: "requested" | "approved" | "rejected", card: Record<string, any>): Promise<void> {
  const wbRows = await sql<{ name: string | null; created_by_id: string | null }[]>`SELECT name, created_by_id::text AS created_by_id FROM water_bodies WHERE id::text = ${String(card.water_body_id ?? "")}`;
  const wbName = String(wbRows[0]?.name || "");
  const ownerId = wbRows[0]?.created_by_id || null;
  const toId = kind === "requested" ? ownerId : String(card.created_by_id ?? "") || null;
  if (!toId) return;
  let u: { id: string; email: string | null; language?: string | null } | undefined;
  try {
    u = (await sql<{ id: string; email: string | null; language: string | null }[]>`SELECT id::text AS id, email, language FROM users WHERE id::text = ${toId}`)[0];
  } catch {
    u = (await sql<{ id: string; email: string | null }[]>`SELECT id::text AS id, email FROM users WHERE id::text = ${toId}`)[0];
  }
  if (!u) return;
  const tx = cardText(u.language);
  const vars = { name: String(card.holder_name || ""), card: String(card.card_type_name || ""), wb: wbName, from: fmt(card.valid_from), to: fmt(card.valid_to) };
  const title = kind === "requested" ? tx.reqTitle : kind === "approved" ? tx.okTitle : tx.noTitle;
  const body = fillText(kind === "requested" ? tx.reqBody : kind === "approved" ? tx.okBody : tx.noBody, vars);
  try {
    await createMessage({
      senderId: kind === "requested" ? String(card.created_by_id ?? "") || null : ownerId,
      senderName: kind === "requested" ? vars.name || wbName : wbName,
      scope: "reservation-card",
      scopeId: String(card.id),
      scopeTitle: wbName,
      kind: "reservation",
      title,
      body,
      link: kind === "requested" ? "/water-body-management" : `/sector-reservations?water_body=${encodeURIComponent(String(card.water_body_id ?? ""))}`,
      units: [{ id: `u:${u.id}`, name: vars.name || "—", userId: u.id }],
      extKey: `card-${kind}:${card.id}`,
      push: true,
    });
  } catch (e) {
    console.warn("[cards] inbox message failed:", (e as Error).message);
  }
  if (u.email) {
    try {
      await sendEmail({ to: u.email, subject: `${title} — ${wbName}`, html: `<p>${escapeHtml(body)}</p>` });
    } catch (e) {
      console.error(`[cards] e-mail to ${u.email} failed:`, (e as Error).message);
    }
  }
}
