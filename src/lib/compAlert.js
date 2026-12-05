// v4.001 — the vibration and the pop-up notification that go with the sound of
// the competition mode (the sound itself is scheduled on the audio clock, see
// beep.js scheduleBeeps and hooks/useCompetitionAlerts.js).
//
// Both are best effort: a phone with the screen off may delay the page's timers,
// and some browsers only allow vibration after a touch on the page. The sound,
// which sits on the audio clock, does not depend on them.

const VIBRATE = [800, 300, 800, 300, 800];

// Asks for the permission to show notifications (only the first time, from a tap).
export function ensureNotificationPermission() {
  try {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  } catch {
    // not supported
  }
}

async function showNotification(title, options) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && registration.showNotification) {
        await registration.showNotification(title, options);
        return;
      }
    }
  } catch {
    // fall through to the page-level constructor
  }
  try {
    new Notification(title, options);
  } catch {
    // no supported way to show one here
  }
}

export function fireAlert({ title, body, tag, vibrate }) {
  const pattern = vibrate || VIBRATE;
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    // vibration needs a user gesture on some browsers
  }
  showNotification(title, {
    body,
    tag,
    renotify: true,
    requireInteraction: true,
    vibrate: pattern,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
  });
}

export function clearAlert(tag) {
  (async () => {
    try {
      if (!("serviceWorker" in navigator)) return;
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration || !registration.getNotifications) return;
      const list = await registration.getNotifications({ tag });
      list.forEach((n) => n.close());
    } catch {
      // ignore
    }
  })();
}
