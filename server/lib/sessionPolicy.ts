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
//    v6.134 — and a hard end of the day: such a token never lives past 24:00 (Europe/Sofia), and a renewal never moves the end
//    beyond it. Whoever is still working at midnight is signed out and signs in again (the token then carries dl = 1).
//  * "Stay signed in" (the default at sign-in): an ordinary user's token lasts REMEMBER_DAYS and is renewed while the app is used;
//    without it NO_REMEMBER_HOURS.
export const IDLE_LOGOUT_SECONDS = 3600;
export const IDLE_TOKEN_SLACK_SECONDS = 120;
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

/** How long a new / renewed token of a privileged account lives: an hour, but not beyond 24:00. */
export function privilegedLifetime(nowMs: number = Date.now()): { seconds: number; daily: boolean } {
  const left = Math.max(1, Math.floor((nextMidnightMs(nowMs) - nowMs) / 1000));
  return left < IDLE_LOGOUT_SECONDS ? { seconds: left, daily: true } : { seconds: IDLE_LOGOUT_SECONDS, daily: false };
}

function privilegedToken(base: AuthTokenPayload): string {
  const { seconds, daily } = privilegedLifetime();
  return signToken(daily ? { ...base, dl: 1 } : base, `${seconds}s`);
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
