// v7.046 — "Сесии": when a catch is opened from a session and the user comes back, the page shows the same session opened
// (and the same day, if one was picked in the calendar) at the catch that was looked at — not a closed list from the top.
// The state is written when a catch is opened and read ONCE on coming back: it is kept in sessionStorage of the tab for at most
// 15 minutes and removed by `forgetSessionsView()` as soon as the page has used it, so opening "Сесии" from the menu later shows
// the usual closed list.
const KEY = "ccSessionsView";
const MAX_AGE_MS = 15 * 60 * 1000;

export function saveSessionsView({ sessionKey, catchId, date }, now = Date.now()) {
  if (sessionKey == null || sessionKey === "") return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({
      sessionKey: String(sessionKey),
      catchId: catchId == null ? null : String(catchId),
      date: date || null, // YYYY-MM-DD of the day picked in the calendar, or null
      at: now,
    }));
  } catch { /* storage unavailable */ }
}

/** The saved state, or null when there is none / it is too old / it is broken. Does not remove it. */
export function peekSessionsView(now = Date.now()) {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (!v || typeof v.sessionKey !== "string" || !v.sessionKey) return null;
    if (typeof v.at !== "number" || now - v.at > MAX_AGE_MS || now < v.at) return null;
    return {
      sessionKey: v.sessionKey,
      catchId: typeof v.catchId === "string" ? v.catchId : null,
      date: typeof v.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : null,
    };
  } catch { return null; }
}

export function forgetSessionsView() {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function dayKey(d) {
  if (!(d instanceof Date) || isNaN(d)) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function dateFromDayKey(k) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k || "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d) ? null : d;
}
