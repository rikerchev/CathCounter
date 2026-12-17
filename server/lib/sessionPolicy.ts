import { randomBytes } from "node:crypto";
import { sql } from "../db.js";
import { passwordFingerprint, signToken, type AuthTokenPayload } from "./jwt.js";

// v6.130 — who may be signed in on several devices, and for how long a sign-in lasts.
//
//  * An ordinary user (anyone who is not an administrator, a merchant or an advertiser) has ONE device: every sign-in makes a new
//    session id (users.session_sid) that the token carries; an older token of the same account stops working at once
//    ("the newest sign-in wins"). Needs the migration v6.130-single-device; until it is applied nothing changes for these users.
//  * An administrator / merchant ("water_owner") / advertiser may be signed in on several devices. v6.136: no idle logout in the day; the
//    only automatic sign-out is at 24:00 (Europe/Sofia), and only for who did NOT use the platform in the last hour of the day
//    (23:00-24:00). A token lives until the next 24:00; a sign-in or a renewal (POST /api/auth/refresh, which the app asks for on the
//    first activity of the person in the last hour) made in that last hour lives until the 24:00 AFTER it, so whoever is active
//    stays signed in and is checked again the next midnight. Such a token always carries dl = 1.
//    Before 6.135 these tokens lived 1 hour and were renewed while the app was used: a token like that, issued before the deploy,
//    still works until it runs out (at most an hour).
//  * "Stay signed in" (the default at sign-in): an ordinary user's token lasts REMEMBER_DAYS and is renewed while the app is used;
//    without it NO_REMEMBER_HOURS.
// the last hour of the day: a sign-in / renewal made in it carries the session over the midnight
export const LAST_HOUR_SECONDS = 3600;
// the longest lifetime the server accepts for a privileged token: the last hour + a whole day (25 h when the clocks go back) = 26 h, + a margin
export const PRIVILEGED_MAX_SECONDS = 27 * 3600;
// a token of 6.130-6.134 (1 hour, no dl claim) is still accepted until it runs out
export const LEGACY_PRIVILEGED_MAX_SECONDS = 3600 + 120;
export const REMEMBER_DAYS = 90;
export const NO_REMEMBER_HOURS = 12;

// v6.134 — the day of an administrator / merchant / advertiser ends at midnight of this time zone
export const DAY_END_TZ = "Europe/Sofia";

// the offset of the zone from UTC (ms) at the moment `ms`; 2 hours if the runtime has no time-zone data
function zoneOffsetMs(ms: number, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(ms));
    const g = (t: string) => Number(parts.find((x) => x.type === t)?.value);
    const wall = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"), g("second"));
    if (!Number.isFinite(wall)) throw new Error("no zone data");
    return wall - Math.floor(ms / 1000) * 1000;
  } catch {
    return 2 * 3600 * 1000;
  }
}

/** The next midnight (00:00 of the following day) of the zone, as a UTC timestamp in ms. Always later than `nowMs`. */
export function nextMidnightMs(nowMs: number = Date.now(), tz: string = DAY_END_TZ): number {
  const off = zoneOffsetMs(nowMs, tz);
  const local = new Date(nowMs + off); // its UTC fields are the wall clock of the zone
  const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 0, 0, 0);
  const guess = wall - off;
  return wall - zoneOffsetMs(guess, tz); // the offset at midnight itself (a change of the clocks at midnight would be seen here)
}

/**
 * How long a new / renewed token of a privileged account lives: until the next 24:00; when it is made in the last hour of the day (the person
 * is using the platform right now) - until the 24:00 after that one.
 */
export function privilegedLifetime(nowMs: number = Date.now()): { seconds: number; carried: boolean } {
  const end = nextMidnightMs(nowMs);
  const carried = end - nowMs <= LAST_HOUR_SECONDS * 1000;
  const target = carried ? nextMidnightMs(end) : end;
  return { seconds: Math.max(1, Math.floor((target - nowMs) / 1000)), carried };
}

function privilegedToken(base: AuthTokenPayload): string {
  return signToken({ ...base, dl: 1 }, `${privilegedLifetime().seconds}s`);
}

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
  if (isPrivilegedUser(u)) return privilegedToken(base);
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
  if (isPrivilegedUser(u)) return privilegedToken(base);
  const remember = old.rm !== 0;
  return signToken({ ...base, sid: old.sid, rm: remember ? 1 : 0 }, remember ? `${REMEMBER_DAYS}d` : `${NO_REMEMBER_HOURS}h`);
}
