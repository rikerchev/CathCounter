import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router-dom";
import * as sessionStore from "@/lib/sessionStore";
import { playBeeps, stopBeeps, scheduleBeeps, cancelScheduledBeeps } from "@/lib/beep";
import { isNativeApp, syncAlarms, alarmFired, pageInForeground } from "@/lib/nativeAlarms";
import { useWakeLock } from "@/hooks/useWakeLock";
import { useKeepScreenAwakePref } from "@/hooks/useKeepScreenAwakePref";
import { useSingleBeepAlertPref } from "@/hooks/useSingleBeepAlertPref";

const ACTIVE_SESSION_PATH = "/active-session";

// Shows the reminder as a real system notification. Prefers the Service
// Worker's `showNotification()` (required by Android Chrome — the plain
// `new Notification()` constructor doesn't work there when called from a
// page, see the v2.48 note above) and only falls back to the constructor
// when no service worker registration exists at all. Fire-and-forget: the
// caller doesn't await this, it just wants the notification attempted.
function showReminderNotification(title, options) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  (async () => {
    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration && registration.showNotification) {
          await registration.showNotification(title, options);
          return;
        }
      }
    } catch {
      // fall through to the page-level constructor below
    }
    try {
      new Notification(title, options);
    } catch {
      // No supported way to show a notification here (e.g. Chrome on
      // Android with no active service worker) — vibration still ran.
    }
  })();
}

/**
 * useRodTimerMonitor — globally monitors all running rod timers.
 * When a rod's reminder expires, plays one beep per elapsed minute
 * (count = reminderMinutes) — or, with the v3.112 "Единичен сигнал"
 * preference on (Профил → Икономия на енергия, see
 * useSingleBeepAlertPref.js), always just one. Uses the stored
 * reminderBeepsPlayed flag so extending the reminder time (setRodReminder
 * resets it) lets beeps fire again on the next expiry. Beeps are NOT
 * cancelled mid-sequence — they play out fully.
 *
 * Battery note: this hook is mounted in Layout, so it used to run a
 * 1-second poll on every single page of the app for as long as it was
 * open — even with no rod timer running at all (e.g. just browsing
 * Statistics for half an hour). It now only ticks once a second WHILE a
 * rod timer is actually running, and is fully idle the rest of the
 * time — it wakes up instantly via sessionStore's own change
 * notifications (already fired on start/stop/land/cancel and on
 * cross-device merges) instead of blindly polling every second forever.
 *
 * v2.45 — screen-lock behaviour, per explicit user request:
 *  - The wake lock (keeping the screen on) is now only held while the
 *    user is actually ON the "Активна сесия" page AND a timer is
 *    running. Leave that page with a timer still running (e.g. to check
 *    Статистика) and the screen is free to turn off as normal again —
 *    previously the wake lock followed the timer everywhere in the app.
 *  - Whether or not the wake lock is held — including a screen the user
 *    turned off manually themselves — the reminder sound must still fire
 *    at the right moment. A plain 1-second JS poll (`setInterval`) is not
 *    reliable for that: the OS throttles or fully suspends it once the
 *    screen locks. So every running reminder now also gets its beeps
 *    PRE-SCHEDULED, the moment the timer starts (or its reminder is set
 *    /extended), on the Web Audio API's own audio-rendering clock via
 *    `scheduleBeeps()` — that clock keeps running even while the screen
 *    is off (see beep.js), unlike a regular JS timer. The 1-second poll
 *    below still runs (for the on-screen countdown, vibration and system
 *    notification while the app is actually visible) and only falls back
 *    to playing beeps itself if the pre-scheduled ones couldn't be set up
 *    at all (e.g. no Web Audio support) — otherwise it would double the
 *    sound.
 *
 * v3.47 — the wake lock above is now ALSO gated on the user's own
 *  "Дръж екрана буден по време на сесия" preference (Профил → Икономия на
 *  енергия — see useKeepScreenAwakePref.js). Originally defaulted OFF, on
 *  the assumption that the reminder never actually needed the screen lit
 *  (per the v2.45 note just above — beep, vibration, notification all fire
 *  with the screen off, via beep.js's audio-clock scheduling).
 *
 * v3.78 — that assumption did not hold up in real use: a user's screen
 *  turned off on its own from inactivity (the preference was off) and the
 *  reminder did not sound. The default was flipped back to ON
 *  (batteryPrefs.js's getKeepScreenAwake) — anyone who hasn't explicitly
 *  chosen a value now gets the screen kept awake automatically again,
 *  which prevents the OS from ever reaching that inactivity screen-off path
 *  in the first place. Existing users who had already explicitly turned the
 *  preference off keep that choice. Turning the preference off remains
 *  available for anyone who explicitly wants to save battery and accepts
 *  the (device-dependent) risk that a reminder relying solely on the audio
 *  clock might not fire on every phone once the screen is off.
 *
 * v2.48 — reminder notification now reaches a paired Wear OS watch:
 *  the system notification used to be created with the plain
 *  `new Notification(...)` constructor. That constructor is NOT supported
 *  by Chrome on Android when called from a page — it either throws or is
 *  silently swallowed by the try/catch below, so the reminder likely
 *  never actually showed as a real Android notification at all. It now
 *  goes through the already-registered Service Worker's
 *  `registration.showNotification()` instead, which Android fully
 *  supports; a real Android system notification is what Wear OS mirrors
 *  to a paired watch automatically (as long as notification bridging is
 *  enabled on the phone's Wear OS app — a device setting, not something
 *  this app can control). Falls back to the old constructor when no
 *  service worker is available (e.g. local dev).
 */
