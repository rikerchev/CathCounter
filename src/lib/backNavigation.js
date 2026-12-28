// v3.121 — "Back" follows the MENU HIERARCHY, not the list of pages visited.
//
// Before, the device/browser back button simply returned to whatever page was
// open before (Statistics → Sessions → Statistics → …), so after moving
// around a few times it bounced between sibling pages and never reached the
// menu. Now every page has one parent:
//   • a page inside a submenu (Дневник, Подготовка, Моят бизнес …) → the menu with that
//     submenu expanded (Home + `openMenuGroup`, see Layout.jsx);
//   • v7.003 — on a phone that menu is its own step: Back from the menu (the open drawer) shows the Табло
//     (HierarchicalBack.jsx puts a plain Home under the menu entry);
//   • a detail page → the page it was opened from (v7.045: catch details opened from "Сесии" go back to
//     "Сесии", from the Табло back to the Табло, otherwise to "История на уловите"; edit → details);
//   • any other menu page → Home;
//   • Home → nothing (back leaves the app, as usual).
// HierarchicalBack.jsx applies this to the browser's back button.

// Pages that live inside a collapsible submenu → which submenu.
// v7.001 — the groups of the new menu (menuCatalog.js): Дневник, Подготовка, Състезания, Места и партньори,
// Моят бизнес, Администрация, Реклами (админ). Back from any of their pages opens that submenu.
const SUBMENU_OF = {
  // v7.003 — the pages the headers of "Състезания" and "Моят бизнес" open belong to those menus too
  "/competitions": "competitions",
  "/approved-merchants": "business",
  "/catch-history": "diary",
  "/sessions": "diary",
  "/statistics": "diary",
  "/personal-best": "diary",
  "/locations": "diary",
  "/be-prepared": "prepare",
  "/bait-inventory": "prepare",
  "/inventory/base-items": "prepare",
  "/inventory/my-inventory": "prepare",
  "/competition-live": "competitions",
  "/leagues": "competitions",
  "/water-bodies": "places",
  "/sector-reservations": "places",
  "/commercial-venues": "places",
  "/advertisers": "places",
  "/water-body-management": "business",
  "/trader-venues": "business",
  "/trader-advertisers": "business",
  "/advertise": "business",
  "/my-ad-requests": "business",
  "/admin-users": "admin",
  "/admin-role-requests": "admin",
  "/admin-setup": "admin",
  "/admin-traffic": "admin",
  "/admin-registrations": "admin",
  "/admin-sponsors": "admin",
  "/admin-emails": "admin",
  "/admin-data-export": "admin",
  "/admin-translations": "admin",
  "/custom-ads": "adsAdmin",
  "/admin-ad-slots": "adsAdmin",
  "/admin-ad-requests": "adsAdmin",
};

// Every page inside the main <Layout> (the routes in App.jsx). Anything else
// (login, register, terms, 404 …) keeps the browser's normal back behaviour.
const APP_PAGES = new Set([
  "/",
  "/active-session", "/be-prepared", "/log-catch", "/catch-history", "/sessions", "/catch-details",
  "/edit-catch", "/statistics", "/locations", "/personal-best", "/profile",
  "/commercial-venues", "/water-bodies", "/approved-merchants", "/water-body-request", "/merchant-request",
  "/competitions", "/leagues", "/sector-reservations", "/contact-us", "/app-settings",
  "/admin-users", "/admin-traffic", "/admin-setup", "/admin-role-requests",
  "/admin-data-export", "/admin-translations",
  ...Object.keys(SUBMENU_OF),
]);

export function isAppPage(pathname) {
  return APP_PAGES.has(pathname);
}

/**
 * The parent of a page, as `{ to, state }` for navigate(), or null when the
 * page has none (Home) or isn't one of the app's menu pages.
 */
// v7.045 — where the page of a catch was opened from. HierarchicalBack.jsx writes it when the catch page is opened
// from another page of the app, and "back" from the catch page (and, one step later, from the page it came from) follows
// the menu again: catch → Сесии → submenu Дневник → Табло. It is kept per catch id, so an old value never misleads.
const ORIGIN_KEY = "ccCatchOrigin";
const NO_ORIGIN = new Set(["/catch-details", "/edit-catch", "/log-catch"]);

export function catchIdOf(search = "") {
  return new URLSearchParams(search).get("id") || "";
}

export function rememberCatchOrigin(fromPath, fromSearch, catchSearch) {
  const id = catchIdOf(catchSearch);
  if (!id || NO_ORIGIN.has(fromPath) || !isAppPage(fromPath)) return;
  try { sessionStorage.setItem(ORIGIN_KEY, JSON.stringify({ id, to: `${fromPath}${fromSearch || ""}` })); } catch { /* ignore */ }
}

export function forgetCatchOrigin() {
  try { sessionStorage.removeItem(ORIGIN_KEY); } catch { /* ignore */ }
}

export function catchOriginFor(catchSearch = "") {
  try {
    const o = JSON.parse(sessionStorage.getItem(ORIGIN_KEY) || "null");
    if (o && o.id && o.id === catchIdOf(catchSearch) && typeof o.to === "string") return o.to;
  } catch { /* ignore */ }
  return null;
}

export function parentOf(pathname, search = "", catchOrigin = null) {
  if (!isAppPage(pathname) || pathname === "/") return null;

  const group = SUBMENU_OF[pathname];
  if (group) return { to: "/", state: { openMenuGroup: group } };

  if (pathname === "/catch-details") {
    // the page the catch was opened from ("/" = the Табло; "/" has no menu state, the parent of a menu page has)
    if (catchOrigin && catchOrigin !== "/catch-details") return { to: catchOrigin, state: null };
    return { to: "/catch-history", state: null };
  }
  if (pathname === "/edit-catch") {
    const id = new URLSearchParams(search).get("id");
    return { to: id ? `/catch-details?id=${encodeURIComponent(id)}` : "/catch-history", state: null };
  }
  return { to: "/", state: null };
}

/** The chain Home → … → page, used to give a freshly opened deep link a stack. */
export function ancestorsOf(pathname, search = "") {
  const chain = [];
  let cur = parentOf(pathname, search);
  while (cur) {
    chain.unshift(cur);
    const [p, q] = cur.to.split("?");
    cur = parentOf(p, q ? `?${q}` : "");
  }
  return chain;
}
