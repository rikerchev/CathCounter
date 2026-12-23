// v2.55 — cache name bumped (v1 -> v2) specifically to flush out a possible
// "poisoned" cache entry from before this fix existed: see the fetch
// handler below for exactly how one could get created. Bumping this name
// makes the existing activate handler (which already deletes every cache
// whose name isn't CACHE_NAME) throw away the old, possibly-poisoned "v1"
// cache wholesale the next time this file updates on someone's device —
// nothing about the poisoning could otherwise ever clear itself, since a
// cache-first entry, once stored, is never re-checked against the network.
//
// v2.64 — bumped again (v2 -> v3): manifest.json now has an explicit "id"
// field (see public/manifest.json), but manifest.json is itself one of the
// APP_SHELL entries below — cached cache-first, so a device that had
// already visited before this change would otherwise keep serving its OLD
// cached manifest.json (without "id") indefinitely, never picking up the
// fix. Bumping CACHE_NAME forces exactly this kind of already-cached static
// file to be re-fetched from the network the next time this file updates.
//
// v3.96 — bumped again (v3 -> v4), and the actual bug fixed this time, not
// just flushed: brochure-template.jpg is a static asset (not in APP_SHELL,
// but cached the same cache-first way as everything else below) that has
// now been edited several times in a row (v3.88, v3.93, v3.94, v3.95) to
// fix its text. A device that had EVER downloaded a brochure before any of
// those fixes kept serving that one original cached copy forever — cache-
// first means the cached entry is never re-checked against the network
// once stored, no matter how many times the real file changes server-side
// afterward. This is why a user could be running the latest app version
// (visible in the footer, since index.html/JS bundles DO get this same
// flush on every CACHE_NAME bump) yet still download a brochure with
// months-old text ("Отвори" instead of "Регистрирай се"): the JS updated,
// the image never did, on that one device. Bumping CACHE_NAME flushes that
// stale copy immediately; the fetch handler below is ALSO changed so this
// exact class of bug can't quietly reappear the next time an unhashed
// public/ asset gets edited.
//
// v6.002 — bumped (v4 -> v5): the map tiles (OpenStreetMap and the others) were kept here too, one copy for
// every tile ever looked at, and fetched again each time. They are left to the browser's own HTTP cache now
// (see the tile check in the fetch handler), as the OpenStreetMap tile policy asks, so the old copies go.
//
// v6.037 - bumped (v5 -> v6): the new, sharper logo replaced icon-192.png / icon-512.png (both are in APP_SHELL below,
// cached cache-first), so a device that already had the old ones would keep showing them.
const CACHE_NAME = "catchcount-shell-v6";
const APP_SHELL = ["/", "/index.html", "/manifest.json", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ),
  );
  self.clients.claim();
});

// A response counts as "safe to treat as a real static asset" only if it
// isn't HTML. Why this matters: when a JS/CSS file briefly doesn't exist on
// the server (e.g. the few seconds during a deploy where the old build's
// hashed filenames are gone but a new page hasn't yet requested the new
// ones), Vercel's SPA catch-all rule serves index.html back as the
// response — with a normal 200 OK status, not a 404. `response.ok` alone
// can't tell that apart from a real JS/CSS file, so caching on `ok` alone
// (the bug this replaces) could permanently store that HTML under the JS
// file's own cache key. From then on, cache-first would keep serving that
// stored HTML AS THE JS FILE forever — even once the real file was back —
// which is exactly the "Failed to load module script: ... MIME type of
// text/html" crash a user hit after several rapid version updates in one
// session (v2.52-v2.54): a blank white app, working fine in a private
// window (no leftover cache) but broken in their normal one.
function isPoisonedResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  return contentType.includes("text/html");
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Never intercept API calls — those need to hit the network (or fail
  // loudly so the app's own offline queue in src/lib/localDb.js can handle
  // it), never a stale cached JSON response.
  if (url.pathname.startsWith("/api/")) return;

  // v3.123 — place-name lookups (Nominatim) are live third-party API calls,
  // not static assets: never answer them from / through this cache logic.
  // Before, a failed lookup came back as a fake "504 Offline and not cached"
  // from the stale-while-revalidate branch below.
  if (url.hostname === "nominatim.openstreetmap.org" || url.hostname.endsWith("overpass-api.de") || url.hostname.endsWith("private.coffee")) return;

  // v6.002 — map tiles of another site ({z}/{x}/{y}) are not an asset of this app: the browser's own HTTP
  // cache serves them (the tile servers send their own Cache-Control), they are never stored here.
  if (url.origin !== self.location.origin && /\/\d{1,2}\/\d+\/\d+(\.[a-z]{3,4})?$/i.test(url.pathname)) return;

  // v3.197 — the weather (MET Norway) is a live API call too: it must never be answered from the
  // stale-while-revalidate cache below (that served an old reading while the new one loaded). The
  // app keeps its own copy of the last answer (src/lib/weatherSource.js).
  if (url.hostname === "api.met.no") return;

  // Navigation requests: try the network first, fall back to the cached
  // shell so the app still opens offline.
  //
  // v2.75 fix — caches.match() resolves to `undefined` when the shell isn't
  // cached yet (e.g. right after this file itself updates and the browser
  // hasn't finished re-populating CACHE_NAME under its new name — see the
  // CACHE_NAME comment above). event.respondWith(undefined) is not a
  // response the browser can use: it throws "Uncaught TypeError: Failed to
  // convert value to 'Response'" inside this service worker, and the page
  // that triggered the navigation sees a hard "network error" instead of
  // ever finding out the real cause was just a slow/flaky network blip —
  // which is exactly the "Грешка при зареждане: Request timed out" a user
  // could hit switching pages on a slow connection. A network failure
  // should never come back as anything other than a real Response.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("/index.html").then(
          (cached) =>
            cached ||
            new Response(
              "<!doctype html><title>CatchCount</title><body>Няма връзка. Презаредете страницата, когато сте онлайн.</body>",
              { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
            ),
        ),
      ),
    );
    return;
  }

  // Static assets: v3.96 — stale-while-revalidate instead of plain
  // cache-first. A cached hit still answers immediately (same speed,
  // same offline support as before), but a network re-fetch now always
  // runs alongside it to refresh the cache for next time — via
  // event.waitUntil(), so it keeps running even after the response has
  // already gone back to the page. Plain cache-first (what this replaces)
  // never re-checked the network once an entry existed, so any unhashed
  // file under public/ — brochure-template.jpg being the real example
  // that surfaced this (see CACHE_NAME's own v3.96 note above) — stayed
  // stuck on whichever copy was first ever cached, forever, no matter how
  // many times it changed on the server afterward. Never trust (or store)
  // a poisoned HTML-instead-of-asset response, see isPoisonedResponse()
  // above.
  event.respondWith(
    caches.match(request).then((cached) => {
      const validCached = cached && !isPoisonedResponse(cached) ? cached : null;

      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok && !isPoisonedResponse(response)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => null);

      if (validCached) {
        // Answer now from cache; let the refresh finish in the background.
        event.waitUntil(networkFetch);
        return validCached;
      }

      // Nothing usable cached yet: this request has to wait on the network.
      // Always resolve to a real Response (never undefined) — see the
      // navigate-request comment above for exactly what breaks otherwise.
      return networkFetch.then(
        (response) => response || new Response(null, { status: 504, statusText: "Offline and not cached" }),
      );
    }),
  );
});

