import { randomBytes } from "node:crypto";
import { sql } from "../db.js";
import { passwordFingerprint, signToken, type AuthTokenPayload } from "./jwt.js";

// v6.130 — who may be signed in on several devices, and for how long a sign-in lasts.
//
//  * An ordinary user (anyone who is not an administrator, a merchant or an advertiser) has ONE device: every sign-in makes a new
//    session id (users.session_sid) that the token carries; an older token of the same account stops working at once
//    ("the newest sign-in wins"). Needs the migration v6.130-single-device; until it is applied nothing changes for these users.
//  * An administrator / merchant ("water_owner") / advertiser may be signed in on several devices, but a token lives only
//    IDLE_LOGOUT_SECONDS (1 hour) and is renewed (POST /api/auth/refresh) only while the person really uses the app (the app
//    asks for it on a click / key / touch, never from its background polling). One hour without activity = signed out, so an
//    abandoned open tab stops asking the server.
//  * "Stay signed in" (the default at sign-in): an ordinary user's token lasts REMEMBER_DAYS and is renewed while the app is used;
//    without it NO_REMEMBER_HOURS.
export const IDLE_LOGOUT_SECONDS = 3600;
export const IDLE_TOKEN_SLACK_SECONDS = 120;
export const REMEMBER_DAYS = 90;
export const NO_REMEMBER_HOURS = 12;

const PRIVILEGED_ROLES = ["admin", "water_owner", "advertiser"];

export function isPrivilegedUser(u: { role?: string | null; roles?: string[] | null } | null | undefined): boolean {
  if (!u) return false;
  if (u.role && PRIVILEGED_ROLES.includes(u.role)) return true;
  return Array.isArray(u.roles) && u.roles.some((r) => PRIVILEGED_ROLES.includes(r));
}

type SessionUser = {
  id: string;
  email: string;
  role: string;
  roles?: string[] | null;
  password_hash?: string | null;
};

/** A new sign-in: the token of the session (and, for an ordinary user, the new single-device session id). */
export async function issueSession(u: SessionUser, opts: { remember?: boolean } = {}): Promise<string> {
  const remember = opts.remember !== false;
  const base: AuthTokenPayload = { sub: u.id, email: u.email, role: u.role, pv: passwordFingerprint(u.password_hash) };
  if (isPrivilegedUser(u)) return signToken(base, `${IDLE_LOGOUT_SECONDS}s`);
  let sid: string | undefined = randomBytes(12).toString("hex");
  try {
    await sql`UPDATE users SET session_sid = ${sid} WHERE id = ${u.id}`;
  } catch {
    // the column is not there yet (migration v6.130 not applied): the old behaviour, a token without a session id
    sid = undefined;
  }
  return signToken({ ...base, sid, rm: remember ? 1 : 0 }, remember ? `${REMEMBER_DAYS}d` : `${NO_REMEMBER_HOURS}h`);
}

/** The same session, a new lifetime (POST /api/auth/refresh): the session id of an ordinary user stays. */
export function renewSession(u: { id: string; email: string; role: string; roles?: string[] | null }, old: AuthTokenPayload): string {
  const base: AuthTokenPayload = { sub: u.id, email: u.email, role: u.role, pv: old.pv };
  if (isPrivilegedUser(u)) return signToken(base, `${IDLE_LOGOUT_SECONDS}s`);
  const remember = old.rm !== 0;
  return signToken({ ...base, sid: old.sid, rm: remember ? 1 : 0 }, remember ? `${REMEMBER_DAYS}d` : `${NO_REMEMBER_HOURS}h`);
}
