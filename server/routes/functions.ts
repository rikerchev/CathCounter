import { waitUntil } from "@vercel/functions";
import { sql } from "../db.js";
import { env } from "../env.js";
import { sendEmail } from "../lib/email.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { organizerCountry, selectCompetitionRecipients, unsubscribeUrl } from "../lib/competitionNotify.js";
import { escapeHtml, mailLangFor, mailTextFor } from "../lib/competitionMailText.js";
import { handleSaveReservationPeriod, handleNotifyReservationEdit, handleAnswerReservationChange, handleReservationEvent, notifyOwnersOfReservationEvent } from "../lib/reservationBoxChanges.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// v3.10 — plain DD.MM.YYYY for the sector-reservation emails below (this
// app's userbase is Bulgarian-only per the frontend's own date formatting
// helpers) — a bare `SectorReservation.date` ("YYYY-MM-DD") on its own
// reads awkwardly in an email body. Never throws on a bad/missing value —
// just falls back to whatever was passed in, same "tolerant" style as the
// rest of this file.
function formatDateBg(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

/**
 * Dispatch table mirroring `base44.functions.invoke(name, payload)` from the
 * frontend — same function names, same request/response shape, just backed
 * by our own DB instead of the base44 SDK / `base44:runtime` secrets.
 *
 * Note: the paid Stripe checkout/webhook/Connect functions that used to live
 * here have been removed — no paid payment processor is required to run
 * this app. Any paid feature (ad slots, competition fees, sector
 * reservations) is settled manually (e.g. bank transfer / Revolut, see
 * src/lib/payment.js) and an admin marks the relevant record as paid by hand
 * via the admin screens instead of an automatic webhook.
 */
export async function handleFunctionsRoute(
  req: Request,
  path: string[], // [functionName]
  user: AuthUser | null,
): Promise<Response> {
  const [name] = path;

  // v6.063 — the owner of a water saves a reservation period / the map of its boxes: the reservations follow the changed boxes and the
  // people who reserved an edited box are told (see lib/reservationBoxChanges.ts)
  if (name === "save-reservation-period" && req.method === "POST") {
    return handleSaveReservationPeriod(req, user);
  }
  // v6.064 — the owner corrected one reservation (box / day) by hand: the person who reserved is told
  if (name === "notify-reservation-edit" && req.method === "POST") {
    return handleNotifyReservationEdit(req, user);
  }
  // v6.068 — the person who reserved confirms / declines the change of his reservation
  if (name === "answer-reservation-change" && req.method === "POST") {
    return handleAnswerReservationChange(req, user);
  }
  // v6.069 — the person cancelled his own reservation: the owner of the water is told (inbox + push + e-mail)
  if (name === "notify-reservation-event" && req.method === "POST") {
    return handleReservationEvent(req, user);
  }

  if (name === "notify-competition-users" && req.method === "POST") {
    try {
      if (!user) return json({ error: "Unauthorized" }, 401);
      const { competition_id } = await req.json();
      if (!competition_id) return json({ error: "Missing competition_id" }, 400);

      const comps = await sql`SELECT * FROM competitions WHERE id = ${competition_id}`;
      if (!comps.length) return json({ error: "Competition not found" }, 404);
      const competition = comps[0];

      let waterBody = null;
      if (competition.water_body_id) {
        const wbs = await sql`SELECT * FROM water_bodies WHERE id = ${competition.water_body_id}`;
        waterBody = wbs[0] ?? null;
      }

      const isAuthorized = isAdmin(user) ||
        (waterBody && waterBody.created_by_id === user.id);
      if (!isAuthorized) return json({ error: "Forbidden" }, 403);

      // v6.038 — a competition the organizer did not make visible for all the users is never announced to them
      if (competition.visible_all === false) return json({ notified: 0, country: "—", message: "Competition is not visible for all" });

      // v3.166 — regional: only the organizer's country (see
      // competitionNotify.ts). Unknown country → nobody (never "everyone").
      const targetCountry = await organizerCountry(waterBody, competition);
      const fee = competition.fee ?? waterBody?.fee_per_person ?? 0;

      // Users who have not switched competition announcements off (Профил →
      // Известия за състезания / unsubscribe link in the e-mail).
      const targetUsers = await selectCompetitionRecipients(targetCountry);

      if (!targetUsers.length) return json({ notified: 0, country: targetCountry || "—", fee, message: "No users found" });

      const registrationUrl = `${env.PUBLIC_APP_URL}/competitions?comp=${competition.id}`;
      const safeTitle = escapeHtml(String(competition.title ?? ""));

      // v3.13 — respond immediately, keep sending in the background, via
      // Vercel's own `waitUntil()` (works for the Node.js Serverless
      // Functions runtime this app deploys on, not just Edge — see
      // api/[...path].ts). A plain detached `(async () => {...})()` is NOT
      // safe here: once the Response below is returned, Vercel is free to
      // freeze/recycle the execution environment before an un-awaited promise
      // finishes. `waitUntil()` keeps this invocation alive until it settles.
      waitUntil((async () => {
        for (const u of targetUsers) {
          // v3.166 — each recipient gets the announcement in their own app
          // language, else the language of their country, else English.
          const lang = mailLangFor(u.language, u.user_country || targetCountry);
          const mt = mailTextFor(u.language, u.user_country || targetCountry);
          const subject = `${mt.prefix}: ${competition.title}`;
          const intro = mt.open.replace("{t}", String(competition.title ?? ""));
          try {
            const unsubUrl = unsubscribeUrl(u.id, lang);
            await sendEmail({
              to: u.email,
              subject,
              html: `<p>${escapeHtml(intro)}</p><p><a href="${registrationUrl}">${escapeHtml(mt.cta)}</a></p>` +
                `<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 10px" />` +
                `<p style="font-size:12px;color:#64748b">${escapeHtml(mt.f1)} ` +
                `<a href="${unsubUrl}">${escapeHtml(mt.unsub)}</a>. ${escapeHtml(mt.f2)}</p>`,
              headers: {
                "List-Unsubscribe": `<${unsubUrl}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
              },
            });
          } catch { /* best-effort */ }
          try {
            await sql`
              INSERT INTO notifications (user_id, type, title, message, link, read, created_by_id)
              VALUES (${u.id}, 'competition', ${subject},
                      ${intro},
                      ${`/competitions?comp=${competition.id}`}, FALSE, ${user.id})
            `;
          } catch { /* best-effort */ }
        }
      })());

      return json({ notified: targetUsers.length, country: targetCountry, fee });
    } catch (error) {
      return json({ error: (error as Error).message }, 500);
    }
  }

  // v3.03 — "message everyone who's registered", grouped so a single
  // account that registered several participants (family/friends under one
  // login, see Competitions.jsx's handleRegister) gets exactly ONE email
  // listing all of them, not one per participant. Distinct from
  // notify-competition-users above, which announces a brand-new competition
  // to everyone in the water body's country — this one only reaches people
  // who already registered, with a custom message from the organizer.
  // Authorization mirrors competitionRegistrations.ts's reassign endpoint:
  // admin, or the competition's own organizer (competitions.created_by_id).
  if (name === "message-competition-participants" && req.method === "POST") {
    try {
      if (!user) return json({ error: "Unauthorized" }, 401);
      const body = await req.json().catch(() => ({}));
      const competitionId = body?.competition_id;
      const message = typeof body?.message === "string" ? body.message.trim() : "";
      if (!competitionId) return json({ error: "Missing competition_id" }, 400);
      if (!message) return json({ error: "Съобщението е задължително" }, 400);

      const comps = await sql`SELECT * FROM competitions WHERE id = ${competitionId}`;
      if (!comps.length) return json({ error: "Competition not found" }, 404);
      const competition = comps[0];

      const isAuthorized = isAdmin(user) || competition.created_by_id === user.id;
      if (!isAuthorized) return json({ error: "Forbidden" }, 403);

      // v3.16 — registered_by_email is a client-supplied SNAPSHOT taken at
      // registration time (see Competitions.jsx's handleRegister); it can be
      // blank on a row created before that column existed, or for any other
      // reason the snapshot never got written. created_by_id, unlike
      // registered_by_email, is set SERVER-SIDE on every single create
      // (see entities.ts's sanitizePayload) and never blank for an account
      // that still exists — joining through it to the account's current
      // email is a far more reliable source than the snapshot.
      //
      // v3.18 — that join is now the PRIMARY source, not just a fallback
      // for a blank snapshot. Reason: WaterBodyManagement.jsx's "назначи
      // към потребител" (reassign) endpoint
      // (competitionRegistrations.ts's /reassign) moves created_by_id to a
      // different account after registration — by design, that's the whole
      // point of the feature (e.g. an organizer registers a participant on
      // their own account first, then hands the registration off to the
      // participant's own account once they sign up). It deliberately
      // leaves registered_by_email untouched as a historical record of who
      // originally entered the registration. With registered_by_email
      // still given priority, every message/draw-result email kept going
      // to the ORIGINAL registering account instead of the newly assigned
      // one — the reassignment had no effect on where notifications
      // actually went. created_by_id always reflects the CURRENT owner of
      // the registration (reassigned or not), so it's now checked first;
      // registered_by_email is only a fallback for the rare case the
      // joined account no longer exists.
      const regs = await sql<{
        participant_name: string; registered_by_email: string | null; account_email: string | null;
      }[]>`
        SELECT cr.participant_name, cr.registered_by_email, u.email AS account_email
        FROM competition_registrations cr
        LEFT JOIN users u ON u.id = cr.created_by_id
        WHERE cr.competition_id = ${competitionId} AND cr.status = 'active' AND COALESCE(NULLIF(to_jsonb(cr)->>'approval', ''), 'approved') = 'approved'
      `;

      // One email per registering ACCOUNT (the CURRENT owner via
      // created_by_id, falling back to the original registration snapshot
      // — see the comment above), not per participant row — see the
      // comment further above.
      const groups = new Map<string, string[]>();
      let skipped = 0;
      for (const r of regs) {
        const email = (r.account_email || r.registered_by_email || "").trim().toLowerCase();
        if (!email) { skipped++; continue; }
        if (!groups.has(email)) groups.set(email, []);
        groups.get(email)!.push(r.participant_name);
      }

      if (!groups.size) return json({ notified: 0, skipped });

      // v3.13 — waitUntil(), same reasoning as notify-competition-users
      // above: respond immediately, keep sending in the background, without
      // risking Vercel freezing this invocation mid-send.
      waitUntil((async () => {
        for (const [email, names] of groups) {
          try {
            await sendEmail({
              to: email,
              subject: `Съобщение от организатора — ${competition.title}`,
              html: `<p>Съобщение от организатора на състезание „${competition.title}“, относно записан(и) от Вас участник(ци): <b>${names.join(", ")}</b>.</p><p>${message.replace(/\n/g, "<br>")}</p>`,
            });
          } catch { /* best-effort */ }
        }
      })());

      return json({ notified: groups.size, skipped });
    } catch (error) {
      return json({ error: (error as Error).message }, 500);
    }
  }

  // v3.07 — "the draw's results are emailed to everyone immediately, every
  // time it runs" — the organizer's own stated reason: without this, a
  // draw could be re-run (edit competition -> resets it, see
  // WaterBodyManagement.jsx's saveCompetition/drawLotsFor) any number of
  // times before anyone notices, whether by an honest mistake or not. An
  // immediate email, sent automatically the moment `drawLotsFor` finishes
  // (both the first draw and every re-draw, never just the first), gives
  // every registered account durable, independent proof of what the draw
  // actually produced at that moment — the same trust problem
  // message-competition-participants above doesn't need to solve, since
  // that one is just the organizer's own free-text message, not a result
  // that needs to be tamper-evident.
  //
  // Grouped the same way as message-competition-participants — one email
  // per registering ACCOUNT (registered_by_email), listing every
  // participant that account registered along with their own drawn
  // sector/box, not one email per participant row. Authorization mirrors it
  // too: admin, or the competition's own organizer.
  if (name === "notify-draw-results" && req.method === "POST") {
    try {
      if (!user) return json({ error: "Unauthorized" }, 401);
      const body = await req.json().catch(() => ({}));
      const competitionId = body?.competition_id;
      if (!competitionId) return json({ error: "Missing competition_id" }, 400);

      const comps = await sql`SELECT * FROM competitions WHERE id = ${competitionId}`;
      if (!comps.length) return json({ error: "Competition not found" }, 404);
      const competition = comps[0];

      let isAuthorized = isAdmin(user) || competition.created_by_id === user.id;
      if (!isAuthorized && competition.league_id) {
        // v6.092 - the organizer of the league draws the lots of its rounds, so he sends their results
        try {
          const lg = await sql`SELECT created_by_id FROM leagues WHERE id::text = ${String(competition.league_id)}`;
          isAuthorized = lg.length > 0 && lg[0].created_by_id === user.id;
        } catch { /* no league table yet */ }
      }
      if (!isAuthorized) return json({ error: "Forbidden" }, 403);

      // v3.16 / v3.18 — same reasoning as message-competition-participants
      // above: created_by_id (joined to the account's current email) is
      // the PRIMARY source, since it reflects the CURRENT owner of the
      // registration — including after a "назначи към потребител"
      // reassignment (competitionRegistrations.ts's /reassign), which
      // moves created_by_id but deliberately leaves the original
      // registered_by_email snapshot untouched. registered_by_email is
      // only a fallback for the rare case the joined account no longer
      // exists.
      const regs = await sql<{
        participant_name: string; registered_by_email: string | null; account_email: string | null;
        assigned_sector: string | null; assigned_box: string | null;
      }[]>`
        SELECT cr.participant_name, cr.registered_by_email, u.email AS account_email,
               cr.assigned_sector, cr.assigned_box
        FROM competition_registrations cr
        LEFT JOIN users u ON u.id = cr.created_by_id
        WHERE cr.competition_id = ${competitionId} AND cr.status = 'active' AND cr.assigned_box IS NOT NULL AND COALESCE(NULLIF(to_jsonb(cr)->>'approval', ''), 'approved') = 'approved'
      `;

      // One email per registering ACCOUNT (the CURRENT owner via
      // created_by_id, falling back to the original registration snapshot
      // — see the comment above), listing every one of their participants'
      // own drawn sector/box — same grouping rationale as
      // message-competition-participants above.
      const groups = new Map<string, { name: string; sector: string | null; box: string | null }[]>();
      let skipped = 0;
      for (const r of regs) {
        const email = (r.account_email || r.registered_by_email || "").trim().toLowerCase();
        if (!email) { skipped++; continue; }
        if (!groups.has(email)) groups.set(email, []);
        groups.get(email)!.push({ name: r.participant_name, sector: r.assigned_sector, box: r.assigned_box });
      }

      if (!groups.size) return json({ notified: 0, skipped });

      // v3.13 — waitUntil(), same reasoning as notify-competition-users
      // above: respond immediately (drawLotsFor's own toast shouldn't wait
      // on email delivery), keep sending in the background, without risking
      // Vercel freezing this invocation mid-send.
      waitUntil((async () => {
        for (const [email, entries] of groups) {
          try {
            const rows = entries
              .map((e) => `<li><b>${e.name}</b>: ${e.sector ? `${e.sector}/` : ""}${e.box}</li>`)
              .join("");
            await sendEmail({
              to: email,
              subject: `Резултати от жребий — ${competition.title}`,
              html: `<p>Жребият за състезание „${competition.title}“ беше изтеглен. Изпратените по-долу резултати за записан(и) от Вас участник(ци) са получени автоматично, веднага след тегленето:</p><ul>${rows}</ul><p>Това автоматично известие гарантира, че резултатите от жребия не могат да бъдат променени незабелязано.</p>`,
            });
          } catch { /* best-effort */ }
        }
      })());

      return json({ notified: groups.size, skipped });
    } catch (error) {
      return json({ error: (error as Error).message }, 500);
    }
  }

  // v3.03 — "a registered participant can email the organizer" (the other
  // direction from the function above). Resolved via
  // competitions.created_by_id -> users.email; replyTo is set to the
  // sender's own email so the organizer can just hit reply.
  if (name === "contact-competition-organizer" && req.method === "POST") {
    try {
      if (!user) return json({ error: "Unauthorized" }, 401);
      const body = await req.json().catch(() => ({}));
      const competitionId = body?.competition_id;
      const message = typeof body?.message === "string" ? body.message.trim() : "";
      if (!competitionId) return json({ error: "Missing competition_id" }, 400);
      if (!message) return json({ error: "Съобщението е задължително" }, 400);

      const comps = await sql`SELECT * FROM competitions WHERE id = ${competitionId}`;
      if (!comps.length) return json({ error: "Competition not found" }, 404);
      const competition = comps[0];

      const myRegs = await sql<{ participant_name: string }[]>`
        SELECT participant_name FROM competition_registrations
        WHERE competition_id = ${competitionId} AND created_by_id = ${user.id} AND status = 'active' AND COALESCE(NULLIF(to_jsonb(competition_registrations)->>'approval', ''), 'approved') = 'approved'
      `;
      if (!myRegs.length && !isAdmin(user)) {
        return json({ error: "Трябва да сте записани за това състезание" }, 403);
      }

      if (!competition.created_by_id) return json({ error: "Организаторът не е намерен" }, 404);
      const orgRows = await sql<{ email: string }[]>`SELECT email FROM users WHERE id = ${competition.created_by_id}`;
      const organizerEmail = orgRows[0]?.email;
      if (!organizerEmail) return json({ error: "Организаторът не е намерен" }, 404);

      const names = myRegs.map((r: { participant_name: string }) => r.participant_name).join(", ") || user.full_name || user.email;

      await sendEmail({
        to: organizerEmail,
        replyTo: user.email,
        subject: `Съобщение от участник — ${competition.title}`,
        // v6.071 — everything a participant typed is escaped before it goes into the e-mail to the organizer
        html: `<p>Съобщение от <b>${escapeHtml(String(names))}</b> (${escapeHtml(String(user.email))}), записан(и) за „${escapeHtml(String(competition.title ?? ""))}“:</p><p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>`,
      });

      return json({ success: true });
    } catch (error) {
      return json({ error: (error as Error).message }, 500);
    }
  }

  // v3.10 — "who booked which box" — the water body owner's own explicit
  // ask, the sector-reservation equivalent of notify-draw-results above:
  // the instant a customer books a spot, an email goes out immediately to
  // BOTH the water body's owner (name/phone on hand right away, without
  // having to open the admin screen) AND to the customer themselves (a
  // durable confirmation of exactly what was booked — water body, date,
  // sector/box — and under which name/phone). Triggered by
  // SectorReservations.jsx right after SectorReservation.create()
  // succeeds, never by an organizer action — only the reservation's own
  // creator (or an admin) may trigger it, so nobody can fire this for
  // somebody else's booking.
  if (name === "notify-sector-reservation" && req.method === "POST") {
    try {
      if (!user) return json({ error: "Unauthorized" }, 401);
      const body = await req.json().catch(() => ({}));
      const reservationId = body?.reservation_id;
      if (!reservationId) return json({ error: "Missing reservation_id" }, 400);

      const resRows = await sql`SELECT * FROM sector_reservations WHERE id = ${reservationId}`;
      if (!resRows.length) return json({ error: "Reservation not found" }, 404);
      const reservation = resRows[0];

      if (reservation.created_by_id !== user.id && !isAdmin(user)) {
        return json({ error: "Forbidden" }, 403);
      }

      let ownerEmail: string | null = null;
      if (reservation.water_body_id) {
        const wbRows = await sql<{ created_by_id: string | null }[]>`
          SELECT created_by_id FROM water_bodies WHERE id = ${reservation.water_body_id}
        `;
        const ownerId = wbRows[0]?.created_by_id;
        if (ownerId) {
          const ownerRows = await sql<{ email: string }[]>`SELECT email FROM users WHERE id = ${ownerId}`;
          ownerEmail = ownerRows[0]?.email ?? null;
        }
      }

      const wbName = reservation.water_body_name || "";
      const dateLabel = formatDateBg(reservation.date);
      // v3.11 — the organizer's own follow-up ask: BOTH emails carry every
      // field the reservation itself holds, not just the box/name/phone
      // v3.10 sent — including the new approximate arrival time (see its
      // own column comment in entities.generated.ts) and the fee, when set,
      // so the owner isn't left guessing whether a booking is paid or free.
      // Shared between both emails below rather than duplicated per-email —
      // the two only differ in their opening line and recipient.
      const detailsHtml = `<ul>
        <li>Водоем: <b>${wbName}</b></li>
        ${dateLabel ? `<li>Дата: <b>${dateLabel}</b></li>` : ""}
        <li>Бокс: <b>${reservation.sector_number}</b></li>
        <li>Име: <b>${reservation.reserved_by_name}</b></li>
        ${reservation.reserved_by_phone ? `<li>Телефон: <b>${reservation.reserved_by_phone}</b></li>` : ""}
        ${reservation.arrival_time ? `<li>Ориентировъчен час на пристигане: <b>${reservation.arrival_time}</b></li>` : ""}
        ${reservation.fee ? `<li>Такса: <b>${reservation.fee} €</b></li>` : ""}
      </ul>`;

      // v3.13 — waitUntil(), same reasoning as notify-competition-users
      // above: respond immediately (the reservation itself already
      // succeeded; the customer's own toast/reload in
      // SectorReservations.jsx isn't waiting on email delivery), keep
      // sending in the background, without risking Vercel freezing this
      // invocation mid-send — this was the actual cause of reservation
      // emails sometimes arriving many minutes late.
      //
      // v3.17 — every catch below used to be a silent `{ /* best-effort */
      // }`: if sendEmail() ever threw (wrong/expired SMTP credentials, the
      // provider rate-limiting or blocking the send, a DNS/network hiccup,
      // an invalid recipient), NOTHING was logged anywhere — the HTTP
      // response had already gone out as a success, and the reservation
      // itself always looked fine to the customer, so a real delivery
      // failure was completely invisible on both ends. Now every failure
      // (including "no owner email found at all", which used to be
      // indistinguishable from "owner email sent fine") is logged to the
      // function's own console output (visible in the Vercel dashboard
      // under the deployment's Functions/Logs tab) so a report of "no email
      // arrived" can actually be diagnosed instead of guessed at.
      if (!ownerEmail) {
        console.warn(`[notify-sector-reservation] no owner email for water_body_id=${reservation.water_body_id} (reservation ${reservationId})`);
      }
      if (!user.email) {
        console.warn(`[notify-sector-reservation] booking user ${user.id} has no email on file — skipping their confirmation copy (reservation ${reservationId})`);
      }
      waitUntil((async () => {
        if (ownerEmail) {
          try {
            await sendEmail({
              to: ownerEmail,
              subject: `Нова резервация — ${wbName}`,
              html: `<p>Направена е нова резервация за <b>${wbName}</b>.</p>${detailsHtml}`,
            });
          } catch (err) {
            console.error(`[notify-sector-reservation] sendEmail to owner (${ownerEmail}) failed for reservation ${reservationId}:`, (err as Error)?.message || err);
          }
        }
        if (user.email) {
          try {
            await sendEmail({
              to: user.email,
              subject: `Потвърждение на резервация — ${wbName}`,
              html: `<p>Резервацията Ви е потвърдена.</p>${detailsHtml}`,
            });
          } catch (err) {
            console.error(`[notify-sector-reservation] sendEmail to customer (${user.email}) failed for reservation ${reservationId}:`, (err as Error)?.message || err);
          }
        }
      })());

      // v6.069 — and the owner(s) get it in the inbox + a phone notification too (the e-mail above stays as it was)
      waitUntil(notifyOwnersOfReservationEvent(reservation as Record<string, unknown>, user, "created"));

      return json({ notifiedOwner: !!ownerEmail, notifiedUser: !!user.email });
    } catch (error) {
      return json({ error: (error as Error).message }, 500);
    }
  }

  return json({ error: `Unknown function: ${name}` }, 404);
}
