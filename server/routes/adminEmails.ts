import { sql } from "../db.js";
import { getConfig } from "../lib/settings.js";
import { sendEmail } from "../lib/email.js";
import { absoluteUrl } from "../lib/url.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import {
  PRESETS, audienceBreakdown, cleanFilters, cleanReplyTo, senderInfo, clampCooldown, clampDays, clampLimit, countAudience, ensureCampaignTables, ensureNewsColumns, facets, firstName,
  newsUnsubscribeUrl, nextRecipients, presetOf, renderMail, searchUsers, versionFor,
  type AudienceOpts,
  type Template, type Version,
} from "../lib/newsMail.js";

// v7.008 — Администрация → Имейли: e-mails of the administrator to the users who have not opened the app for a while.
//
// GET  /api/admin/emails/config?preset=    -> { preset, presets, template (the saved draft or the default of that preset), defaults, smtp, from }
// PUT  /api/admin/emails/settings          -> { replyTo } the address the answers go to ("" = none)
// PUT  /api/admin/emails/draft             -> { template, preset } saves the draft of the texts of that preset
// GET  /api/admin/emails/facets            -> the languages and countries of the users (for the filters)
// POST /api/admin/emails/users             -> { q } search of people by e-mail / name (the individual choice)
// POST /api/admin/emails/audience          -> { days, verifiedOnly, cooldownDays, bilingual, filters } the counts of the people who would get it
// POST /api/admin/emails/recipients        -> the same options -> the first 500 people in the order of sending (with `excluded: true`: the people the filters mean but who are left out, with the reason)
// POST /api/admin/emails/log               -> { id } who got a campaign (status per address)
// POST /api/admin/emails/preview           -> { template, version } the finished HTML (the admin sees the e-mail before he sends it)
// POST /api/admin/emails/test              -> { to, version, template } one e-mail to each of the given addresses (several: separated by a comma; at most 10; subject starts with [ТЕСТ])
// POST /api/admin/emails/start             -> { days, verifiedOnly, cooldownDays, bilingual, limit, filters, template } creates the campaign -> { id }
// POST /api/admin/emails/send-batch        -> { id } sends the next few (the page calls it again and again until done) -> { sent, failed, remaining, ... }
// POST /api/admin/emails/stop              -> { id }
// GET  /api/admin/emails/campaigns         -> the last campaigns with their counts
//
// Why in small batches: a serverless request lives 20 s, an SMTP connection takes ~1 s; a batch is at most 10 e-mails and stops at 12 s.
// Why a log row BEFORE the sending: two open tabs (or a double click) can never send the same e-mail twice to one person - the row
// (campaign, user) is the claim; whoever inserts it sends. A row left in 'sending' (the function died) is never sent again.

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const BATCH_MAX = 10;
const BATCH_BUDGET_MS = 12000;
const MAX_TEXT = 20000;

function cleanTemplate(v: unknown): Template | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const f = (k: string, max: number) => (typeof o[k] === "string" ? (o[k] as string).slice(0, max) : "");
  const t: Template = {
    subject_bg: f("subject_bg", 200).trim(),
    subject_en: f("subject_en", 200).trim(),
    subject_both: f("subject_both", 250).trim(),
    body_bg: f("body_bg", MAX_TEXT),
    body_en: f("body_en", MAX_TEXT),
  };
  return t;
}

function missingParts(t: Template, version: Version): string | null {
  const needBg = version === "bg" || version === "both";
  const needEn = version === "en" || version === "both";
  if (needBg && (!t.subject_bg || !t.body_bg.trim())) return "Липсва тема или текст на български.";
  if (needEn && (!t.subject_en || !t.body_en.trim())) return "Липсва тема или текст на английски.";
  return null;
}

// which versions a campaign needs: bilingual -> both; per-language -> bg, en and (for the unknown language) both
function needsFor(bilingual: boolean): Version[] {
  return bilingual ? ["both"] : ["bg", "en", "both"];
}

function optsFrom(body: Record<string, unknown>): AudienceOpts {
  const days = clampDays(body.days);
  return { days, verifiedOnly: body.verifiedOnly !== false, cooldownDays: clampCooldown(body.cooldownDays), kind: presetOf(body.preset).id, filters: cleanFilters(body.filters, days) };
}

