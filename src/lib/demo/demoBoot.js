// v4.035 — imported FIRST in main.jsx. In demo mode it replaces the browser's
// localStorage with an in-memory copy (the demo's own starting values), so
// that nothing the demo does — settings, the live session timer, caches, the
// fake login token — is written to the device. Everything is gone on reload.
// (The flag itself and the chosen demo role live in sessionStorage, which is
// per tab and not touched here.)
import { isDemoMode } from "./demoMode";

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
