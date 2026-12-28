// src/lib/menuCatalog.js — v7.001
//
// ONE place that says what is in the menu, in which group and who sees it.
// Before 7.001 this knowledge was spread over five arrays and four hard-coded
// groups in Layout.jsx; now Layout.jsx only draws what this file describes, and
// the "Карта на менюто" in Администрация → Настройка на интеграциите (AdminMenuMap.jsx)
// shows the same data, so the administrator can always see "кое меню къде е".
//
// v7.002 — "Запиши улов" (/log-catch) is not in the menu any more: the fishing starts in "Активна сесия";
// the page for a manual catch (without a session) is opened from the Табло (see Home.jsx).
//
// group: null  -> a top-level link;  otherwise the id of a group from GROUP_DEFS (menuOrder.js).
// vis  (who sees the item, on top of the menu groups an administrator gave a user — see isMenuItemAllowed):
//   "all"      every signed-in user
//   "admin"    administrator only
//   "merchant" Търговец (water_owner) and administrator
//   "adTools"  Рекламодател, Търговец and administrator (they order banners)
//   "myAds"    "Моите реклами": administrator, a user with the role Рекламодател, or a Търговец
//              who owns at least one record of kind "рекламодател" (see useOwnsAdvertiser in Layout.jsx)
// free: true  the item ignores the menu groups of the administrator (the page decides who may use it).
import {
  LayoutDashboard, Timer, History, CalendarRange, BarChart3, MapPin, Trophy, Boxes, User,
  Megaphone, ShieldCheck, Waves, Medal, Settings2, Settings, CalendarCheck, UserCog, FileText, Package,
  ClipboardList, Download, Languages, Store, Mail, ClipboardCheck, Briefcase, Radio, BellRing, BookOpen,
  Compass, Building2, Landmark, Send, UserPlus, ListChecks,
} from "lucide-react";
import { hasRole, hasAnyRole } from "@/lib/roles";
import { isMenuItemAllowed } from "@/lib/menuItems";

