import React, { useState, useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation, Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Menu, X, Moon, Sun, ChevronDown, Globe, ExternalLink } from "lucide-react";
import { LanguageSelector, useLanguage } from "@/lib/i18n";
import { useAuth } from "@/lib/AuthContext";
import DemoBar from "@/components/DemoBar";
import { useTheme } from "@/hooks/useTheme";
import AdBanner from "@/components/AdBanner";
import BottomAdBanner from "@/components/BottomAdBanner";
import AdSenseLoader from "@/components/AdSenseLoader";
import InstallAppBanner from "@/components/InstallAppBanner";
import UpdateBanner from "@/components/UpdateBanner";
import SyncStatus from "@/components/SyncStatus";
import CompetitionPauseBanner from "@/components/CompetitionPauseBanner";
import CompetitionNoticeDialog from "@/components/CompetitionNoticeDialog";
import ScaleFishAlert from "@/components/ScaleFishAlert";
import NotificationsBell from "@/components/NotificationsBell";
import { APP_VERSION } from "@/lib/version";
import { publicSiteUrl } from "@/lib/publicSite";
import { hasRole } from "@/lib/roles";
import { useRodTimerMonitor } from "@/hooks/useRodTimerMonitor";
import useNativeBackState from "@/hooks/useNativeBackState";
import { useCompetitionAlerts } from "@/hooks/useCompetitionAlerts";
import { useKeepnetAlert } from "@/hooks/useKeepnetAlert";
import { useCompetitionLiveSync } from "@/hooks/useCompetitionLiveSync";
import { useLanguageSync } from "@/hooks/useLanguageSync";
import { parseMenuItems, isMenuItemAllowed } from "@/lib/menuItems";
import { DEFAULT_MENU_ORDER, GROUP_DEFS, normalizeMenuOrder, applyOrder } from "@/lib/menuOrder";
import { MENU_ITEMS, GROUP_ICONS, isItemVisible } from "@/lib/menuCatalog";

function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      onClick={toggleTheme}
      className="p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-accent transition-colors"
      aria-label="Toggle theme"
    >
      {theme === "dark" ? (
        <Sun className="w-5 h-5 text-amber-400" />
      ) : (
        <Moon className="w-5 h-5 text-slate-600" />
      )}
    </button>
  );
}

// v7.001 — "Моите реклами" is for the advertisers only. A Търговец who is not an advertiser has no ads
// of his own to see, so the entry would only confuse him. The advertiser records ("рекламодател")
// are created by a Търговец (MerchantRequest), so the role Рекламодател is not enough to know it:
// the menu asks once whether the user owns a record of kind "advertiser" and remembers the answer
// for the session. It asks again on the pages where the answer changes: the list of those records,
// the form for a new one and the overview of the user's records.
const ASK_AGAIN_PATHS = new Set(["/trader-advertisers", "/merchant-request", "/approved-merchants"]);
const ownsAdvertiserCache = new Map(); // the same answer when the browser storage is not available
function readOwns(key) {
  if (ownsAdvertiserCache.has(key)) return ownsAdvertiserCache.get(key);
  try { return sessionStorage.getItem(key); } catch { return null; }
}
function useOwnsAdvertiser(user, pathname) {
  const needs = Boolean(user) && hasRole(user, "water_owner") && !hasRole(user, "admin") && !hasRole(user, "advertiser");
  const key = user ? `cc_owns_adv_${user.id}` : "";
  const [owns, setOwns] = useState(() => readOwns(key) === "1");
  const refresh = ASK_AGAIN_PATHS.has(pathname);
  useEffect(() => {
    if (!needs) { setOwns(false); return undefined; }
    let cancelled = false;
    const cached = readOwns(key);
    // "yes" is trusted until the user opens the list of the advertiser records (a record may have been deleted);
    // "no" is asked again on the pages where a record is created or listed
    if (cached !== null && !(refresh && (cached === "0" || pathname === "/trader-advertisers"))) { setOwns(cached === "1"); return undefined; }
    base44.entities.Venue.filter({ created_by_id: user.id, merchant_kind: "advertiser" })
      .then((rows) => {
        if (cancelled) return;
        const yes = Array.isArray(rows) && rows.length > 0;
        setOwns(yes);
        ownsAdvertiserCache.set(key, yes ? "1" : "0");
        try { sessionStorage.setItem(key, yes ? "1" : "0"); } catch { /* the in-memory copy above is used */ }
      })
      .catch(() => { if (!cancelled) setOwns(false); });
    return () => { cancelled = true; };
  }, [needs, key, refresh, pathname, user?.id]);
  return needs ? owns : false;
}

