// v6.037 - the signal "the keepnet is full" (see lib/keepnet.js): 5 beeps of 0.4 s with a vibration that follows them
// (400 ms on, 300 ms off - the gap that beep.js scheduleBeeps leaves between the beeps), plus the pop-up notification
// of the system (compAlert.js), which is the way to a vibration and a sound with the screen locked.
// The sound sits on the audio clock (scheduleBeeps), like every other signal of the app. The vibration of a page needs a
// touch on it (and an iPhone has none) - the notification vibrates by itself where the phone allows it.
import { scheduleBeeps } from "@/lib/beep";
import { fireAlert, clearAlert } from "@/lib/compAlert";

export const KEEPNET_BEEPS = 5;
export const KEEPNET_BEEP_SEC = 0.4;
export const KEEPNET_VIBRATE = [400, 300, 400, 300, 400, 300, 400, 300, 400];
export const KEEPNET_TAG = "keepnet-due";

export function playKeepnetSignal({ title, body }) {
  try {
    scheduleBeeps(Date.now(), KEEPNET_BEEPS, KEEPNET_BEEP_SEC);
  } catch {
    // no sound
  }
  try {
    fireAlert({ title, body, tag: KEEPNET_TAG, vibrate: KEEPNET_VIBRATE });
  } catch {
    // no vibration / notification
  }
}

export function clearKeepnetSignal() {
  try {
    clearAlert(KEEPNET_TAG);
  } catch {
    // ignore
  }
}