export const MENU_ITEMS = [
  { to: "/", labelKey: "nav.dashboard", icon: LayoutDashboard, end: true, group: null, vis: "all" },
  { to: "/active-session", labelKey: "nav.activeSession", icon: Timer, group: null, vis: "all" },

  // Дневник — what I have caught and how
  { to: "/catch-history", labelKey: "nav.catchHistory", icon: History, group: "diary", vis: "all" },
  { to: "/sessions", labelKey: "nav.sessions", icon: CalendarRange, group: "diary", vis: "all" },
  { to: "/statistics", labelKey: "nav.statistics", icon: BarChart3, group: "diary", vis: "all" },
  { to: "/personal-best", labelKey: "nav.personalBest", icon: Trophy, group: "diary", vis: "all" },
  { to: "/locations", labelKey: "nav.locations", icon: MapPin, group: "diary", vis: "all" },

  // Подготовка — before going fishing
  { to: "/be-prepared", labelKey: "nav.beReady", icon: ClipboardCheck, group: "prepare", vis: "all" },
  { to: "/bait-inventory", labelKey: "nav.tackleInventory", icon: Boxes, group: "prepare", vis: "all" },
  { to: "/inventory/base-items", labelKey: "nav.baseItems", icon: Package, group: "prepare", vis: "all" },
  { to: "/inventory/my-inventory", labelKey: "nav.manualItems", icon: ClipboardList, group: "prepare", vis: "all" },

  // Състезания
  // v7.044 — "Състезания" is a menu item of its own: the page where an ordinary user finds a competition and registers for it
  // (before, it was reachable only through the header of the group, which nobody saw as a link).
  { to: "/competitions", labelKey: "nav.competitionsList", icon: ListChecks, group: "competitions", vis: "all" },
  { to: "/competition-live", labelKey: "nav.competitionLive", icon: Radio, group: "competitions", vis: "all", free: true },
  { to: "/leagues", labelKey: "nav.leagues", icon: Trophy, group: "competitions", vis: "all" },

  // Места и партньори — public lists of the others
  { to: "/water-bodies", labelKey: "nav.waterBodies", icon: Waves, group: "places", vis: "all" },
  { to: "/sector-reservations", labelKey: "nav.reservations", icon: CalendarCheck, group: "places", vis: "all" },
  { to: "/commercial-venues", labelKey: "nav.venues", icon: Store, group: "places", vis: "all" },
  { to: "/advertisers", labelKey: "nav.advertisers", icon: Briefcase, group: "places", vis: "all" },

  // Моят бизнес — my own records and my own ads
  { to: "/water-body-management", labelKey: "nav.traderWaterBodies", icon: Settings2, group: "business", vis: "merchant" },
  { to: "/trader-venues", labelKey: "nav.traderVenues", icon: Store, group: "business", vis: "merchant" },
  { to: "/trader-advertisers", labelKey: "nav.traderAdvertisers", icon: Briefcase, group: "business", vis: "myAds" },
  { to: "/advertise", labelKey: "nav.advertise", icon: Megaphone, group: "business", vis: "adTools" },
  { to: "/my-ad-requests", labelKey: "nav.myAdRequests", icon: FileText, group: "business", vis: "adTools" },

  // Администрация
  { to: "/admin-users", labelKey: "nav.adminUsers", icon: ShieldCheck, group: "admin", vis: "admin" },
  { to: "/admin-role-requests", labelKey: "nav.roleRequests", icon: UserCog, group: "admin", vis: "admin" },
  { to: "/admin-setup", labelKey: "nav.adminSetup", icon: Settings, group: "admin", vis: "admin" },
  { to: "/admin-traffic", labelKey: "nav.adminTraffic", icon: BarChart3, group: "admin", vis: "admin" },
  { to: "/admin-registrations", labelKey: "nav.adminRegistrations", icon: UserPlus, group: "admin", vis: "admin" },
  { to: "/admin-sponsors", labelKey: "nav.adminSponsors", icon: Megaphone, group: "admin", vis: "admin" },
  { to: "/admin-emails", labelKey: "nav.adminEmails", icon: Send, group: "admin", vis: "admin" },
  { to: "/admin-data-export", labelKey: "nav.dataExport", icon: Download, group: "admin", vis: "admin" },
  { to: "/admin-translations", labelKey: "nav.translations", icon: Languages, group: "admin", vis: "admin" },

  // Реклами (админ)
  { to: "/custom-ads", labelKey: "nav.customAds", icon: Megaphone, group: "adsAdmin", vis: "admin" },
  { to: "/admin-ad-slots", labelKey: "nav.adSlots", icon: Megaphone, group: "adsAdmin", vis: "admin" },
  { to: "/admin-ad-requests", labelKey: "nav.adRequests", icon: Megaphone, group: "adsAdmin", vis: "admin" },

  // at the bottom
  { to: "/contact-us", labelKey: "nav.contactUs", icon: Mail, group: null, vis: "all" },
  { to: "/app-settings", labelKey: "nav.appSettings", icon: BellRing, group: null, vis: "all" },
  { to: "/profile", labelKey: "nav.profile", icon: User, group: null, vis: "all", profileItem: true },
];

// icon of every group header (the labels are in GROUP_DEFS, menuOrder.js)
export const GROUP_ICONS = {
  diary: BookOpen,
  prepare: Compass,
  competitions: Medal,
  places: Landmark,
  business: Building2,
  admin: ShieldCheck,
  adsAdmin: Megaphone,
};

// Plain-Bulgarian description of who sees an item (used by the "Карта на менюто" of the administrator)
export const VIS_LABELS = {
  all: "Всички потребители",
  admin: "Само администратор",
  merchant: "Търговец и администратор",
  adTools: "Рекламодател, Търговец и администратор",
  myAds: "Рекламодател, Търговец със запис „рекламодател“ и администратор",
};

export function isItemVisible(item, { user, allowedPaths, isAdmin, ownsAdvertiser }) {
  switch (item.vis) {
    case "admin":
      if (!hasRole(user, "admin")) return false;
      break;
    case "merchant":
      if (!hasRole(user, "water_owner") && !isAdmin) return false;
      break;
    case "adTools":
      if (!hasAnyRole(user, ["advertiser", "water_owner", "admin"])) return false;
      break;
    case "myAds":
      if (!isAdmin && !hasRole(user, "advertiser") && !ownsAdvertiser) return false;
      break;
    default:
      break;
  }
  if (item.free) return true;
  return isMenuItemAllowed(item.to, allowedPaths, isAdmin);
}