function NavContent({ onNavigate, menuOrder, openGroup, ownsAdvertiser }) {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  // v3.121 / v7.001 — `openGroup` (the id of a group) expands that submenu on arrival: that's where the
  // back button leads from a page of the submenu (see src/lib/backNavigation.js).
  const [openGroups, setOpenGroups] = useState(() => (openGroup ? { [openGroup]: true } : {}));
  useEffect(() => {
    if (openGroup) setOpenGroups((prev) => (prev[openGroup] ? prev : { ...prev, [openGroup]: true }));
  }, [openGroup]);
  const setGroupOpen = (gid, value) => setOpenGroups((prev) => ({ ...prev, [gid]: value }));
  const [allowedPaths, setAllowedPaths] = useState([]);

  const isAdmin = hasRole(user, "admin");
  const order = menuOrder || DEFAULT_MENU_ORDER;

  useEffect(() => {
    async function fetchGroup() {
      if (!user || isAdmin || !user.menu_group_id) {
        setAllowedPaths([]);
        return;
      }
      try {
        const g = await base44.entities.MenuGroup.get(user.menu_group_id);
        setAllowedPaths(parseMenuItems(g?.menu_items));
      } catch {
        setAllowedPaths([]);
      }
    }
    fetchGroup();
  }, [user, isAdmin]);

  const ctx = { user, allowedPaths, isAdmin, ownsAdvertiser };
  const visible = MENU_ITEMS.filter((item) => isItemVisible(item, ctx));
  const mainItems = visible.filter((item) => !item.group && !item.profileItem);
  const profileItem = visible.find((item) => item.profileItem);
  const compAllowed = isMenuItemAllowed("/competitions", allowedPaths, isAdmin);

  const renderNavLink = (item) => {
    const { to, labelKey, icon: Icon, end } = item;
    return (
      <NavLink
        key={to}
        to={to}
        end={end}
        onClick={onNavigate}
        className={({ isActive }) =>
          `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors min-h-[38px] ${
            isActive
              ? "bg-cyan-50 text-cyan-700 dark:bg-accent dark:text-cyan-400"
              : "text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:text-muted-foreground dark:hover:bg-accent dark:hover:text-foreground"
          }`
        }
      >
        <Icon className="w-4 h-4" />
        {t(labelKey)}
      </NavLink>
    );
  };

  const groupHeaderClass =
    "flex items-center gap-2.5 px-3 py-2 w-full rounded-lg text-[13px] font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:text-muted-foreground dark:hover:bg-accent dark:hover:text-foreground transition-colors min-h-[38px]";
  const renderGroupBlock = (key, group) => (
    <div className="mt-1" key={key}>
      {group.to ? (
        // v4.029 — the group header itself opens its own page (e.g. "Моят бизнес" → all my records,
        // "Състезания" → the competitions) and expands the submenu; the chevron only folds / unfolds it.
        <div className="flex items-center">
          <NavLink
            to={group.to}
            onClick={() => { group.setOpen(true); if (onNavigate) onNavigate(); }}
            className={({ isActive }) =>
              `flex items-center gap-2.5 px-3 py-2 flex-1 min-w-0 rounded-lg text-[13px] font-medium transition-colors min-h-[38px] ${
                isActive
                  ? "bg-cyan-50 text-cyan-700 dark:bg-accent dark:text-cyan-400"
                  : "text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:text-muted-foreground dark:hover:bg-accent dark:hover:text-foreground"
              }`
            }
          >
            <group.icon className="w-4 h-4 shrink-0" />
            <span className="truncate">{group.label}</span>
          </NavLink>
          <button
            type="button"
            onClick={() => group.setOpen(!group.open)}
            aria-label={group.label}
            className="p-2.5 rounded-lg text-slate-500 hover:bg-slate-50 dark:text-muted-foreground dark:hover:bg-accent min-h-[38px]"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${group.open ? "rotate-180" : ""}`} />
          </button>
        </div>
      ) : (
        <button onClick={() => group.setOpen(!group.open)} className={groupHeaderClass}>
          <group.icon className="w-4 h-4" />
          {group.label}
          <ChevronDown className={`w-4 h-4 ml-auto transition-transform ${group.open ? "rotate-180" : ""}`} />
        </button>
      )}
      {group.open && group.items.length > 0 && (
        <div className="ml-4 mt-0.5 border-l border-slate-100 dark:border-border pl-2 space-y-0.5">
          {group.items.map((item) => renderNavLink(item))}
        </div>
      )}
    </div>
  );

  // v2.88 — display order (admin-configurable, see src/lib/menuOrder.js): the items WITHIN each submenu
  // are ordered by order.groups[<id>]; order.top (real item paths and "group:<id>" placeholders for whole
  // submenus) decides the top-level order. Anything not mentioned in `order` is still rendered —
  // appended at the end — so nothing is ever silently hidden by an out-of-date saved order.
  const groupConfig = (gid) => {
    const def = GROUP_DEFS.find((g) => g.id === gid);
    if (!def) return null;
    const items = applyOrder(visible.filter((it) => it.group === gid), order.groups[gid], (it) => it.to);
    // the header of "Състезания" opens the page of the competitions (when the user's menu group allows it);
    // the header of "Моят бизнес" opens the overview of all the user's records (water bodies, venues, advertisers)
    let to;
    if (gid === "competitions" && compAllowed) to = "/competitions";
    if (gid === "business" && (hasRole(user, "water_owner") || isAdmin)) to = "/approved-merchants";
    return {
      items, label: t(def.labelKey), icon: GROUP_ICONS[gid] || ChevronDown, to,
      open: Boolean(openGroups[gid]), setOpen: (v) => setGroupOpen(gid, v),
      showWhenEmpty: gid === "competitions" && compAllowed,
    };
  };

  const itemByPath = new Map(mainItems.map((item) => [item.to, item]));

  const renderSlot = (key) => {
    if (key.startsWith("group:")) {
      const group = groupConfig(key.slice("group:".length));
      if (!group || (group.items.length === 0 && !group.showWhenEmpty)) return null;
      return renderGroupBlock(key, group);
    }
    const item = itemByPath.get(key);
    return item ? renderNavLink(item) : null;
  };

  const orderedTopKeys = new Set(order.top);
  // Safety net: a visible main item whose path isn't in the saved/known order still shows up, at the end.
  const extraMainItems = mainItems.filter((item) => !orderedTopKeys.has(item.to));

  return (
    <nav className="flex flex-col gap-0.5 px-2.5 py-2">
      {order.top.map((key) => renderSlot(key))}
      {extraMainItems.map((item) => renderNavLink(item))}

      {profileItem && (
        <div className="mt-auto pt-2 border-t border-slate-100 dark:border-border">
          {renderNavLink(profileItem)}
        </div>
      )}

      {/* v5.002 — the public website (what Google sees), in the language of the app, in a new tab */}
      <a
        href={publicSiteUrl(lang)}
        target="_blank"
        rel="noopener"
        onClick={onNavigate}
        className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors min-h-[38px] text-cyan-700 hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-accent"
      >
        <Globe className="w-4 h-4" />
        {t("nav.publicSite")}
        <ExternalLink className="w-3 h-3 ml-auto opacity-60" />
      </a>
    </nav>
  );
}

export default function Layout() {
  const { t } = useLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);
  // v3.121 — set by the hierarchical back button (src/lib/backNavigation.js)
  // when leaving a page that belongs to a submenu: the menu opens with that
  // submenu expanded. Any other navigation closes the mobile menu.
  const location = useLocation();
  const openGroup = location.state?.openMenuGroup || null;
  // v7.001 — does the user own an advertiser record (decides whether "Моите реклами" is in the menu)
  const { user: menuUser } = useAuth();
  const ownsAdvertiser = useOwnsAdvertiser(menuUser, location.pathname);
  useEffect(() => {
    const isMobile = typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;
    setMobileOpen(Boolean(openGroup) && isMobile);
  }, [location.key, openGroup]);
  // v2.88 — admin-configurable menu order, fetched once here (not per
  // NavContent instance — there are two, desktop + mobile) and passed down.
  // Falls back to DEFAULT_MENU_ORDER (today's hand-authored order) until
  // the fetch resolves, and stays on it if nothing's been saved yet or the
  // request fails — never blocks rendering the menu.
  const [menuOrder, setMenuOrder] = useState(DEFAULT_MENU_ORDER);
  // v4.026 — height of the sticky top group (mobile header + top banners) as the
  // CSS variable --top-stack-h, so a page's own fixed "Запази" bar can stick
  // right below it (see PageSaveBar.jsx).
  const topStackRef = useRef(null);
  useEffect(() => {
    const el = topStackRef.current;
    if (!el) return undefined;
    const apply = () => document.documentElement.style.setProperty("--top-stack-h", `${el.offsetHeight}px`);
    apply();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useRodTimerMonitor();
  // v7.061 — the Back button of the Android application asks the page what it should do (see lib/nativeBack.js)
  useNativeBackState({ pathname: location.pathname, openGroup, mobileOpen, closeMenu: () => setMobileOpen(false), message: t("exit.pressAgain") });
  useCompetitionAlerts();
  useKeepnetAlert(); // v6.037 - the signal of a full keepnet
  useCompetitionLiveSync();
  useLanguageSync();

  useEffect(() => {
    let cancelled = false;
    base44.settings.getMenuOrder()
      .then((data) => { if (!cancelled) setMenuOrder(normalizeMenuOrder(data?.order)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (mobileOpen) {
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
      document.body.style.overflow = "hidden";
      document.body.style.paddingRight = scrollbarWidth + "px";
    } else {
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
    }
    return () => {
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
    };
  }, [mobileOpen]);

  // No overflow-x-hidden on the root div below — it's on html/body
  // (src/index.css) instead. An overflow value other than "visible" on a
  // wrapper div like this one breaks position:sticky for descendants (the
  // ad banner), even though the div never visibly scrolls on its own.
  return (
    <div className="min-h-screen bg-gradient-to-b from-sky-50 via-white to-cyan-50 dark:from-background dark:via-background dark:to-background">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col bg-white border-r border-slate-100 dark:bg-card dark:border-border">
        <Link to="/" className="flex items-center gap-2 px-5 py-4 border-b border-slate-100 dark:border-border hover:bg-slate-50 dark:hover:bg-accent transition-colors">
          {/* v3.66 — the app's real brand artwork (same fish used for the
              PWA/home-screen icon — see public/icon-192.png) instead of the
              generic lucide Fish glyph in a plain gradient square, so the
              in-app UI finally matches the icon shown everywhere else. */}
          <img src="/icon-192.png" alt={t("app.name")} className="w-9 h-9 rounded-xl object-cover shrink-0" />
          <span className="font-bold text-slate-800 dark:text-foreground">{t("app.name")}</span>
        </Link>
        <div className="flex-1 overflow-y-auto">
          <NavContent menuOrder={menuOrder} openGroup={openGroup} ownsAdvertiser={ownsAdvertiser} />
        </div>
        {/* v6.015 — two rows: the icons and the language on top, the terms and the version below (in one row they were
            wider than the 240 px sidebar and the terms link ran over the page) */}
        <div className="px-3 py-2 border-t border-slate-100 dark:border-border flex flex-col gap-1">
           <div className="flex items-center gap-2 min-w-0">
              <NotificationsBell />
              <ThemeToggle />
              <LanguageSelector className="min-w-0 flex-1 !min-h-[36px] !py-1.5 !px-2 text-xs" />
            </div>
            <div className="flex items-center justify-between gap-2">
              {/* v2.98 — always-reachable link to the Общи условия, next to
                  the app version, on both the desktop sidebar and the mobile
                  menu footer below. See src/pages/Terms.jsx. */}
              <span className="flex flex-wrap gap-x-2 min-w-0">
                <Link to="/terms" className="text-[10px] text-cyan-600 dark:text-cyan-400 hover:underline">
                  {t("nav.terms")}
                </Link>
                {/* v7.018 — the Privacy Policy (controller of the data, purposes, retention, security) */}
                <Link to="/privacy" className="text-[10px] text-cyan-600 dark:text-cyan-400 hover:underline">
                  {t("priv.nav")}
                </Link>
              </span>
              <span className="text-[10px] text-slate-400 dark:text-muted-foreground">v{APP_VERSION}</span>
            </div>
         </div>
        </aside>

      {/* Sticky top group: mobile header + top ad banners scroll and stick
          together as ONE unit (see AdBanner.jsx's own comment for why —
          this is what replaced a hardcoded pixel offset that assumed the
          header was always exactly one fixed height). `env(safe-area-
          inset-top)` padding lives on the header itself, inside this
          sticky wrapper, so its own background fills the notch/status-bar
          area on devices that have one, instead of leaving a transparent
          gap or letting content start underneath it.

          v3.32 — `lg:ml-60` added: on desktop the mobile header above is
          `lg:hidden`, so this wrapper used to contain only AdBanner, which
          has no offset of its own and was rendering edge-to-edge across the
          FULL window width — including the 240px column where the fixed
          sidebar (<aside>, just above, in normal flow with no z-index) also
          sits. Because this wrapper carries z-30, any banner tall enough
          (the AdSense "auto" unit especially — see AdSenseSlot.jsx) painted
          straight over the sidebar's logo and first nav links instead of
          appearing only in the content area to its right, exactly like
          <main> below (which already has this same `lg:ml-60`). */}
      <div ref={topStackRef} className="sticky top-0 z-30 lg:ml-60">
        <DemoBar />
        {/* v6.011 — the race is paused by the organizer: stop fishing */}
        <CompetitionPauseBanner />
        <header
          className="lg:hidden bg-white/80 backdrop-blur-md border-b border-slate-100 dark:bg-card/80 dark:border-border flex items-center justify-between px-4 pb-2"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.5rem)" }}
        >
          <Link to="/" className="flex items-center gap-2">
            {/* v3.66 — see the matching comment on the desktop sidebar's
                logo above. */}
            <img src="/icon-192.png" alt={t("app.name")} className="w-8 h-8 rounded-lg object-cover shrink-0" />
            <span className="font-bold text-slate-800 dark:text-foreground">{t("app.name")}</span>
          </Link>
          <div className="flex items-center gap-1">
             <NotificationsBell />
             <ThemeToggle />
             <button onClick={() => setMobileOpen(true)} className="p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-accent">
               <Menu className="w-5 h-5 text-slate-600 dark:text-muted-foreground" />
             </button>
           </div>
          </header>
        {/* Rendered once (not once per breakpoint) so the eligible-ads
            fetch/impression-tracking below it only ever runs a single time
            per page — on desktop the header above just takes no space
            (`lg:hidden`), and this sticks at top:0 on its own. */}
        <AdBanner />
      </div>

      {/* Mobile menu */}
      {/* z-[60]: must render above the fixed "Синхронизиране..." pill
          (SyncStatus, z-50) — otherwise that pill, which is centered at the
          bottom of the screen, visually sits on top of this panel's bottom
          area (where the language selector lives) and blocks clicks on it. */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-[60]">
          <div className="absolute inset-0 bg-black/30" onClick={() => setMobileOpen(false)} />
          <div className="absolute right-0 top-0 bottom-0 w-64 bg-white shadow-xl dark:bg-card flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-border flex-shrink-0">
              <span className="font-bold text-slate-800 dark:text-foreground">{t("nav.menu")}</span>
              <button onClick={() => setMobileOpen(false)} className="p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-accent">
                <X className="w-5 h-5 text-slate-600 dark:text-muted-foreground" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 min-h-0">
              <NavContent onNavigate={() => setMobileOpen(false)} menuOrder={menuOrder} openGroup={openGroup} ownsAdvertiser={ownsAdvertiser} />
            </div>
            <div className="px-5 py-3 border-t border-slate-100 dark:border-border flex-shrink-0 flex items-center justify-between gap-2">
              <LanguageSelector />
              <div className="flex flex-col items-end gap-0.5">
                <Link to="/terms" onClick={() => setMobileOpen(false)} className="text-[10px] text-cyan-600 dark:text-cyan-400 hover:underline">
                  {t("nav.terms")}
                </Link>
                <Link to="/privacy" onClick={() => setMobileOpen(false)} className="text-[10px] text-cyan-600 dark:text-cyan-400 hover:underline">
                  {t("priv.nav")}
                </Link>
                <span className="text-[10px] text-slate-400 dark:text-muted-foreground">v{APP_VERSION}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* paddingBottom reserves exactly as much room as the bottom ad
          stack currently occupies (0 when there isn't one) — see
          BottomAdBanner.jsx for how --bottom-ads-h gets set, so a fixed
          bottom banner never covers the last bit of page content. */}
      <main className="lg:ml-60" style={{ paddingBottom: "var(--bottom-ads-h, 0px)" }}>
        <UpdateBanner />
        <InstallAppBanner />
        <Outlet />
      </main>

      <BottomAdBanner />
      <AdSenseLoader />
      {/* v6.013 — the message of the organizer pops up over every page */}
      <CompetitionNoticeDialog />
      {/* v6.022 — a scale fish landed in a competition: the organizer / the administrator is told on every page */}
      <ScaleFishAlert />
      <SyncStatus />
    </div>
  );
}