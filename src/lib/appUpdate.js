// v7.029 - "is there a newer version of the site than the one this page is running?" and "load the app anew".
//
// Why: the page is a Vite build whose entry script has a hashed name (/assets/index-XXXX.js). A page that is already open keeps its
// old code until it is loaded again, and in the Android app (the wrapper around the site) or an installed PWA there is no
// Ctrl+F5 and the app often stays in the memory of the phone for days. The newest index.html is asked for, its entry script is
// compared with the one this page was loaded with; a different name = a newer build.
import { useEffect, useState } from "react";

const MODULE_RE = /<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/i;
const CHECK_GAP_MS = 10 * 60 * 1000;
const FIRST_CHECK_MS = 8000;
const EVERY_MS = 30 * 60 * 1000;

/** the entry script this page was loaded with (null in the dev server, where nothing is hashed) */
export function loadedBundle() {
  try {
    const s = document.querySelector('script[type="module"][src*="/assets/"]');
    return s ? new URL(s.getAttribute("src"), window.location.href).pathname : null;
  } catch {
    return null;
  }
}

/** the entry script of the newest index.html on the server (null when it cannot be read) */
export async function latestBundle() {
  try {
    const r = await fetch(`/index.html?cc=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const m = MODULE_RE.exec(await r.text());
    return m ? new URL(m[1], window.location.href).pathname : null;
  } catch {
    return null;
  }
}

/** "newer" | "same" | "unknown" */
export async function checkForUpdate() {
  const cur = loadedBundle();
  if (!cur) return "unknown";
  const lat = await latestBundle();
  if (!lat) return "unknown";
  return lat !== cur ? "newer" : "same";
}

const within = (p, ms) => Promise.race([p, new Promise((res) => setTimeout(res, ms))]);

/** forgets what the service worker and its caches kept (the data of the angler - catches, photos, settings - is NOT touched) and reloads */
export async function refreshApp() {
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      const regs = await within(navigator.serviceWorker.getRegistrations(), 3000);
      await within(Promise.all((regs || []).map((r) => r.unregister())), 3000);
    }
  } catch {
    // no service worker
  }
  try {
    if (window.caches) {
      const keys = await within(window.caches.keys(), 3000);
      await within(Promise.all((keys || []).map((k) => window.caches.delete(k))), 3000);
    }
  } catch {
    // no caches
  }
  window.location.reload();
}

/** true when the server has a newer build than this page; checked a little after the start, when the page comes back to the front, and every 30 minutes */
export function useUpdateAvailable() {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    let alive = true;
    let last = 0;
    const run = async () => {
      last = Date.now();
      const r = await checkForUpdate();
      if (alive && r === "newer") setNewer(true);
    };
    const first = setTimeout(run, FIRST_CHECK_MS);
    const every = setInterval(run, EVERY_MS);
    const onVisible = () => {
      if (!document.hidden && Date.now() - last > CHECK_GAP_MS) run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(every);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return newer;
}
