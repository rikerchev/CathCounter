import { sql } from "../db.js";
import { tablesSecured, enableRls } from "./rls.js";
import { clientIp } from "./rateLimit.js";

// v7.038 - Администрация -> "Опити за регистрация": every attempt to register (also the refused ones: throw-away e-mail,
// wrong data, an address that is already registered) with the time, the IP address, the country (Vercel header), the
// e-mail, the name and the phone that were typed and the result. Only the administrator can read it
// (GET /api/auth/registration-attempts). Kept RETENTION_DAYS days, older rows are deleted (when written and when read).
// Best effort: a failure here must never break a registration (it is only logged).
//
// Created on first use with Row Level Security on, like the other tables created this way (lib/rateLimit.ts).

export const RETENTION_DAYS = 90;

export type AttemptResult =
  | "created"            // an account was created, a code was sent to the address
  | "resent"             // the address is registered but not confirmed - a new code was sent
  | "exists"             // the address is registered and confirmed
  | "blocked_disposable" // refused: throw-away e-mail address
  | "invalid";           // refused: no terms / password rule / missing or wrong name or phone

export const RESULTS: AttemptResult[] = ["created", "resent", "exists", "blocked_disposable", "invalid"];

let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      if (await tablesSecured(["registration_attempts"]).catch(() => false)) return;
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS registration_attempts (
          id BIGSERIAL PRIMARY KEY,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          ip TEXT NOT NULL DEFAULT '',
          country TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          full_name TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          result TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT ''
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_registration_attempts_time ON registration_attempts (created_at)`);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_registration_attempts_ip ON registration_attempts (ip)`);
      await enableRls(["registration_attempts"], "registrationAttempts");
    })().catch((e) => {
      ensured = null;
      throw e;
    });
  }
  return ensured;
}

const cut = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

/** Writes one row. Never throws. `req` gives the IP address and the country. */
export async function logRegistrationAttempt(
  req: Request,
  a: { email?: unknown; full_name?: unknown; phone?: unknown; result: AttemptResult; detail?: string },
): Promise<void> {
  try {
    await ensureTable();
    const c = (req.headers.get("x-vercel-ip-country") || "").trim().toUpperCase();
    await sql`
      INSERT INTO registration_attempts (ip, country, email, full_name, phone, result, detail)
      VALUES (${clientIp(req)}, ${/^[A-Z]{2}$/.test(c) ? c : ""}, ${cut(a.email, 200).toLowerCase()}, ${cut(a.full_name, 120)}, ${cut(a.phone, 40)}, ${a.result}, ${cut(a.detail, 200)})
    `;
    if (Math.random() < 0.02) await sql.unsafe(`DELETE FROM registration_attempts WHERE created_at < now() - interval '${RETENTION_DAYS} days'`);
  } catch (e) {
    console.warn("[registrationAttempts] write failed:", (e as Error)?.message);
  }
}

export interface AttemptRow {
  id: string;
  created_at: string;
  ip: string;
  country: string;
  email: string;
  full_name: string;
  phone: string;
  result: string;
  detail: string;
  ip_attempts: number;   // how many attempts came from this IP in the period
  phone_accounts: number; // how many different e-mails used this phone in the period (0 without a phone)
}

/** The attempts of the last `days` days (newest first, at most `limit`) for the administrator. */
export async function listRegistrationAttempts(days: number, result: string | null, limit = 500): Promise<{ rows: AttemptRow[]; counts: Record<string, number>; total: number }> {
  try {
    await ensureTable();
  } catch (e) {
    console.warn("[registrationAttempts] table:", (e as Error)?.message);
    return { rows: [], counts: {}, total: 0 };
  }
  await sql.unsafe(`DELETE FROM registration_attempts WHERE created_at < now() - interval '${RETENTION_DAYS} days'`).catch(() => {});
  const only = result && (RESULTS as string[]).includes(result) ? result : null;
  const rows = await sql<AttemptRow[]>`
    WITH p AS (SELECT * FROM registration_attempts WHERE created_at > now() - (${String(days)} || ' days')::interval),
         ipc AS (SELECT ip, count(*)::int AS n FROM p WHERE ip <> '' GROUP BY ip),
         phc AS (SELECT phone, count(DISTINCT email)::int AS n FROM p WHERE phone <> '' GROUP BY phone)
    SELECT p.id::text, p.created_at, p.ip, p.country, p.email, p.full_name, p.phone, p.result, p.detail,
           COALESCE(ipc.n, 0) AS ip_attempts, COALESCE(phc.n, 0) AS phone_accounts
    FROM p LEFT JOIN ipc ON ipc.ip = p.ip LEFT JOIN phc ON phc.phone = p.phone
    WHERE (${only}::text IS NULL OR p.result = ${only})
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ${limit}
  `;
  const cnt = await sql<{ result: string; n: number }[]>`
    SELECT result, count(*)::int AS n FROM registration_attempts WHERE created_at > now() - (${String(days)} || ' days')::interval GROUP BY result
  `;
  const counts: Record<string, number> = {};
  let total = 0;
  for (const r of cnt) { counts[r.result] = r.n; total += r.n; }
  return { rows: [...rows], counts, total };
}