export function useRodTimerMonitor() {
  const [anyRunning, setAnyRunning] = useState(false);
  const location = useLocation();
  const onActiveSessionPage = location.pathname === ACTIVE_SESSION_PATH;
  const [keepScreenAwake] = useKeepScreenAwakePref();
  useWakeLock(anyRunning && onActiveSessionPage && keepScreenAwake);

  // v3.112 — see batteryPrefs.js's own note: normally one beep per reminder
  // minute, which can run for the better part of a minute on a long
  // reminder. Read via a ref (not directly in check()/the effect below,
  // which only runs once on mount) so toggling it in Profile.jsx takes
  // effect on the very next tick without needing to re-run the whole
  // effect or re-subscribe anything.
  const [singleBeepAlert] = useSingleBeepAlertPref();
  const singleBeepAlertRef = useRef(singleBeepAlert);
  singleBeepAlertRef.current = singleBeepAlert;

  // rodId -> { oscillators, expiryMs } for reminders already handed off to
  // the audio clock. Kept in a ref (not state) since it's pure bookkeeping
  // that must survive every tick without causing a re-render.
  const scheduledRef = useRef({});

  useEffect(() => {
    // Cancels and forgets any pending audio-clock schedule for a rod whose
    // timer stopped, was cancelled, or had its reminder cleared before it
    // ever went off.
    function unscheduleRod(rodId) {
      const entry = scheduledRef.current[rodId];
      if (entry) {
        cancelScheduledBeeps(entry.oscillators);
        delete scheduledRef.current[rodId];
      }
    }

    // Returns whether any timer is currently running, so the caller can
    // decide whether the 1s interval needs to keep going.
    function check() {
      const running = sessionStore.getRunningTimers();
      setAnyRunning(running.length > 0);

      // v7.022 - Android app: the reminders still ahead are also handed to the system clock (lib/nativeAlarms.js)
      syncAlarms(
        "rods",
        running
          .filter((tm) => tm.reminderMinutes && !tm.reminderTriggered)
          .map((tm) => ({
            key: `rod${tm.rodId}`,
            slot: `rod${tm.rodId}`,
            ts: Date.now() + tm.reminderRemaining * 1000,
            title: "⏰ Време за презареждане!",
            body: `Въдица ${tm.rodId}: таймерът изтече (${tm.reminderMinutes} мин).`,
          })),
      );

      const runningRodIds = new Set(running.map((timer) => timer.rodId));
      for (const rodId of Object.keys(scheduledRef.current)) {
        if (!runningRodIds.has(Number(rodId))) unscheduleRod(rodId);
      }

      for (const timer of running) {
        const wasScheduled = scheduledRef.current[timer.rodId]; // (v7.022) read before the branch below drops it
        // Keep (or create) an audio-clock schedule for this rod's reminder,
        // as long as it hasn't gone off yet. Re-scheduling only happens
        // when the expected expiry actually moved (reminder just set or
        // extended) — recomputing it every tick would otherwise re-arm the
        // same beep every second.
        if (timer.reminderMinutes && !timer.reminderTriggered) {
          const expiryMs = Date.now() + timer.reminderRemaining * 1000;
          const existing = scheduledRef.current[timer.rodId];
          if (!existing || Math.abs(existing.expiryMs - expiryMs) > 1500) {
            if (existing) cancelScheduledBeeps(existing.oscillators);
            const beepCount = singleBeepAlertRef.current ? 1 : timer.reminderMinutes;
            // Android app and not in front (screen locked): no page beeps, the system alarm rings (lib/nativeAlarms.js)
            const oscillators = isNativeApp() && !pageInForeground() ? null : scheduleBeeps(expiryMs, beepCount, timer.beepDuration ?? 0.5);
            scheduledRef.current[timer.rodId] = oscillators ? { oscillators, expiryMs } : null;
            if (!oscillators) delete scheduledRef.current[timer.rodId];
          }
        } else {
          unscheduleRod(timer.rodId);
        }

        if (timer.reminderTriggered && !timer.reminderBeepsPlayed) {
          const newlyFired = sessionStore.markReminderTriggered(timer.rodId);
          if (newlyFired) {
            // v3.113 — vibration removed on request: navigator.vibrate()
            // only fires on a direct user gesture on most modern mobile
            // browsers (notably Android Chrome; iOS Safari never supported
            // it at all), so calling it from this timer-driven callback was
            // already silently doing nothing on most phones — just spending
            // CPU on a call that never produced anything. Same reasoning for
            // the `vibrate` pattern below: once handed to
            // registration.showNotification(), the OS decides whether to
            // honor it at all, and in practice it wasn't noticeably firing
            // either. The beep (above, via the audio clock) and the system
            // notification itself remain the actual alert.
            // Android app: on time -> the system backup is cancelled and a quiet notification stays; late (the page was frozen) -> the
            // system has rung already, only the backup is cancelled
            const lateMs = wasScheduled ? Date.now() - wasScheduled.expiryMs : 0;
            const inFront = !isNativeApp() || pageInForeground();
            if (inFront) alarmFired(
              "rods",
              `rod${timer.rodId}`,
              lateMs > 2500
                ? null
                : {
                    title: "⏰ Време за презареждане!",
                    body: `Въдица ${timer.rodId}: таймерът изтече (${timer.reminderMinutes} мин).`,
                    slot: `rod${timer.rodId}`,
                    follow: false,
                  },
            );
            showReminderNotification("⏰ Време за презареждане!", {
              body: `Въдица ${timer.rodId}: таймерът изтече (${timer.reminderMinutes} мин).`,
              tag: `catchcount-rod-${timer.rodId}`,
              requireInteraction: true,
              icon: "/icon-192.png",
              badge: "/icon-192.png",
            });

            // The audio-clock schedule above already produced this exact
            // beep sequence, on time, even if the screen was off — only
            // fall back to playing it live here when that schedule was
            // never actually set up (e.g. no Web Audio support at all).
            const hadSchedule = !!scheduledRef.current[timer.rodId];
            unscheduleRod(timer.rodId);
            if (!hadSchedule && inFront) {
              const beepCount = singleBeepAlertRef.current ? 1 : (timer.reminderMinutes || 1);
              playBeeps(beepCount, timer.beepDuration ?? 0.5);
            }
          }
        }
      }

      // Only stop beeps when no timers are running at all
      if (running.length === 0) {
        stopBeeps();
      }

      return running.length > 0;
    }

    let interval = null;
    const syncInterval = (running) => {
      if (running && !interval) {
        interval = setInterval(check, 1000);
      } else if (!running && interval) {
        clearInterval(interval);
        interval = null;
      }
    };

    // Run once immediately, then only keep the 1s interval alive for as
    // long as something is actually running.
    syncInterval(check());

    // Re-check the instant the store changes (a timer started/stopped on
    // this device, or a cross-device merge brought one in) instead of
    // waiting for the next poll — this is what lets the interval above stay
    // off while nothing is running, with no loss of responsiveness.
    const unsubscribeStore = sessionStore.subscribe(() => {
      syncInterval(check());
    });

    const onVisibilityOrFocus = () => {
      // Android app, the page went to the background / the screen was locked: the page's beeps are cancelled, the system rings
      if (isNativeApp() && !pageInForeground()) for (const rodId of Object.keys(scheduledRef.current)) unscheduleRod(rodId);
      syncInterval(check());
    };
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);

    return () => {
      if (interval) clearInterval(interval);
      unsubscribeStore();
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
      stopBeeps();
      for (const rodId of Object.keys(scheduledRef.current)) unscheduleRod(rodId);
    };
  }, []);
}
