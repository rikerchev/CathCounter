// v7.017 - the names of the pages (menus) a signed-in user opens are sent to the server in small batches.
// The administrator sees them in "Управление на потребители" (what ONE user opens) - for the security of the platform
// (protection against copying, terms section 19) and to see which menus are really used. Described in the terms, section 20.
//
// Only the page NAME inside the app (e.g. /active-session) is sent - never the query string, the content of a page or a location.
// Best effort: a failed send is dropped, nothing is retried, nothing is shown to the user. The demo mode sends nothing.
import { isDemoMode } from "@/lib/demo/demoMode";

export const NAV_FLUSH_MS = 60 * 1000; // at most one request a minute while the user moves between pages
export const NAV_MAX_QUEUE = 25;
export const NAV_SAME_PAGE_MS = 3000; // the same page twice within 3 s (a re-render, a double tap) counts once

let sender = null; // (items, {keepalive}) => Promise ; set by the app (see App.jsx) or by a test
let queue = [];
let timer = null;
let lastPath = "";
let lastAt = 0;
let now = () => Date.now();

export function setNavSender(fn) { sender = fn; }
export function _setClock(fn) { now = fn; }
export function _reset() {
  queue = [];
  if (timer) clearTimeout(timer);
  timer = null; lastPath = ""; lastAt = 0; sender = null; now = () => Date.now();
}
export function queuedCount() { return queue.length; }

function schedule() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; flushNav(); }, NAV_FLUSH_MS);
}

export function trackPage(pathname) {
  if (!sender) return;
  try { if (isDemoMode()) return; } catch { /* no demo flag - go on */ }
  const p = typeof pathname === "string" && pathname.startsWith("/") ? pathname : "/";
  const t = now();
  if (p === lastPath && t - lastAt < NAV_SAME_PAGE_MS) return;
  lastPath = p; lastAt = t;
  queue.push({ p, at: t });
  if (queue.length >= NAV_MAX_QUEUE) flushNav();
  else schedule();
}

export function flushNav({ keepalive = false } = {}) {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!sender || queue.length === 0) return;
  const t = now();
  const batch = queue.splice(0, 30).map(({ p, at }) => ({ p, ago: Math.max(0, Math.round((t - at) / 1000)) }));
  try {
    const r = sender(batch, { keepalive });
    if (r && typeof r.catch === "function") r.catch(() => {});
  } catch { /* best effort */ }
  if (queue.length > 0) schedule();
}

// sign-out: what was not sent yet is dropped, a following user must not inherit it
export function clearNav() {
  queue = [];
  if (timer) { clearTimeout(timer); timer = null; }
  lastPath = ""; lastAt = 0;
}
