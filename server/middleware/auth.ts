import { sql } from "../db.js";
import { verifyToken } from "../lib/jwt.js";
import { ensureNotifyColumn } from "../lib/competitionNotify.js";
import { LEGACY_PRIVILEGED_MAX_SECONDS, PRIVILEGED_MAX_SECONDS, isPrivilegedUser } from "../lib/sessionPolicy.js";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string | null;
  // v3.03 — the registering/registered user's own phone number, so an
  // organizer always has a direct-contact option (see routes/auth.ts's
  // "register" action and Register.jsx). null on accounts created before
  // this existed, or while the migration below hasn't been applied yet.
  phone: string | null;
  role: "user" | "admin" | "water_owner" | "advertiser";
  roles: string[];
  country: string | null;
  menu_group_id: string | null;
  email_verified: boolean;
  created_at: string;
  updated_at: string;
  // v2.68 — QR referral system: null until the account has ever earned
  // referral-based ad-free premium; see routes/referrals.ts.
  premium_until: string | null;
  // v3.160 — the app language the user last used (see routes/auth.ts PUT /me and
  // src/hooks/useLanguageSync.js); for marketing / reminder e-mails. null until
  // the account has opened the app on v3.160+ (or while the migration is pending).
  language: string | null;
  // v3.165 — false = the user switched the new-competition announcements off
  // (Профил → Известия за състезания, or the link in the e-mail). Default true.
  notify_competitions: boolean;
  // v6.024 — false = the administrator switched the organizer alerts of the competitions off (Профил). Default true.
  notify_organizer: boolean;
  // v2.98 — null until the account has accepted the Terms & Conditions at
  // least once; App.jsx blocks the whole app behind TermsGate.jsx until this
  // is set. See routes/auth.ts's "accept-terms" action.
  terms_accepted_at: string | null;
  // v3.05 — true only while the v3.03-user-phone migration hasn't been
  // applied yet, so App.jsx's PhoneGate.jsx can tell "no column yet" (don't
  // gate — nobody could save a phone anyway, admin included) apart from
  // "column exists but this account has no phone" (do gate). Deliberately
  // NOT a sentinel string on `phone` itself (unlike terms_accepted_at's
  // "pending-migration") — that would show up as literal text in
  // Profile.jsx's phone field.
  phone_migration_pending?: boolean;
  // v7.039 - false = the account has NO password (it was made with Google): App.jsx asks for one once (SetPasswordGate.jsx) so the person can
  // also sign in with e-mail and password (the Android app cannot use Google sign-in). Never the hash itself.
  has_password?: boolean;
}

const BASE_USER_COLUMNS = [
  "id", "email", "full_name", "role", "roles", "country", "menu_group_id",
  "email_verified", "created_at", "updated_at",
];

// Columns whose code (git push, automatic on Vercel) and schema change
// (Admin → Настройка → База данни, a manual click — see adminMigrations.ts)
// deploy as two separate steps. Selecting one of these can 500 for a window
// after the code deploys until the admin applies its migration; each is
// probed independently below (rather than falling back to ALL-or-nothing)
// so e.g. a pending v3.03 (phone) migration doesn't also blank out an
// already-applied v2.98 (terms_accepted_at) for every request in that gap.
const OPTIONAL_USER_COLUMNS = ["premium_until", "terms_accepted_at", "phone", "language", "notify_competitions", "notify_organizer"] as const;
type OptionalUserColumn = (typeof OPTIONAL_USER_COLUMNS)[number];

function defaultForMissing(col: OptionalUserColumn): string | boolean | null {
  // Non-null sentinel for terms_accepted_at specifically: with the column
  // not migrated yet, `null` would force EVERY account through TermsGate.jsx
  // the instant this code deploys, well before the admin has had a chance to
  // click "Приложи обновление" — worse than just not enforcing acceptance yet.
  if (col === "notify_competitions" || col === "notify_organizer") return true;
  return col === "terms_accepted_at" ? "pending-migration" : null;
}

let notifyColumnTried = false;

// v6.074 — the same value as lib/jwt.ts passwordFingerprint(): the first 16 hex characters of SHA-256 of the stored password hash
const PASSWORD_FP_SQL = "left(encode(sha256(convert_to(coalesce(password_hash, ''), 'UTF8')), 'hex'), 16) AS pw_fp";

// v6.130 — the single-device session id of an ordinary user (see lib/sessionPolicy.ts); the column exists after the migration v6.130-single-device
const SESSION_SID_SQL = "session_sid AS sess_sid";