// v6.012 — push messages (server/lib/webPush.ts): "the race is paused by the organizer" must reach a phone whose
// screen is locked. The page cannot listen then; the push service wakes this worker, which shows the notification
// with a long vibration (10 x 1.2 s) - the sound of the notification is the one of the phone. When the app is
// open (also in the background) the page is told as well, and it plays its own 10 beeps (src/lib/beep.js).
const PAUSE_VIBRATE = [];
for (let i = 0; i < 10; i++) PAUSE_VIBRATE.push(1200, 300);
// v6.017 — the race is resumed: 3 x 1.2 s
const RESUME_VIBRATE = [1200, 300, 1200, 300, 1200, 300];
// v7.031 - "timer": a signal of a counter / a stage / a rod reminder, sent by the server at its exact moment (server/lib/pushSchedule.ts)
// for a PWA whose page is frozen with a locked screen. 3 x 0.8 s like the beeps of the page; stays until touched. It does not tell
// the open page anything (the page has its own beeps) and uses the tag of the page's own notification, so it replaces it.
const TIMER_VIBRATE = [800, 300, 800, 300, 800];

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  // v6.013 — kind: "pause" | "resume" | "notice" (the message of the organizer, same signal as a pause)
  // v6.020 — "inbox": a message / a scale fish alert of a participant, for the organizer (3 x 1.2 s, stays until touched)
  // v6.061 — "message": a message of an organizer in the inbox of the app (a short double vibration, no pause signal)
  if (data.kind === "timer") {
    // the test notification of Настройки tells when it was meant to come, when the server handed it over and when this phone got it
    let body = data.body || "";
    if (data.tag === "catchcount-timer-test" && data.due && data.sent) {
      const hms = (ms) => new Date(ms).toLocaleTimeString("bg-BG");
      body = `Планирано ${hms(data.due)} · сървърът го изпрати ${hms(data.sent)} · телефонът го получи ${hms(Date.now())}`;
    }
    event.waitUntil(
      self.registration.showNotification(data.title || "CatchCount", {
        body,
        tag: data.tag || "catchcount-timer",
        renotify: true,
        requireInteraction: true,
        silent: false,
        vibrate: TIMER_VIBRATE,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        data: { url: data.url || "/" },
      }),
    );
    return;
  }
  const kind = data.kind === "resume" ? "resume" : data.kind === "notice" ? "notice" : data.kind === "inbox" ? "inbox" : data.kind === "message" ? "message" : "pause";
  const pause = kind !== "resume" && kind !== "inbox" && kind !== "message";
  const title = data.title || "CatchCount";
  const options = {
    body: data.body || "",
    tag: data.tag || "catchcount-comp-pause",
    renotify: true,
    requireInteraction: pause || kind === "inbox",
    silent: false,
    vibrate: pause ? PAUSE_VIBRATE : kind === "message" ? [250, 120, 250] : RESUME_VIBRATE,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: data.url || "/" },
  };
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
        // a message of the inbox only asks the open app to look at it again (the bell); it is no signal of a race
        for (const client of list) client.postMessage(kind === "message" ? { type: "cc-inbox-push" } : { type: "cc-comp-push", kind });
      }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) {
          // v6.061 — the app is already open: it goes to the inbox by itself (the bell listens to this)
          if (/^\/messages/.test(url)) client.postMessage({ type: "cc-goto", url });
          return client.focus();
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(url) : undefined;
    }),
  );
});
