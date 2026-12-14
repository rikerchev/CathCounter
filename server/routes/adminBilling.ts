import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { sql } from "../db.js";
import { env } from "../env.js";
import { absoluteUrl } from "../lib/url.js";
import { getConfig } from "../lib/settings.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { COMMISSION_PERCENT, commissionFor, feeToCents, monthBounds, percentOf, vatRateOf } from "../lib/commission.js";

// v6.132 — the admin side of the commission of CatchCount and the test of Paypercut (the contract with an owner of a water body:
// all payments go directly to the owner, CatchCount only gets a commission (6% by default, own percent per water body since v6.133) of the price without VAT, invoiced once a month).
//  - GET/PUT  /api/admin/billing/water-bodies[/:id]   the data of the owner of a water body (VAT status, VAT rate, Paypercut account ...)
//  - GET      /api/admin/billing/report               the report of a month for a water body (live, or the frozen one when the month is closed)
//  - GET      /api/admin/billing/overview             all water bodies of a month: reservations, commission, is something missing
//  - POST     /api/admin/billing/report/close|reopen  freeze / unfreeze a month (the invoice number is kept)
//  - GET      /api/admin/billing/paypercut/status|events, POST .../test-checkout|checkout-status   the sandbox test (admin only)
//  - POST     /api/paypercut/webhook                  public, but accepted only with a valid Paypercut-Signature
// End users cannot pay online yet: nothing here is reachable without the admin role except the webhook (see handlePaypercutWebhook).

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

const PP_BASE = "https://api.paypercut.io";
const MAX_JSON_BYTES = 20_000;

type Row = Record<string, unknown>;

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

