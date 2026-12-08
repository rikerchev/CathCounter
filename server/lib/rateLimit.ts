import { sql } from "../db.js";
import { tablesSecured, enableRls } from "./rls.js";

// v6.071 — a small database-backed limiter (works across serverless instances, like the public contact form).
// One row per event: kind ("login_fail", "otp_send", ...), key (e-mail, e-mail|ip, ip) and the time. A check counts the
// rows of the last `minutes`. The table is created on first use (nothing to apply by hand) with Row Level Security
// switched on, like every other table of the app. If the database cannot answer, the check lets the request through
// (a limiter must never take the sign-in down), the failure is logged.
let ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      // v6.072 — already in place (the normal case): nothing is run, see lib/rls.ts
      if (await tablesSecured(["rate_events"]).catch(() => false)) return;
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS rate_events (
          id BIGSERIAL PRIMARY KEY,
          kind TEXT NOT NULL,
          key TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_rate_events_lookup ON rate_events (kind, key, created_at)`);
      await enableRls(["rate_events"], "rateLimit");
    })().catch((e) => {
      ensured = null;
      throw e;
    });
  }
  return ensured;
}

export function clientIp(req: Request): string {
  const fwd = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return (fwd || req.headers.get("x-real-ip") || "unknown").slice(0, 64);
}

/** Number of events of this kind / key in the last `minutes` minutes (0 when the database cannot answer). */
export async function countEvents(kind: string, key: string, minutes: number): Promise<number> {
  try {
    await ensureTable();
    const rows = await sql<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM rate_events
      WHERE kind = ${kind} AND key = ${key} AND created_at > now() - (${minutes}::text || ' minutes')::interval
    `;
    return rows[0]?.n ?? 0;
  } catch (e) {
    console.warn("[rateLimit] count failed:", (e as Error)?.message);
    return 0;
  }
}

export async function recordEvent(kind: string, key: string): Promise<void> {
  try {
    await ensureTable();
    await sql`INSERT INTO rate_events (kind, key) VALUES (${kind}, ${key})`;
    // keep the table small: a rare, cheap clean-up of what is older than a day
    if (Math.random() < 0.02) await sql`DELETE FROM rate_events WHERE created_at < now() - interval '1 day'`;
  } catch (e) {
    console.warn("[rateLimit] record failed:", (e as Error)?.message);
  }
}

/** True when `max` or more events of this kind / key happened in the last `minutes` minutes. */
export async function isLimited(kind: string, key: string, max: number, minutes: number): Promise<boolean> {
  return (await countEvents(kind, key, minutes)) >= max;
}

export async function clearEvents(kind: string, key: string): Promise<void> {
  try {
    await ensureTable();
    await sql`DELETE FROM rate_events WHERE kind = ${kind} AND key = ${key}`;
  } catch {
    // best-effort
  }
}
