import { waitUntil } from "@vercel/functions";
import { sql } from "../db.js";
import { env } from "../env.js";
import { sendEmail } from "./email.js";
import { escapeHtml, mailLangFor } from "./competitionMailText.js";
import { reserveTextFor } from "./reserveMailText.js";

// v6.038 — a place of the main list became free (a participant cancelled, an organizer removed him, the number of
// places grew): the FIRST reserve (in the order of registration) takes it. If that reserve has cancelled too, he is
// not in the list any more (status "cancelled"), so the next one takes the place, and so on. When there is no
// reserve left the place stays free. Every promoted participant gets an in-app notice and an e-mail (in his
// language). Safe to call at any time: it only ever promotes while the main list is below `max_participants`.

interface RegRow {
  id: string;
  slot_type: string | null;
  status: string | null;
  participant_name: string | null;
  created_by_id: string | null;
  registered_by_email: string | null;
  list_order_at: string | null;
  created_at: string | Date | null;
  approval: string | null;
}

const orderKey = (r: RegRow): number => {
  const v = r.list_order_at || r.created_at;
  const n = v ? new Date(v as string).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
};

export interface Promoted { id: string; name: string; userId: string | null; email: string | null }

// `statuses`: the competition is only touched while it has one of these (a cancelled / finished one never promotes anybody)
export async function rebalanceCompetition(
  competitionId: string,
  actorId: string | null = null,
  statuses: string[] = ["open", "closed"],
): Promise<Promoted[]> {
  if (!competitionId) return [];
  const promoted: Promoted[] = [];
  let title = "";
  await sql.begin(async (tx) => {
    // one rebalance of a competition at a time (two cancellations at once must not promote the same reserve twice)
    await tx`SELECT pg_advisory_xact_lock(hashtext(${competitionId}))`;
    const comps = await tx<{ title: string | null; max_participants: number | null; status: string | null }[]>`
      SELECT title, max_participants, status FROM competitions WHERE id = ${competitionId}
    `;
    if (comps.length === 0) return;
    if (!statuses.includes(comps[0].status || "open")) return;
    title = comps[0].title || "";
    const max = Number(comps[0].max_participants);
    if (!Number.isFinite(max) || max <= 0) return;
    const regs = await tx<RegRow[]>`
      SELECT id, slot_type, status, participant_name, created_by_id, registered_by_email, list_order_at, created_at, to_jsonb(competition_registrations)->>'approval' AS approval
        FROM competition_registrations
       WHERE competition_id = ${competitionId}
    `;
    // v6.091 - a registration that waits for the approval of the organizer takes no place and is never promoted by itself
    const active = regs.filter((r) => (r.status || "active") !== "cancelled" && (r.approval || "approved") === "approved");
    let main = active.filter((r) => (r.slot_type || "main") !== "reserve").length;
    const reserves = active.filter((r) => r.slot_type === "reserve").sort((a, b) => orderKey(a) - orderKey(b));
    for (const r of reserves) {
      if (main >= max) break;
      await tx`UPDATE competition_registrations SET slot_type = 'main', updated_at = now() WHERE id = ${r.id}`;
      main += 1;
      promoted.push({ id: r.id, name: r.participant_name || "", userId: r.created_by_id, email: r.registered_by_email });
    }
  });
  if (promoted.length > 0) waitUntil(notifyPromoted(competitionId, title, promoted, actorId).catch(() => {}));
  return promoted;
}

async function notifyPromoted(competitionId: string, title: string, promoted: Promoted[], actorId: string | null): Promise<void> {
  const base = env.PUBLIC_APP_URL.replace(/\/+$/, "");
  const link = `/competitions?comp=${competitionId}`;
  for (const p of promoted) {
    let email = p.email;
    let language: string | null = null;
    let country: string | null = null;
    if (p.userId) {
      try {
        const u = await sql<{ email: string | null; language: string | null; last_country: string | null; country: string | null }[]>`
          SELECT email, language, last_country, country FROM users WHERE id = ${p.userId}
        `;
        if (u[0]) { email = u[0].email || email; language = u[0].language; country = u[0].country || u[0].last_country; }
      } catch {
        try {
          const u = await sql<{ email: string | null }[]>`SELECT email FROM users WHERE id = ${p.userId}`;
          if (u[0]?.email) email = u[0].email;
        } catch { /* no account data */ }
      }
    }
    const mt = reserveTextFor(mailLangFor(language, country));
    const subject = mt.subject.replace("{t}", title);
    const body = mt.body.replace("{t}", title).replace("{n}", p.name || "—");
    if (p.userId) {
      try {
        await sql`
          INSERT INTO notifications (user_id, type, title, message, link, read, created_by_id)
          VALUES (${p.userId}, 'competition', ${subject}, ${body}, ${link}, FALSE, ${actorId ?? p.userId})
        `;
      } catch { /* best-effort */ }
    }
    if (email) {
      try {
        await sendEmail({
          to: email,
          subject,
          html: `<p>${escapeHtml(body)}</p><p><a href="${base}${link}">${escapeHtml(mt.cta)}</a></p>`,
        });
      } catch { /* best-effort */ }
    }
  }
}
