import { sql } from "../db.js";
import { addColumns } from "./columns.js";

// v3.163 — when a user last signed in (last_login_at) and when the app was last
// opened with a valid session (last_seen_at). Shown in Admin → Управление на
// потребители, to plan reminder e-mails. Both are best-effort: a failure here
// must never break a login or the start-up of the app.
//
// last_login_at is only set by a real sign-in (password, e-mail code, Google,
// registration). The session token lives for a long time, so most visits are
// not sign-ins — last_seen_at is refreshed by GET /api/auth/me (every app
// start), at most once per 30 minutes per account.
//
// The columns are added on first use if the admin hasn't applied the
// "v3.163" migration yet (same harmless statement the migration runs).
const COLUMN_RE = /last_login_at|last_seen_at|last_country|app_version/;

async function ensureColumns(): Promise<void> {
  // v6.082 — without waiting for the lock of the table of the accounts (lib/columns.ts)
  await addColumns("users", [{ name: "last_login_at", type: "TIMESTAMPTZ" }, { name: "last_seen_at", type: "TIMESTAMPTZ" }, { name: "last_country", type: "TEXT" }, { name: "app_version", type: "TEXT" }], "userActivity");
}

async function runWithColumnRetry(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (e) {
    if (e instanceof Error && COLUMN_RE.test(e.message)) {
      try {
        await ensureColumns();
        await run();
      } catch (e2) {
        console.error("user activity could not be recorded:", e2);
      }
      return;
    }
    console.error("user activity could not be recorded:", e);
  }
}

// v3.166 — country (ISO code) the request came from, taken from the host's own
// geo header (Vercel). Stored as users.last_country so new-competition
// announcements can be limited to the organizer's country. Only the 2-letter
// code is kept, never the IP address. null when unknown.
export function ipCountry(req: Request): string | null {
  const c = (req.headers.get("x-vercel-ip-country") || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

// v7.043 - the version of the app the page was loaded with ("7.043"), sent by the page itself with GET /api/auth/me (?cv=).
// Only a short "number.number" is kept; anything else (or nothing) = null. Shown to the administrator in Управление на потребители
// to see who still works with an old version of the app.
export function cleanAppVersion(raw: unknown): string | null {
  const v = typeof raw === "string" ? raw.trim() : "";
  return /^\d{1,3}\.\d{1,4}$/.test(v) ? v : null;
}

export async function recordLogin(userId: string, country: string | null = null): Promise<void> {
  await runWithColumnRetry(
    () => country
      ? sql`UPDATE users SET last_login_at = now(), last_seen_at = now(), last_country = ${country} WHERE id = ${userId}`
      : sql`UPDATE users SET last_login_at = now(), last_seen_at = now() WHERE id = ${userId}`,
  );
}

// v4.002 — this instance remembers when it last wrote "last seen" for an account,
// so the (already throttled in SQL) UPDATE is not even sent again for 10 minutes:
// GET /api/auth/me no longer costs a second database round trip on every call.
const TOUCH_MEMORY_MS = 10 * 60 * 1000;
const lastTouched = new Map<string, string>();
const lastTouchedAt = new Map<string, number>();

export async function touchLastSeen(userId: string, country: string | null = null, version: string | null = null): Promise<void> {
  const key = `${country || ""}|${version || ""}`;
  const prev = lastTouched.get(userId);
  const stamp = lastTouchedAt.get(userId) || 0;
  if (prev === key && Date.now() - stamp < TOUCH_MEMORY_MS) return;
  if (lastTouched.size > 500) {
    lastTouched.clear();
    lastTouchedAt.clear();
  }
  lastTouched.set(userId, key);
  lastTouchedAt.set(userId, Date.now());
  // one statement for every combination: a missing country / version (null) never overwrites what is stored;
  // the row is written when the last "seen" is older than 30 minutes, or the country, or (v7.043) the version of the app changed
  await runWithColumnRetry(
    () => sql`
      UPDATE users SET
        last_seen_at = now(),
        last_country = COALESCE(${country}::text, last_country),
        app_version = COALESCE(${version}::text, app_version)
      WHERE id = ${userId}
        AND (last_seen_at IS NULL OR last_seen_at < now() - interval '30 minutes'
             OR (${country}::text IS NOT NULL AND last_country IS DISTINCT FROM ${country}::text)
             OR (${version}::text IS NOT NULL AND app_version IS DISTINCT FROM ${version}::text))
    `,
  );
}
