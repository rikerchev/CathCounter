import { enablePush, pushSupported } from "@/lib/pushClient";
import { ensureNotificationPermission } from "@/lib/compAlert";
import { unlockAudioOnFirstTouch } from "@/lib/beep";

// v6.013 — the alerts of Competition mode turn on BY THEMSELVES (no check box, no button): when the angler switches the
// mode on, the permission for notifications is asked (once, it needs a tap), the device is subscribed for the push
// messages of the organizer (a pause, a message) and the audio is made ready for the signals. Everything can be seen
// and tested in one place: the menu "Настройки и известия" (pages/AppSettings.jsx).

// from a tap (the switch of the mode, the first cast)
export async function activateCompetitionAlerts() {
  try {
    unlockAudioOnFirstTouch();
  } catch {
    // no audio here
  }
  if (!pushSupported()) {
    ensureNotificationPermission();
    return "unsupported";
  }
  try {
    return await enablePush({ ask: true });
  } catch {
    return "off";
  }
}

// without a tap: when the permission was given already, the device is subscribed quietly (also after a restart of
// the app, or when another account used the phone)
let quietDone = false;
export async function quietSubscribe() {
  if (quietDone || !pushSupported()) return null;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return null;
  quietDone = true;
  try {
    return await enablePush({ ask: false });
  } catch {
    quietDone = false;
    return "off";
  }
}
export function resetQuietSubscribe() { quietDone = false; }