async function tablesReady(): Promise<boolean> {
  try {
    const rows = await sql<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('water_body_billing', 'commission_reports', 'paypercut_events')
    `;
    return (rows[0]?.n ?? 0) >= 3;
  } catch {
    return false;
  }
}

/** v6.133: the columns of the own percent of a water body exist (migration v6.133-commission-percent). Before it everybody has the default 6%. */
async function percentReady(): Promise<boolean> {
  try {
    const rows = await sql<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'commission_percent' AND table_name IN ('water_body_billing', 'commission_reports')
    `;
    return (rows[0]?.n ?? 0) >= 2;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// the report of a month

export interface ReportLine {
  id: string;
  date: string;
  sector: string;
  name: string;
  fee_cents: number;
  commission_cents: number | null;
  note: string; // "" = charged
}

export interface Report {
  water_body_id: string;
  water_body_name: string;
  month: string;
  status: "open" | "closed";
  invoice_no: string;
  vat_registered: boolean | null;
  vat_rate: number | null;
  vat_ok: boolean;
  commission_percent: number;
  lines: ReportLine[];
  counted: number;
  fee_cents: number;
  commission_cents: number;
  not_charged: { cancelled: number; refunded: number; free: number; no_vat_setting: number };
}

async function computeReport(wbId: string, month: string): Promise<Report | null> {
  const bounds = monthBounds(month);
  if (!bounds) return null;
  const wbs = await sql<{ id: string; name: string | null }[]>`SELECT id::text AS id, name FROM water_bodies WHERE id::text = ${wbId}`;
  if (!wbs[0]) return null;

  const closed = await sql<Row[]>`SELECT * FROM commission_reports WHERE water_body_id = ${wbId} AND month = ${month}`;
  if (closed[0]) {
    const c = closed[0];
    const lines = (Array.isArray(c.lines) ? c.lines : []) as ReportLine[];
    return {
      water_body_id: wbId,
      water_body_name: wbs[0].name || "",
      month,
      status: "closed",
      invoice_no: String(c.invoice_no || ""),
      vat_registered: (c.vat_registered as boolean | null) ?? null,
      vat_rate: (c.vat_rate as number | null) ?? null,
      vat_ok: true,
      commission_percent: percentOf(c.commission_percent) ?? COMMISSION_PERCENT,
      lines,
      counted: Number(c.reservations) || 0,
      fee_cents: Number(c.fee_cents) || 0,
      commission_cents: Number(c.commission_cents) || 0,
      not_charged: { cancelled: 0, refunded: 0, free: 0, no_vat_setting: 0 },
    };
  }

  const bs = await sql<Row[]>`SELECT * FROM water_body_billing WHERE water_body_id = ${wbId}`;
  const percent = percentOf(bs[0]?.commission_percent) ?? COMMISSION_PERCENT; // no row / no column / empty = 6
  const vatRegistered = (bs[0]?.vat_registered as boolean | null | undefined) ?? null;
  const vatRate = (bs[0]?.vat_rate as number | null | undefined) ?? null;
  const vatOk = vatRateOf(vatRegistered, vatRate) !== null;

  const rows = await sql<Row[]>`
    SELECT id::text AS id, left(date::text, 10) AS d, sector_number::text AS sector, reserved_by_name AS name, fee, payment_status, status
    FROM sector_reservations
    WHERE water_body_id = ${wbId} AND left(date::text, 10) >= ${bounds.from} AND left(date::text, 10) < ${bounds.to}
    ORDER BY left(date::text, 10), sector_number::text, created_at
  `;

  const out: Report = {
    water_body_id: wbId,
    water_body_name: wbs[0].name || "",
    month,
    status: "open",
    invoice_no: "",
    vat_registered: vatRegistered,
    vat_rate: vatRate,
    vat_ok: vatOk,
    commission_percent: percent,
    lines: [],
    counted: 0,
    fee_cents: 0,
    commission_cents: 0,
    not_charged: { cancelled: 0, refunded: 0, free: 0, no_vat_setting: 0 },
  };

  for (const r of rows) {
    if (r.status !== "active") { out.not_charged.cancelled++; continue; }
    if (r.payment_status === "refunded") { out.not_charged.refunded++; continue; }
    const cents = feeToCents(r.fee);
    if (cents === null || cents === 0) { out.not_charged.free++; continue; }
    const res = commissionFor(cents, vatRegistered, vatRate, percent);
    const line: ReportLine = {
      id: String(r.id), date: String(r.d || ""), sector: String(r.sector || ""), name: String(r.name || ""),
      fee_cents: cents, commission_cents: res.ok ? res.cents : null, note: res.ok ? "" : res.reason,
    };
    out.lines.push(line);
    if (res.ok) {
      out.counted++;
      out.fee_cents += cents;
      out.commission_cents += res.cents;
    } else {
      out.not_charged.no_vat_setting++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Paypercut (sandbox test)

async function ppFetch(method: "GET" | "POST", path: string, key: string, account: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  if (account) headers["Paypercut-Account"] = account;
  if (method === "POST") {
    headers["Content-Type"] = "application/json";
    headers["Idempotency-Key"] = `cc-test-${randomUUID()}`;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(PP_BASE + path, { method, headers, body: method === "POST" ? JSON.stringify(body ?? {}) : undefined, signal: ctrl.signal });
    const text = await res.text();
    let data: unknown = text;
    try { data = JSON.parse(text); } catch { /* not JSON: keep the text */ }
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

async function accountOf(wbId: string): Promise<string> {
  if (!wbId) return "";
  const rows = await sql<{ a: string | null }[]>`SELECT paypercut_account_id AS a FROM water_body_billing WHERE water_body_id = ${wbId}`;
  return rows[0]?.a || "";
}

// ---------------------------------------------------------------------------------------------------------------------------------
// the webhook of Paypercut: Paypercut-Signature: t=<unix>,v1=<hex>; hex = HMAC-SHA256(secret, `${t}.${raw body}`); tolerance 300 s
export function verifyPaypercutSignature(raw: string, header: string, secret: string, nowMs = Date.now()): boolean {
  if (!raw || !header || !secret) return false;
  let t = "";
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1") sigs.push(v);
  }
  let ts = Number(t);
  if (!Number.isFinite(ts) || ts <= 0 || sigs.length === 0) return false;
  if (ts > 1e12) ts = Math.floor(ts / 1000);
  if (Math.abs(nowMs / 1000 - ts) > 300) return false;
  const want = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  const wantBuf = Buffer.from(want, "utf8");
  for (const s of sigs) {
    const b = Buffer.from(s, "utf8");
    if (b.length === wantBuf.length && timingSafeEqual(b, wantBuf)) return true;
  }
  return false;
}

export async function handlePaypercutWebhook(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Not found" }, 404);
  const secret = await getConfig("PAYPERCUT_WEBHOOK_SECRET");
  if (!secret) return json({ error: "webhook_not_configured" }, 503);
  const raw = await req.text();
  if (raw.length > 200_000) return json({ error: "too_large" }, 413);
  const header = req.headers.get("paypercut-signature") || "";
  if (!verifyPaypercutSignature(raw, header, secret)) return json({ error: "bad_signature" }, 400);
  let body: Record<string, unknown> = {};
  try {
    const p = JSON.parse(raw);
    if (isPlainObject(p)) body = p;
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const eventId = req.headers.get("paypercut-event-id") || (typeof body.id === "string" ? body.id : "") || null;
  const deliveryId = req.headers.get("paypercut-delivery-id") || null;
  const type = typeof body.type === "string" ? body.type.slice(0, 100) : null;
  const account = typeof body.account === "string" ? body.account.slice(0, 100) : null;
  const livemode = typeof body.livemode === "boolean" ? body.livemode : null;
  try {
    await sql`
      INSERT INTO paypercut_events (event_id, delivery_id, type, account, livemode, verified, payload)
      VALUES (${eventId}, ${deliveryId}, ${type}, ${account}, ${livemode}, true, ${raw}::jsonb)
      ON CONFLICT (event_id) WHERE event_id IS NOT NULL DO NOTHING
    `;
  } catch (e) {
    console.error("paypercut webhook store failed:", e instanceof Error ? e.message : e);
    return json({ error: "store_failed" }, 500);
  }
  return json({ received: true });
}

// ---------------------------------------------------------------------------------------------------------------------------------
export async function handleAdminBillingRoute(req: Request, path: string[], user: AuthUser | null): Promise<Response> {
  if (!isAdmin(user)) return json({ error: "Forbidden" }, 403);
  const url = absoluteUrl(req);

  if (!(await tablesReady())) {
    return json({ error: "migration_needed", message: "Приложете обновлението „v6.132 — Комисиони и Paypercut“ (Admin → Настройка → База данни)." }, 409);
  }

  // ---- owners ------------------------------------------------------------------------------------------------------------------
  if (path[0] === "water-bodies") {
    if (path.length === 1 && req.method === "GET") {
      // to_jsonb(b): works before and after the migration of the own percent (a missing column is simply not in the row)
      const rows = await sql<Row[]>`
        SELECT w.id::text AS id, w.name, w.country AS wb_country, w.status AS wb_status, to_jsonb(b) AS bj
        FROM water_bodies w LEFT JOIN water_body_billing b ON b.water_body_id = w.id::text
        ORDER BY w.name NULLS LAST
      `;
      const out = rows.map((r) => {
        const b = (r.bj && typeof r.bj === "object" ? r.bj : {}) as Record<string, unknown>;
        return {
          id: r.id, name: r.name, wb_country: r.wb_country, wb_status: r.wb_status,
          legal_name: b.legal_name ?? null, eik: b.eik ?? null, address: b.address ?? null, country: b.country ?? null, contact_name: b.contact_name ?? null,
          billing_email: b.billing_email ?? null, phone: b.phone ?? null, vat_registered: b.vat_registered ?? null, vat_no: b.vat_no ?? null,
          vat_rate: b.vat_rate ?? null, contract_no: b.contract_no ?? null, contract_signed_at: b.contract_signed_at ?? null,
          online_pay_allowed: b.online_pay_allowed ?? false, paypercut_account_id: b.paypercut_account_id ?? null, notes: b.notes ?? null,
          commission_percent: percentOf(b.commission_percent) ?? COMMISSION_PERCENT,
        };
      });
      return json({ default_commission_percent: COMMISSION_PERCENT, percent_ready: await percentReady(), water_bodies: out });
    }
    // v6.133: only the percent of the commission of a water body (used when a water body is registered / approved); nothing else of the record changes
    if (path.length === 3 && path[2] === "commission" && req.method === "PUT") {
      const wbId = path[1];
      const exists = await sql<{ id: string }[]>`SELECT id::text AS id FROM water_bodies WHERE id::text = ${wbId}`;
      if (!exists[0]) return json({ error: "Водоемът не е намерен" }, 404);
      const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const pct = percentOf(b.commission_percent);
      if (pct === null) return json({ error: "Комисионата трябва да е число от 0 до 50 (до два знака след запетаята). Празно поле = 6%." }, 400);
      if (!(await percentReady())) {
        if (pct === COMMISSION_PERCENT) return json({ success: true, commission_percent: pct, stored: false });
        return json({ error: "migration_needed", message: "Приложете обновлението „v6.133 — Комисиона по водоем“ (Admin → Настройка → База данни), за да се запази процент различен от 6." }, 409);
      }
      await sql`
        INSERT INTO water_body_billing (water_body_id, commission_percent, updated_at) VALUES (${wbId}, ${pct}, now())
        ON CONFLICT (water_body_id) DO UPDATE SET commission_percent = EXCLUDED.commission_percent, updated_at = now()
      `;
      return json({ success: true, commission_percent: pct, stored: true });
    }
    if (path.length === 2 && req.method === "PUT") {
      const wbId = path[1];
      const exists = await sql<{ id: string }[]>`SELECT id::text AS id FROM water_bodies WHERE id::text = ${wbId}`;
      if (!exists[0]) return json({ error: "Водоемът не е намерен" }, 404);
      const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const vatRegistered = b.vat_registered === true ? true : b.vat_registered === false ? false : null;
      let vatRate: number | null = null;
      if (vatRegistered === true) {
        const r = vatRateOf(true, b.vat_rate);
        if (r === null) return json({ error: "При регистрация по ДДС въведете ставка над 0 и до 30 (напр. 20)." }, 400);
        vatRate = r;
      }
      const email = str(b.billing_email, 200);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Невалиден имейл за отчети." }, 400);
      const signed = str(b.contract_signed_at, 10);
      if (signed && !/^\d{4}-\d{2}-\d{2}$/.test(signed)) return json({ error: "Датата на договора трябва да е ГГГГ-ММ-ДД." }, 400);
      const account = str(b.paypercut_account_id, 100);
      if (account && !/^[A-Za-z0-9_.:\-]{1,100}$/.test(account)) return json({ error: "Невалиден идентификатор на Paypercut акаунт." }, 400);
      // the percent is touched only when it is sent (the other fields of this record are replaced as a whole)
      const pct = b.commission_percent === undefined ? undefined : percentOf(b.commission_percent);
      if (pct === null) return json({ error: "Комисионата трябва да е число от 0 до 50 (до два знака след запетаята). Празно поле = 6%." }, 400);
      const pctReady = pct !== undefined ? await percentReady() : true;
      if (pct !== undefined && !pctReady && pct !== COMMISSION_PERCENT) {
        return json({ error: "migration_needed", message: "Приложете обновлението „v6.133 — Комисиона по водоем“ (Admin → Настройка → База данни), за да се запази процент различен от 6." }, 409);
      }
      await sql`
        INSERT INTO water_body_billing (water_body_id, legal_name, eik, address, country, contact_name, billing_email, phone, vat_registered, vat_no, vat_rate,
                                         contract_no, contract_signed_at, online_pay_allowed, paypercut_account_id, notes, updated_at)
        VALUES (${wbId}, ${str(b.legal_name)}, ${str(b.eik, 40)}, ${str(b.address, 300)}, ${str(b.country, 60)}, ${str(b.contact_name)}, ${email}, ${str(b.phone, 40)},
                ${vatRegistered}, ${str(b.vat_no, 40)}, ${vatRate}, ${str(b.contract_no, 60)}, ${signed}, ${b.online_pay_allowed === true}, ${account}, ${str(b.notes, 1000)}, now())
        ON CONFLICT (water_body_id) DO UPDATE SET
          legal_name = EXCLUDED.legal_name, eik = EXCLUDED.eik, address = EXCLUDED.address, country = EXCLUDED.country, contact_name = EXCLUDED.contact_name,
          billing_email = EXCLUDED.billing_email, phone = EXCLUDED.phone, vat_registered = EXCLUDED.vat_registered, vat_no = EXCLUDED.vat_no,
          vat_rate = EXCLUDED.vat_rate, contract_no = EXCLUDED.contract_no, contract_signed_at = EXCLUDED.contract_signed_at,
          online_pay_allowed = EXCLUDED.online_pay_allowed, paypercut_account_id = EXCLUDED.paypercut_account_id, notes = EXCLUDED.notes, updated_at = now()
      `;
      if (pct !== undefined && pctReady) {
        await sql`UPDATE water_body_billing SET commission_percent = ${pct} WHERE water_body_id = ${wbId}`;
      }
      return json({ success: true });
    }
    return json({ error: "Not found" }, 404);
  }

  // ---- the report of a month -----------------------------------------------------------------------------------------------------
  if (path[0] === "report" && path.length === 1 && req.method === "GET") {
    const rep = await computeReport(url.searchParams.get("water_body_id") || "", url.searchParams.get("month") || "");
    if (!rep) return json({ error: "Невалиден водоем или месец (ГГГГ-ММ)." }, 400);
    return json({ default_commission_percent: COMMISSION_PERCENT, report: rep });
  }
  if (path[0] === "report" && path[1] === "close" && req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const wbId = str(b.water_body_id, 60);
    const month = str(b.month, 7);
    const rep = await computeReport(wbId, month);
    if (!rep) return json({ error: "Невалиден водоем или месец (ГГГГ-ММ)." }, 400);
    if (rep.status === "closed") return json({ error: "Месецът вече е затворен." }, 409);
    if (!rep.vat_ok) return json({ error: "Няма ДДС настройка за водоема (регистриран да/не и ставка). Месецът не може да се затвори." }, 400);
    await sql`
      INSERT INTO commission_reports (water_body_id, month, status, invoice_no, vat_registered, vat_rate, reservations, fee_cents, commission_cents, lines)
      VALUES (${wbId}, ${month}, 'closed', ${str(b.invoice_no, 40)}, ${rep.vat_registered}, ${rep.vat_rate}, ${rep.counted}, ${rep.fee_cents}, ${rep.commission_cents},
              ${JSON.stringify(rep.lines)}::jsonb)
    `;
    if (await percentReady()) {
      await sql`UPDATE commission_reports SET commission_percent = ${rep.commission_percent} WHERE water_body_id = ${wbId} AND month = ${month}`;
    }
    return json({ success: true });
  }
  if (path[0] === "report" && path[1] === "reopen" && req.method === "POST") {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    await sql`DELETE FROM commission_reports WHERE water_body_id = ${str(b.water_body_id, 60)} AND month = ${str(b.month, 7)}`;
    return json({ success: true });
  }
  if (path[0] === "overview" && req.method === "GET") {
    const month = url.searchParams.get("month") || "";
    const bounds = monthBounds(month);
    if (!bounds) return json({ error: "Невалиден месец (ГГГГ-ММ)." }, 400);
    const ids = await sql<{ id: string }[]>`
      SELECT DISTINCT water_body_id AS id FROM sector_reservations
      WHERE water_body_id IS NOT NULL AND left(date::text, 10) >= ${bounds.from} AND left(date::text, 10) < ${bounds.to}
      UNION SELECT water_body_id FROM commission_reports WHERE month = ${month}
    `;
    const out: Array<Pick<Report, "water_body_id" | "water_body_name" | "status" | "invoice_no" | "vat_ok" | "commission_percent" | "counted" | "fee_cents" | "commission_cents" | "not_charged">> = [];
    for (const { id } of ids.slice(0, 200)) {
      const r = await computeReport(id, month);
      if (r) out.push({ water_body_id: r.water_body_id, water_body_name: r.water_body_name, status: r.status, invoice_no: r.invoice_no, vat_ok: r.vat_ok, commission_percent: r.commission_percent, counted: r.counted, fee_cents: r.fee_cents, commission_cents: r.commission_cents, not_charged: r.not_charged });
    }
    out.sort((a, b) => a.water_body_name.localeCompare(b.water_body_name));
    return json({ default_commission_percent: COMMISSION_PERCENT, month, water_bodies: out });
  }

  // ---- Paypercut (sandbox test, admin only) ---------------------------------------------------------------------------------------
  if (path[0] === "paypercut") {
    if (path[1] === "status" && req.method === "GET") {
      return json({
        api_key: Boolean(await getConfig("PAYPERCUT_API_KEY")),
        webhook_secret: Boolean(await getConfig("PAYPERCUT_WEBHOOK_SECRET")),
        webhook_url: `${env.PUBLIC_APP_URL.replace(/\/+$/, "")}/api/paypercut/webhook`,
      });
    }
    if (path[1] === "events" && req.method === "GET") {
      const rows = await sql<Row[]>`SELECT id, event_id, type, account, livemode, received_at, payload FROM paypercut_events ORDER BY id DESC LIMIT 50`;
      return json({ events: rows });
    }
    const key = await getConfig("PAYPERCUT_API_KEY");
    if (path[1] === "test-checkout" && req.method === "POST") {
      if (!key) return json({ error: "Липсва API ключ на Paypercut (Настройка → Paypercut)." }, 400);
      const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const wbId = str(b.water_body_id, 60);
      const cents = Math.round(Number(b.amount_cents));
      if (!Number.isFinite(cents) || cents < 50 || cents > 100_000) return json({ error: "Сумата трябва да е между 0,50 и 1000,00 EUR." }, 400);
      const origin = env.PUBLIC_APP_URL.replace(/\/+$/, "");
      let reqBody: unknown;
      if (b.body !== undefined && b.body !== null) {
        if (!isPlainObject(b.body) || JSON.stringify(b.body).length > MAX_JSON_BYTES) return json({ error: "Невалидно тяло на заявката (JSON обект до 20 KB)." }, 400);
        reqBody = b.body;
      } else {
        reqBody = {
          mode: "payment",
          ui_mode: "hosted",
          currency: "EUR",
          amount: cents,
          description: str(b.description, 200) || "CatchCount — тестово плащане",
          success_url: `${origin}/?paypercut=success`,
          cancel_url: `${origin}/?paypercut=cancel`,
          client_reference_id: `cc-test-${Date.now()}`,
          metadata: { source: "catchcount-admin-test", water_body_id: wbId },
        };
      }
      const account = b.use_account === false ? "" : await accountOf(wbId);
      try {
        const r = await ppFetch("POST", "/v1/checkouts", key, account, reqBody);
        const live = isPlainObject(r.data) && r.data.livemode === true;
        return json({ upstream_status: r.status, ok: r.status >= 200 && r.status < 300, account_used: account || null, livemode: live, sent: reqBody, response: r.data });
      } catch (e) {
        return json({ error: e instanceof Error && e.name === "AbortError" ? "Paypercut не отговори за 15 секунди." : "Грешка при връзка с Paypercut." }, 502);
      }
    }
    if (path[1] === "checkout-status" && req.method === "POST") {
      if (!key) return json({ error: "Липсва API ключ на Paypercut (Настройка → Paypercut)." }, 400);
      const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const id = str(b.id, 100);
      if (!/^[A-Za-z0-9_\-]{3,100}$/.test(id)) return json({ error: "Невалиден идентификатор на плащане." }, 400);
      const account = b.use_account === false ? "" : await accountOf(str(b.water_body_id, 60));
      try {
        const r = await ppFetch("GET", `/v1/checkouts/${encodeURIComponent(id)}`, key, account);
        return json({ upstream_status: r.status, ok: r.status >= 200 && r.status < 300, account_used: account || null, response: r.data });
      } catch (e) {
        return json({ error: e instanceof Error && e.name === "AbortError" ? "Paypercut не отговори за 15 секунди." : "Грешка при връзка с Paypercut." }, 502);
      }
    }
  }

  return json({ error: "Not found" }, 404);
}