// v7.039 - does the account have a password? (true/false only, the hash never leaves the server)
const HAS_PASSWORD_SQL = "(password_hash IS NOT NULL AND password_hash <> '') AS has_password";

async function selectUser(id: string, skip: OptionalUserColumn[], withSid = true): Promise<{ user: AuthUser; fp: string; sid: string | null } | null> {
  const columns = [...BASE_USER_COLUMNS, ...OPTIONAL_USER_COLUMNS.filter((c) => !skip.includes(c)), PASSWORD_FP_SQL, HAS_PASSWORD_SQL, ...(withSid ? [SESSION_SID_SQL] : [])];
  try {
    const rows = await sql.unsafe<(AuthUser & { pw_fp?: string; sess_sid?: string | null })[]>(
      `SELECT ${columns.join(", ")} FROM users WHERE id = $1`,
      [id],
    );
    const row = rows[0];
    if (!row) return null;
    const { pw_fp, sess_sid, ...rest } = row;
    const result = { ...rest } as AuthUser;
    for (const c of skip) {
      (result as unknown as Record<string, unknown>)[c] = defaultForMissing(c);
      if (c === "phone") result.phone_migration_pending = true;
    }
    return { user: result, fp: String(pw_fp ?? ""), sid: sess_sid ? String(sess_sid) : null };
  } catch (e) {
    // v6.130 — the migration that adds users.session_sid is not applied yet: ask again without it
    if (withSid && e instanceof Error && /session_sid/.test(e.message)) return selectUser(id, skip, false);
    // Postgres reports one missing column per error — recurse, dropping
    // exactly that column from the next attempt, until the select succeeds
    // or the error is something else entirely (rethrown as-is).
    const missing = OPTIONAL_USER_COLUMNS.find(
      (c) => !skip.includes(c) && e instanceof Error && new RegExp(c).test(e.message),
    );
    if ((missing === "notify_competitions" || missing === "notify_organizer") && !notifyColumnTried) {
      // v3.165 — add the column once per server instance instead of failing
      // this probe (and retrying without it) on every single request.
      notifyColumnTried = true;
      if (await ensureNotifyColumn()) return selectUser(id, skip, withSid);
    }
    if (missing) return selectUser(id, [...skip, missing], withSid);
    throw e;
  }
}

/**
 * Reads the user fresh from the DB on every request (rather than trusting
 * the JWT's embedded role) so a role change or ban takes effect immediately
 * instead of waiting for the token to expire.
 */
export async function getUserFromRequest(req: Request): Promise<AuthUser | null> {
  const header = req.headers.get("authorization") || "";
  const [, token] = header.match(/^Bearer (.+)$/) || [];
  if (!token) return null;

  const payload = verifyToken(token);
  if (!payload) return null;

  const found = await selectUser(payload.sub, []);
  if (!found) return null;
  // v6.074 — a token issued for a password that has since been changed (reset) is no longer valid. Tokens made before 6.074 carry
  // no fingerprint and are accepted until they expire (30 days) or JWT_SECRET is changed.
  if (payload.pv !== undefined && payload.pv !== found.fp) return null;
  // v6.130 — administrators, merchants and advertisers: only the tokens of the new kind; an older long token is not accepted any more.
  // v6.135/6.136 - that kind is the token that lives until a 24:00 (dl = 1, at most PRIVILEGED_MAX_SECONDS); a 1-hour token of 6.130-6.134
  // still works until it runs out. Everybody else: ONE device - a token whose
  // session id is not the current one of the account was replaced by a newer sign-in (a token of before 6.130 has no session id and
  // stops working as soon as the account signs in anywhere, after the migration).
  if (isPrivilegedUser(found.user)) {
    const life = (payload.exp ?? 0) - (payload.iat ?? 0);
    if (!(life > 0 && life <= (payload.dl === 1 ? PRIVILEGED_MAX_SECONDS : LEGACY_PRIVILEGED_MAX_SECONDS))) return null;
  } else if (found.sid) {
    if (payload.sid !== found.sid) return null;
  }
  return found.user;
}

// `role` (singular, legacy/primary) and `roles` (array, supports someone
// being e.g. both water_owner and advertiser) can both grant admin — this is
// the one place that checks both, everywhere else should call this instead
// of comparing `user.role === "admin"` directly.
export function isAdmin(user: AuthUser | null): boolean {
  return user?.role === "admin" || (user?.roles ?? []).includes("admin");
}
