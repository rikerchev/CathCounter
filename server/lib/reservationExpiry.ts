import { waitUntil } from "@vercel/functions";
import { sql } from "../db.js";
import { missingColumns } from "./columns.js";
import { sendEmail } from "./email.js";
import { escapeHtml } from "./competitionMailText.js";
import { createMessage } from "../routes/messages.js";
import { changeText, fillText } from "./reservationChangeText.js";

// v6.124 — a reservation that has to be paid beforehand and is not marked "paid" by the owner until its time (`pay_due_at`) is
// cancelled by the system: the box is free again and the person (and the owner) are told. It is done "lazily": every time the
// reservations are read or a new one is made (at most once in 30 s per instance), so no timer is needed.
const NEEDED: Array<[string, string[]]> = [
  ["sector_availabilities", ["prepay_config"]],
  ["sector_reservations", ["pay_required", "pay_due_at", "cancel_reason"]],
];

let ready = { at: 0, ok: false };
/** The columns of the migration v6.124 exist (the answer is remembered for a minute). */
export async function prepayColumnsReady(): Promise<boolean> {
  if (Date.now() - ready.at < 60_000) return ready.ok;
  let ok = true;
  try {
    for (const [table, cols] of NEEDED) if ((await missingColumns(table, cols)).length > 0) ok = false;
  } catch {
    ok = false;
  }
  ready = { at: Date.now(), ok };
  return ok;
}

let lastRun = 0;
export async function expireUnpaidReservations(force = false): Promise<number> {
  if (!force && Date.now() - lastRun < 30_000) return 0;
  lastRun = Date.now();
  if (!(await prepayColumnsReady())) return 0;
  try {
    const rows = await sql<{ id: string; water_body_id: string | null; water_body_name: string | null; date: string; sector_number: string; created_by_id: string | null; reserved_by_name: string | null }[]>`
      UPDATE sector_reservations SET status = 'cancelled', cancel_reason = 'unpaid', updated_at = now()
      WHERE status = 'active' AND pay_required = true AND coalesce(payment_status, 'pending') = 'pending'
        AND pay_due_at IS NOT NULL AND pay_due_at < now()
      RETURNING id::text AS id, water_body_id::text AS water_body_id, water_body_name, left(date::text, 10) AS date,
                sector_number::text AS sector_number, created_by_id::text AS created_by_id, reserved_by_name
    `;
    if (rows.length > 0) waitUntil(notifyExpired(rows));
    return rows.length;
  } catch (e) {
    console.warn("[reservation-expiry]", (e as Error).message);
    return 0;
  }
}

function fmt(iso: string): string {
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return d && m && y ? `${d}.${m}.${y}` : String(iso);
}

async function notifyExpired(rows: { id: string; water_body_id: string | null; water_body_name: string | null; date: string; sector_number: string; created_by_id: string | null; reserved_by_name: string | null }[]): Promise<void> {
  for (const r of rows) {
    try {
      const wbRows = r.water_body_id ? await sql<{ name: string | null; created_by_id: string | null }[]>`SELECT name, created_by_id::text AS created_by_id FROM water_bodies WHERE id::text = ${r.water_body_id}` : [];
      const wbName = String(wbRows[0]?.name || r.water_body_name || "");
      const ownerId = wbRows[0]?.created_by_id || null;
      const ids = [...new Set([r.created_by_id, ownerId].filter((x): x is string => !!x))];
      if (ids.length === 0) continue;
      let users: { id: string; email: string | null; language?: string | null }[] = [];
      try {
        users = await sql<{ id: string; email: string | null; language: string | null }[]>`SELECT id::text AS id, email, language FROM users WHERE id::text IN ${sql(ids)}`;
      } catch {
        users = await sql<{ id: string; email: string | null }[]>`SELECT id::text AS id, email FROM users WHERE id::text IN ${sql(ids)}`;
      }
      for (const u of users) {
        const txt = changeText(u.language);
        const forHolder = u.id === r.created_by_id && u.id !== ownerId;
        const body = fillText(forHolder ? txt.expiredBody : txt.expiredOwnerBody, { wb: wbName, name: String(r.reserved_by_name || ""), to: String(r.sector_number), date: fmt(r.date) });
        try {
          await createMessage({
            senderId: ownerId || u.id,
            senderName: wbName,
            scope: "reservation",
            scopeId: r.id,
            scopeTitle: wbName,
            kind: "reservation",
            title: txt.expiredTitle,
            body,
            link: forHolder ? `/sector-reservations?water_body=${encodeURIComponent(String(r.water_body_id || ""))}` : "/water-body-management",
            units: [{ id: `u:${u.id}`, name: String(r.reserved_by_name || "—"), userId: u.id }],
            extKey: `res-expired:${r.id}:${u.id}`,
            push: true,
          });
        } catch (e) {
          console.warn("[reservation-expiry] inbox message failed:", (e as Error).message);
        }
        if (u.email) {
          try {
            await sendEmail({ to: u.email, subject: `${txt.expiredTitle} — ${wbName}`, html: `<p>${escapeHtml(body)}</p>` });
          } catch (e) {
            console.error(`[reservation-expiry] e-mail to ${u.email} failed:`, (e as Error).message);
          }
        }
      }
    } catch (e) {
      console.warn("[reservation-expiry] notice failed:", (e as Error).message);
    }
  }
}
