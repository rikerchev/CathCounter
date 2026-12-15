// v6.130 — the lifetime of a sign-in on this device (the server side: server/lib/sessionPolicy.ts).
//
//  * An administrator, merchant or advertiser gets a SHORT token (1 hour). The app renews it (POST /api/auth/refresh) only while the person really
//    uses the app (a click, a key, a touch, scrolling - never the background polling of the bell or the ads), so an abandoned tab
//    is signed out by the token itself after about an hour and stops asking the server.
//  * v6.134 - and a hard end of the day: the server never lets such a token live past 24:00 (Sofia time) and marks that token (dl = 1).
//    A running app is signed out at that moment (a timer set for the exact second, plus the 30-second check), with its own message.
//  * An ordinary user gets a long token ("Stay signed in" - 90 days, otherwise 12 hours) that is renewed while the app is used, and one
//    device only (a newer sign-in elsewhere replaces this one).
//  Everything here is plain browser code: no request is made unless a renewal is due.

const SHORT_TOKEN_MAX_S = 3720; // 1 h + the slack the server accepts
const RENEW_SHORT_AFTER_MS = 5 * 60 * 1000; // a short token is renewed when it is 5 min old and the person is active
const RENEW_LONG_AFTER_MS = 7 * 24 * 3600 * 1000; // a long token: once a week while the app is used
const ACTIVE_WITHIN_MS = 5 * 60 * 1000; // "uses the app" = the last activity was in the last 5 minutes
const CHECK_EVERY_MS = 30 * 1000;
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
    return { iat: Number(p.iat), exp: Number(p.exp), sid: p.sid || null, rm: p.rm, daily: p.dl === 1, short: Number(p.exp) - Number(p.iat) <= SHORT_TOKEN_MAX_S };
  } catch {
    return null;
  }
}

// an ordinary user whose account is limited to one device (the token carries the session id)
export function isSingleDeviceToken() {
  const info = tokenInfo();
  return !!(info && info.sid && !info.short);
}

// the reason shown on the sign-in page after the app signed the person out by itself
export function reasonForEnd(now = Date.now()) {
  const info = tokenInfo();
  if (info && now >= info.exp * 1000) return info.short ? (info.daily ? "daily" : "idle") : "expired";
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
  // v6.134 - a short token ends at an exact moment (at the latest 24:00): look at it then, not up to 30 seconds later
  const armEndTimer = (info) => {
    if (endTimer) clearTimeout(endTimer);
    endTimer = null;
    if (!info || !info.short) return;
    const ms = info.exp * 1000 - now() + 300;
    if (ms > 0 && ms < 2 * 3600 * 1000) endTimer = setTimeout(() => maybeRenew(), ms);
  };
  const maybeRenew = async () => {
    const info = tokenInfo();
    armEndTimer(info);
    if (!info) return;
    const t = now();
    if (t >= info.exp * 1000) {
      // a short token (administrator / merchant / advertiser) is the whole point: signed out. A long one (an ordinary user, who may be
      // offline by a lake) is left to the server: the first answer 401 ends it (see AuthContext), the local data stays available offline.
      if (info.short) onExpired(info.daily ? "daily" : "idle");
      return;
    }
    if (busy || t - lastTry < 10 * 1000) return;
    if (t - lastActivity > ACTIVE_WITHIN_MS) return; // nobody is using the app: let the token run out
    if (lastActivity < (info.iat + 1) * 1000) return; // nothing was done since this token was issued: no reason to extend it
    const age = t - info.iat * 1000;
    if (age < (info.short ? RENEW_SHORT_AFTER_MS : RENEW_LONG_AFTER_MS)) return;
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
    // a click just before the token runs out must not lose to the 30-second timer
    const info = tokenInfo();
    if (info && info.exp * 1000 - now() < 5 * 60 * 1000) maybeRenew();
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
