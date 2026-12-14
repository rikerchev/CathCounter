// v4.035 — imported FIRST in main.jsx. In demo mode it replaces the browser's
// localStorage with an in-memory copy (the demo's own starting values), so
// that nothing the demo does — settings, the live session timer, caches, the
// fake login token — is written to the device. Everything is gone on reload.
// (The flag itself and the chosen demo role live in sessionStorage, which is
// per tab and not touched here.)
import { isDemoMode } from "./demoMode";

// v5.002 — the "Демо" tab of the public pages opens  /demo?lang=xx  (v6.036; before that /?demo=1&lang=xx) in a NEW browser tab:
// the demo starts straight away (no sign-in screen), in the language of that page. The flag
// lives in sessionStorage, i.e. in that tab only; the address is cleaned afterwards.
const DEMO_LANG_KEY = "catchcount_demo_lang";
const DEMO_LANGS = ["bg", "cs", "de", "en", "es", "fr", "hu", "it", "mk", "nl", "pl", "ro", "ru", "sk", "sr", "tr", "uk"];
(function enterDemoFromLink() {
  try {
    const q = new URLSearchParams(window.location.search);
    // v6.036 — the short link  https://catchcount.app/demo  (optionally  /demo?lang=xx) opens the demo as well
    const onDemoPath = window.location.pathname.replace(/\/+$/, "").toLowerCase() === "/demo";
    if (q.get("demo") !== "1" && !onDemoPath) return;
    sessionStorage.setItem("catchcount_demo_mode", "1");
    const lang = String(q.get("lang") || "").toLowerCase();
    if (DEMO_LANGS.includes(lang)) sessionStorage.setItem(DEMO_LANG_KEY, lang);
    q.delete("demo");
    q.delete("lang");
    const rest = q.toString();
    const cleanPath = onDemoPath ? "/" : window.location.pathname;
    window.history.replaceState(null, "", cleanPath + (rest ? "?" + rest : "") + window.location.hash);
  } catch {
    // ignore: the demo can still be opened from the sign-in screen
  }
})();

function installMemoryLocalStorage() {
  let real = null;
  try {
    real = window.localStorage;
  } catch {
    return; // storage blocked: the app already copes with that
  }
  const mem = new Map([["token", "demo-token"]]);
  // v4.039 — the demo opens in the language the person already picked (or the
  // one detected from the country) on the sign-in screen, not always Bulgarian.
  for (const k of ["appLang", "appLangExplicit"]) {
    try {
      const v = real.getItem(k);
      if (v) mem.set(k, v);
    } catch {
      // ignore
    }
  }
  // v6.128 — opened from a public page: the language of THAT page wins over the language remembered in
  // this browser (before, the remembered one was copied last and overwrote it: the demo opened from the
  // English page came up in Bulgarian for anyone who had used the app in Bulgarian before).
  try {
    const l = sessionStorage.getItem(DEMO_LANG_KEY);
    if (l) {
      mem.set("appLang", l);
      mem.set("appLangExplicit", "1");
    }
  } catch {
    // ignore
  }
  const P = Storage.prototype;
  const orig = {
    getItem: P.getItem, setItem: P.setItem, removeItem: P.removeItem, clear: P.clear, key: P.key,
  };
  const lengthDesc = Object.getOwnPropertyDescriptor(P, "length");
  const isLocal = (o) => o === real;

  P.getItem = function (k) {
    return isLocal(this) ? (mem.has(String(k)) ? mem.get(String(k)) : null) : orig.getItem.call(this, k);
  };
  P.setItem = function (k, v) {
    if (isLocal(this)) mem.set(String(k), String(v));
    else orig.setItem.call(this, k, v);
  };
  P.removeItem = function (k) {
    if (isLocal(this)) mem.delete(String(k));
    else orig.removeItem.call(this, k);
  };
  P.clear = function () {
    if (isLocal(this)) mem.clear();
    else orig.clear.call(this);
  };
  P.key = function (i) {
    return isLocal(this) ? ([...mem.keys()][i] ?? null) : orig.key.call(this, i);
  };
  Object.defineProperty(P, "length", {
    configurable: true,
    get() {
      return isLocal(this) ? mem.size : lengthDesc.get.call(this);
    },
  });
}

if (isDemoMode()) installMemoryLocalStorage();
