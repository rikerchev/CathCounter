// v6.130 — the lifetime of a sign-in on this device (the server side: server/lib/sessionPolicy.ts).
//
//  * An administrator, merchant or advertiser gets a token that lives until 24:00 (Sofia time) and carries dl = 1. There is no idle logout:
//    the person is signed out at that 24:00 only if the platform was NOT used in the last hour of the day (23:00-24:00). The first activity
//    in that hour (a click, a key, a touch, scrolling, a live screen following a race, a running fishing session, or the sign-in itself)
//    asks the server for a renewal (POST /api/auth/refresh), which then lives until the next 24:00; the check is repeated the next night.
//    The app signs the person out at the end of the token by itself (a timer set for the exact second, plus the 30-second check and a
//    check when the tab comes back).
//  * An ordinary user gets a long token ("Stay signed in" - 90 days, otherwise 12 hours) that is renewed while the app is used, and one
//    device only (a newer sign-in elsewhere replaces this one).
//  Everything here is plain browser code: no request is made unless a renewal is due.

const LEGACY_SHORT_TOKEN_MAX_S = 3720; // the 1-hour token of 6.130-6.134 (no dl claim): it still ends the sign-in when it runs out
const RENEW_LONG_AFTER_MS = 7 * 24 * 3600 * 1000; // a long token: once a week while the app is used
const ACTIVE_WITHIN_MS = 5 * 60 * 1000; // "uses the app" = the last activity was in the last 5 minutes
const CHECK_EVERY_MS = 30 * 1000;
const LAST_HOUR_MS = 3600 * 1000; // the last hour before the end of a day token
export const LOGOUT_REASON_KEY = "catchcount_logout_reason";

// the content of the token of this device (no check of the signature: the server does that)
export function tokenInfo() {
  try {
    const tok = localStorage.getItem("token");
    if (!tok) return null;
    const part = tok.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))
        .split("")
        .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join(""),
    );
    const p = JSON.parse(json);
    if (!p || !p.exp || !p.iat) return null;
    return { iat: Number(p.iat), exp: Number(p.exp), sid: p.sid || null, rm: p.rm, daily: p.dl === 1, limited: p.dl === 1 || Number(p.exp) - Number(p.iat) <= LEGACY_SHORT_TOKEN_MAX_S };
  } catch {
    return null;
  }
}

// an ordinary user whose account is limited to one device (the token carries the session id)
export function isSingleDeviceToken() {
  const info = tokenInfo();
  return !!(info && info.sid && !info.limited);
}

// the reason shown on the sign-in page after the app signed the person out by itself
export function reasonForEnd(now = Date.now()) {
  const info = tokenInfo();
  if (info && now >= info.exp * 1000) return info.limited ? "daily" : "expired";
  return "replaced";
}
export function rememberLogoutReason(reason) {
  try {
    sessionStorage.setItem(LOGOUT_REASON_KEY, reason);
  } catch {
    // ignore
  }
}
export function takeLogoutReason() {
  try {
    const r = sessionStorage.getItem(LOGOUT_REASON_KEY);
    if (r) sessionStorage.removeItem(LOGOUT_REASON_KEY);
    return r || "";
  } catch {
    return "";
  }
}

// something outside this file that counts as activity (src/lib/sessionStore.js registers "a fishing session is running")
let busyProbe = () => false;
export function setBusyProbe(fn) {
  busyProbe = typeof fn === "function" ? fn : () => false;
}
const isBusy = () => {
  try {
    return !!busyProbe();
  } catch {
    return false;
  }
};

let lastActivity = Date.now();
// the person is using the app (also called by the screens that follow something live, e.g. the live race of an organizer)
export function markActivity() {
  lastActivity = Date.now();
}

/**
 * Starts watching: renews the token while the app is used and signs out when it has run out.
 * refresh(): () => Promise<void> (asks the server for a new token and stores it); onExpired(reason): signs the person out.
 * Returns the function that stops it.
 */
export function startAuthKeepAlive({ refresh, onExpired, now = () => Date.now() }) {
  let busy = false;
  let lastTry = 0;
  let endTimer = null;
  // a token of an administrator / merchant / advertiser ends at an exact moment (24:00 at the latest): look at it then, not up to 30 seconds later
  const armEndTimer = (info) => {
    if (endTimer) clearTimeout(endTimer);
    endTimer = null;
    if (!info || !info.limited) return;
    const ms = info.exp * 1000 - now() + 300;
    if (ms > 0 && ms < 27 * 3600 * 1000) endTimer = setTimeout(() => maybeRenew(), ms);
  };
  const maybeRenew = async () => {
    const info = tokenInfo();
    armEndTimer(info);
    if (!info) return;
    const t = now();
    if (t >= info.exp * 1000) {
      // the token of an administrator / merchant / advertiser: its end is the end of the sign-in (the person was not active in the last
      // hour, otherwise it would have been renewed). Not while a fishing session is running (it may be offline by a lake): the first answer
      // 401 of the server ends it then. A long token (an ordinary user) is always left to the server (see AuthContext).
      if (info.limited && !isBusy()) onExpired("daily");
      return;
    }
    if (info.limited) {
      // a day token: nothing to do before the last hour of its day; in that hour the first activity (or a running fishing session) carries
      // the sign-in over the midnight - the server gives a token that lives until the next 24:00
      const windowStart = info.exp * 1000 - LAST_HOUR_MS;
      if (t < windowStart) return;
      if (busy || t - lastTry < 10 * 1000) return;
      if (!(lastActivity >= windowStart || isBusy())) return;
      busy = true;
      lastTry = t;
      try {
        await refresh();
      } catch {
        // a 401 is handled by the global handler, anything else is tried again later
      } finally {
        busy = false;
      }
      return;
    }
    if (busy || t - lastTry < 10 * 1000) return;
    if (t - lastActivity > ACTIVE_WITHIN_MS) return; // nobody is using the app: let the token run out
    if (lastActivity < (info.iat + 1) * 1000) return; // nothing was done since this token was issued: no reason to extend it
    const age = t - info.iat * 1000;
    if (age < RENEW_LONG_AFTER_MS) return;
    busy = true;
    lastTry = t;
    try {
      await refresh();
    } catch {
      // a 401 is handled by the global handler, anything else is tried again later
    } finally {
      busy = false;
    }
  };
  const onEvent = () => {
    lastActivity = now();
    // a click in the last hour of a day token (or just before a token runs out) must not wait for the 30-second timer
    const info = tokenInfo();
    if (info && info.exp * 1000 - now() < (info.limited ? LAST_HOUR_MS : 5 * 60 * 1000)) maybeRenew();
  };
  const events = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"];
  events.forEach((e) => window.addEventListener(e, onEvent, { capture: true, passive: true }));
  const id = setInterval(maybeRenew, CHECK_EVERY_MS);
  const onVisible = () => {
    if (!document.hidden) maybeRenew();
  };
  document.addEventListener("visibilitychange", onVisible);
  lastActivity = now();
  maybeRenew();
  return () => {
    events.forEach((e) => window.removeEventListener(e, onEvent, { capture: true }));
    clearInterval(id);
    if (endTimer) clearTimeout(endTimer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