const SETTINGS_ID = "settings";
async function savedReplyTo(): Promise<string> {
  const rows = await sql<{ data: string }[]>`SELECT data FROM email_drafts WHERE id = ${SETTINGS_ID}`;
  try { return rows[0] ? cleanReplyTo(JSON.parse(rows[0].data).replyTo) || "" : ""; } catch { return ""; }
}

const MAX_TEST_ADDRESSES = 10;
const MAX_LIST = 500; // the list of recipients on the page
/** "a@x.bg, b@y.bg; c@z.bg" -> ["a@x.bg", "b@y.bg", "c@z.bg"] (no empty parts, no repeats) */
function parseAddresses(v: unknown): string[] {
  if (typeof v !== "string") return [];
  const out: string[] = [];
  for (const part of v.split(/[,;\s]+/)) {
    const a = part.trim();
    if (a && !out.some((x) => x.toLowerCase() === a.toLowerCase())) out.push(a);
  }
  return out;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function handleAdminEmailsRoute(req: Request, path: string[], user: AuthUser | null): Promise<Response> {
  if (!isAdmin(user) || !user) return json({ error: "Forbidden" }, 403);
  const action = path[0] || "";
  const body: Record<string, unknown> = req.method === "GET" ? {} : await req.json().catch(() => ({}));

  try {
    await ensureCampaignTables();
    await ensureNewsColumns();

    // ---- config + draft ----
    if (action === "config" && req.method === "GET") {
      const preset = presetOf(absoluteUrl(req).searchParams.get("preset"));
      const rows = await sql<{ data: string }[]>`SELECT data FROM email_drafts WHERE id = ${preset.id}`;
      let saved: Template | null = null;
      try { saved = rows[0] ? cleanTemplate(JSON.parse(rows[0].data)) : null; } catch { saved = null; }
      const host = await getConfig("SMTP_HOST");
      const from = await getConfig("EMAIL_FROM");
      return json({
        preset: preset.id, presets: PRESETS.map((p) => ({ id: p.id, label: p.label, roles: p.roles })),
        template: saved || preset.template, defaults: preset.template, smtp: Boolean(host), from: from || "", myEmail: user.email,
        replyTo: await savedReplyTo(), sender: senderInfo(from || ""),
      });
    }
    if (action === "draft" && req.method === "PUT") {
      const t = cleanTemplate(body.template);
      if (!t) return json({ error: "Липсва текст" }, 400);
      await sql`INSERT INTO email_drafts (id, data, updated_at) VALUES (${presetOf(body.preset).id}, ${JSON.stringify(t)}, now())
                ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
      return json({ success: true });
    }

    if (action === "settings" && req.method === "PUT") {
      const rt = cleanReplyTo(body.replyTo);
      if (rt === null) return json({ error: "Невалиден адрес за отговори" }, 400);
      await sql`INSERT INTO email_drafts (id, data, updated_at) VALUES (${SETTINGS_ID}, ${JSON.stringify({ replyTo: rt })}, now())
                ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
      return json({ success: true, replyTo: rt });
    }

    // ---- filters ----
    if (action === "facets" && req.method === "GET") return json(await facets());
    if (action === "users" && req.method === "POST") return json({ items: await searchUsers(typeof body.q === "string" ? body.q : "") });

    // ---- audience ----
    if (action === "audience" && req.method === "POST") {
      const o = optsFrom(body);
      const [counts, why] = await Promise.all([countAudience(o, body.bilingual !== false), audienceBreakdown(o)]);
      return json({ ...counts, breakdown: why.counts });
    }
    if (action === "recipients" && req.method === "POST") {
      const o = optsFrom(body);
      const bilingual = body.bilingual !== false;
      if (body.excluded === true) {
        const why = await audienceBreakdown(o, 200);
        return json({ items: why.excluded, total: why.counts.base - why.counts.eligible });
      }
      const [items, counts] = await Promise.all([nextRecipients(o, MAX_LIST), countAudience(o, bilingual)]);
      return json({ items: items.map((r) => ({ ...r, version: versionFor(r.language, bilingual) })), total: counts.total });
    }
    // the log of a campaign: who got it (and who did not)
    if (action === "log" && req.method === "POST") {
      const id = String(body.id || "");
      const rows = await sql`
        SELECT l.user_id, l.email, l.version, l.status, l.error, l.sent_at, u.full_name
          FROM email_campaign_log l LEFT JOIN users u ON u.id = l.user_id
         WHERE l.campaign_id::text = ${id} ORDER BY l.sent_at, l.email LIMIT 5000`;
      return json({ items: rows });
    }

    // ---- preview / test ----
    if ((action === "preview" || action === "test") && req.method === "POST") {
      const t = cleanTemplate(body.template);
      const version = (["bg", "en", "both"].includes(String(body.version)) ? body.version : "both") as Version;
      if (!t) return json({ error: "Липсва текст" }, 400);
      const miss = missingParts(t, version);
      if (miss) return json({ error: miss }, 400);
      const unsub = newsUnsubscribeUrl(user.id, version === "en" ? "en" : "bg");
      const mail = renderMail(t, version, firstName(user.full_name) || "Приятелю", unsub);
      if (action === "preview") return json({ subject: mail.subject, html: mail.html });

      // one or several addresses, separated by a comma (a semicolon or a space also works); each gets its own e-mail
      const list = parseAddresses(body.to);
      if (list.length === 0) return json({ error: "Въведи имейл адрес." }, 400);
      if (list.length > MAX_TEST_ADDRESSES) return json({ error: `Най-много ${MAX_TEST_ADDRESSES} адреса наведнъж.` }, 400);
      const bad = list.filter((a) => !EMAIL_RE.test(a));
      if (bad.length) return json({ error: `Невалиден имейл адрес: ${bad.slice(0, 3).join(", ")}` }, 400);
      if (!(await getConfig("SMTP_HOST"))) return json({ error: "SMTP не е настроен (Администрация → Настройка)." }, 400);
      const rtRaw = cleanReplyTo(body.replyTo);
      if (rtRaw === null) return json({ error: "Невалиден адрес за отговори" }, 400);
      const replyTo = rtRaw || undefined;
      const sent: string[] = [];
      const failed: { to: string; error: string }[] = [];
      // in parallel: a serverless request lives 20 s, and every connection can take up to 8 s when the server is slow
      await Promise.all(list.map(async (to) => {
        try {
          await sendEmail({
            to, subject: `[ТЕСТ] ${mail.subject}`, html: mail.html, text: mail.text, replyTo,
            headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
          });
          sent.push(to);
        } catch (e) {
          failed.push({ to, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
        }
      }));
      sent.sort((a, b) => list.indexOf(a) - list.indexOf(b));
      if (sent.length === 0) return json({ error: `Не се изпрати до ${failed[0].to}: ${failed[0].error}`, sent, failed }, 502);
      return json({ success: true, sent, failed });
    }

    // ---- start of a campaign ----
    if (action === "start" && req.method === "POST") {
      const t = cleanTemplate(body.template);
      if (!t) return json({ error: "Липсва текст" }, 400);
      const bilingual = body.bilingual !== false;
      for (const v of needsFor(bilingual)) {
        const miss = missingParts(t, v);
        if (miss) return json({ error: miss }, 400);
      }
      if (!(await getConfig("SMTP_HOST"))) return json({ error: "SMTP не е настроен (Администрация → Настройка)." }, 400);
      const startRt = cleanReplyTo(body.replyTo);
      if (startRt === null) return json({ error: "Невалиден адрес за отговори" }, 400);
      const startReplyTo = startRt;
      const rows = await sql<{ id: string }[]>`
        INSERT INTO email_campaigns (created_by, kind, days, bilingual, verified_only, cooldown_days, recipient_limit, subject_bg, body_bg, subject_en, body_en, subject_both, filters, reply_to)
        VALUES (${user.id}, ${presetOf(body.preset).id}, ${clampDays(body.days)}, ${bilingual}, ${body.verifiedOnly !== false}, ${clampCooldown(body.cooldownDays)}, ${clampLimit(body.limit)},
                ${t.subject_bg}, ${t.body_bg}, ${t.subject_en}, ${t.body_en}, ${t.subject_both}, ${JSON.stringify(cleanFilters(body.filters, clampDays(body.days)))}, ${startReplyTo || null})
        RETURNING id`;
      return json({ id: rows[0].id });
    }

    // ---- one batch ----
    if (action === "send-batch" && req.method === "POST") {
      const id = String(body.id || "");
      const camp = (await sql<Record<string, any>[]>`SELECT * FROM email_campaigns WHERE id::text = ${id}`)[0];
      if (!camp) return json({ error: "Кампанията не е намерена" }, 404);
      let savedFilters: unknown = null;
      try { savedFilters = camp.filters ? JSON.parse(camp.filters) : null; } catch { savedFilters = null; }
      const opts: AudienceOpts = { days: camp.days, verifiedOnly: camp.verified_only, cooldownDays: camp.cooldown_days, kind: camp.kind, campaignId: camp.id, filters: cleanFilters(savedFilters, camp.days) };
      const t: Template = { subject_bg: camp.subject_bg || "", body_bg: camp.body_bg || "", subject_en: camp.subject_en || "", body_en: camp.body_en || "", subject_both: camp.subject_both || "" };

      const stat = async () => {
        const r = (await sql<{ sent: number; failed: number; sending: number }[]>`
          SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent,
                 count(*) FILTER (WHERE status = 'failed')::int AS failed,
                 count(*) FILTER (WHERE status = 'sending')::int AS sending
            FROM email_campaign_log WHERE campaign_id = ${camp.id}`)[0];
        return r;
      };

      let s = await stat();
      const processed = s.sent + s.failed + s.sending;
      const room = Math.max(0, camp.recipient_limit - processed);
      let sent = 0, failed = 0;
      const errors: string[] = [];

      if (camp.status === "running" && room > 0) {
        const batch = await nextRecipients(opts, Math.min(BATCH_MAX, room));
        const t0 = Date.now();
        for (const r of batch) {
          if (Date.now() - t0 > BATCH_BUDGET_MS) break;
          const version = versionFor(r.language, camp.bilingual);
          // the claim: only the one who inserts the row sends
          const claimed = await sql<{ user_id: string }[]>`
            INSERT INTO email_campaign_log (campaign_id, user_id, email, version, status)
            VALUES (${camp.id}, ${r.id}, ${r.email}, ${version}, 'sending')
            ON CONFLICT DO NOTHING RETURNING user_id`;
          if (claimed.length === 0) continue;
          try {
            const unsub = newsUnsubscribeUrl(r.id, version === "en" ? "en" : "bg");
            const mail = renderMail(t, version, firstName(r.full_name), unsub);
            await sendEmail({
              to: r.email, subject: mail.subject, html: mail.html, text: mail.text, replyTo: camp.reply_to || undefined,
              headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
            });
            await sql`UPDATE email_campaign_log SET status = 'sent', sent_at = now() WHERE campaign_id = ${camp.id} AND user_id = ${r.id}`;
            sent++;
          } catch (e) {
            const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
            await sql`UPDATE email_campaign_log SET status = 'failed', error = ${msg} WHERE campaign_id = ${camp.id} AND user_id = ${r.id}`;
            failed++;
            if (errors.length < 3) errors.push(msg);
          }
        }
      }

      s = await stat();
      const left = Math.max(0, camp.recipient_limit - (s.sent + s.failed + s.sending));
      const pendingAll = camp.status === "running" && left > 0 ? (await nextRecipients(opts, 1)).length : 0;
      const done = camp.status !== "running" || left === 0 || pendingAll === 0;
      if (done && camp.status === "running") await sql`UPDATE email_campaigns SET status = 'done' WHERE id = ${camp.id}`;
      return json({ sent, failed, errors, totalSent: s.sent, totalFailed: s.failed, totalUnknown: s.sending, done, status: done && camp.status === "running" ? "done" : camp.status, limit: camp.recipient_limit });
    }

    if (action === "stop" && req.method === "POST") {
      await sql`UPDATE email_campaigns SET status = 'stopped' WHERE id::text = ${String(body.id || "")} AND status = 'running'`;
      return json({ success: true });
    }

    if (action === "campaigns" && req.method === "GET") {
      const rows = await sql`
        SELECT c.id, c.created_at, c.days, c.bilingual, c.status, c.recipient_limit, c.filters, c.kind,
               count(*) FILTER (WHERE l.status = 'sent')::int AS sent,
               count(*) FILTER (WHERE l.status = 'failed')::int AS failed,
               count(*) FILTER (WHERE l.status = 'sending')::int AS unknown
          FROM email_campaigns c LEFT JOIN email_campaign_log l ON l.campaign_id = c.id
         GROUP BY c.id ORDER BY c.created_at DESC LIMIT 15`;
      return json({ items: rows });
    }
  } catch (e) {
    console.error("[admin emails]", e);
    return json({ error: e instanceof Error ? e.message : "Грешка" }, 500);
  }

  return json({ error: "Not found" }, 404);
}
