import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import * as sessionStore from "@/lib/sessionStore";
import { scheduleBeeps, cancelScheduledBeeps, onAudioStateChange } from "@/lib/beep";
import { isNativeApp, syncAlarms, alarmFired, pageInForeground } from "@/lib/nativeAlarms";
import {
  resolveTimes,
  getBoundaries,
  isCountdownRunning,
  countdownDue,
  signalMoments,
  REPEAT_MS,
  SIGNAL_COUNT,
  SIGNAL_SEC,
} from "@/lib/competition";
import { fireAlert, clearAlert } from "@/lib/compAlert";
import { useLanguage } from "@/lib/i18n";
import { useWakeLock } from "@/hooks/useWakeLock";
import { useKeepScreenAwakePref } from "@/hooks/useKeepScreenAwakePref";

// v3.158 — sound at every competition stage change (and at its end). Mounted
// once in Layout, next to useRodTimerMonitor. Like the rod reminders, the beeps
// are pre-scheduled on the Web Audio clock (beep.js scheduleBeeps) so they
// still sound with the screen off. While the competition still has an upcoming
// stage change and the "Активна сесия" page is open, the screen is kept awake
// (same user preference as for the rod timers).
//
// v4.001 — ONE signal for everything in the mode: 3 beeps of 0.8 s (the
// "Единичен сигнал" preference does not shorten it), with vibration and a
// pop-up notification. Besides the stage changes it now also serves the shared
// countdown: at its zero, and again every minute until the angler acts (lands a
// fish, marks an empty cast or casts again). The screen is kept awake while the
// countdown runs.
//
// v5.001 — the same signal serves the countdowns of the spots of the NORMAL session
// (every spot has its own): at its zero, then every minute until that spot's cast is
// closed. Only one kind runs at a time (the competition hides the spot countdowns).
const PLAYING_GRACE_MS = 15000;
const LATE_MS = 2500; // a signal later than this after its moment was missed by the audio clock (the phone was locked / frozen)

// v7.021 - the screen locked by the power button hides the page and freezes it: the audio clock and the timers stand still, the
// signals come late or not at all. Two things work against it:
//  1. when the page / the audio clock wakes up, every signal that is still ahead is scheduled AGAIN (the clock of a suspended
//     audio context stands still, so the old schedule is late by the whole suspension);
//  2. a signal that was due while it slept and has not sounded is played at once (and the pop-up is shown), then the minute
//     repeats go on as usual.
// (The inaudible keep-alive tone that v7.021 also played in the background was taken out again in v7.023: it cost battery.)

// v7.022 - in the Android app (see lib/nativeAlarms.js) every moment is also handed to the system clock as a backup 2 s after the
// page's own signal: a page that sounds on time cancels it (alarmFired), a page that is frozen leaves it to ring. There the page does
// not play a missed signal itself on wake (the system has already rung it).

const STAGE_TITLE = {
  settle: "sesscomp.stageSettle",
  heavy: "sesscomp.stageHeavy",
  start: "sesscomp.stageRace",
};

export function useCompetitionAlerts() {
  const location = useLocation();
  const onActiveSessionPage = location.pathname === "/active-session";
  const [keepScreenAwake] = useKeepScreenAwakePref();
  const { t } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const [awake, setAwake] = useState(false);
  // id -> { osc, ts, timer, cast, spot, tag } — cast = key of the countdown's cast (null for a stage change)
  const scheduledRef = useRef(new Map());
  const alertTagsRef = useRef(new Set());
  // cast key -> when its signal last sounded (or was played late)
  const soundedRef = useRef(new Map());

  useWakeLock(awake && onActiveSessionPage && keepScreenAwake);

  useEffect(() => {
    const scheduled = scheduledRef.current;
    const sounded = soundedRef.current;

    function drop(id, entry) {
      cancelScheduledBeeps(entry.osc);
      if (entry.timer) clearTimeout(entry.timer);
      scheduled.delete(id);
    }

    // what the signal of a scheduled moment says (the page's notification and the system backup use the same words)
    function infoOf(w) {
      const tt = tRef.current;
      if (w.cast != null) {
        return {
          title: tt("spot.notifTitle"),
          body: tt("spot.notifBody").replace("{spot}", `${tt("spot.spot")} ${w.spot}`),
          slot: `cd:${w.cast}`,
          follow: true,
        };
      }
      return { title: w.key === "end" ? tt("sesscomp.finished") : tt(STAGE_TITLE[w.key]), body: tt("sesscomp.title"), slot: `stage:${w.key}`, follow: false };
    }

    function playNow() {
      try {
        scheduleBeeps(Date.now() + 30, SIGNAL_COUNT, SIGNAL_SEC);
      } catch {
        // no audio
      }
    }

    function fire(entry) {
      const tt = tRef.current;
      // the timer woke up late (the page was frozen): the beeps scheduled on the audio clock were not heard at the right moment
      const late = Date.now() - entry.ts > LATE_MS;
      if (entry.cast != null) {
        const already = (sounded.get(entry.cast) || 0) >= entry.ts - LATE_MS;
        sounded.set(entry.cast, Date.now());
        if (late && !already && !isNativeApp()) playNow();
      } else if (late && !isNativeApp()) playNow();
      // Android app: page in front and on time -> the system backup is cancelled and a quiet notification stays; late -> the system has
      // rung already; page NOT in front (screen locked, another app) -> the backup is left alone: the system rings it with its sound
      if (entry.id && (!isNativeApp() || pageInForeground())) alarmFired("alerts", entry.id, late ? null : infoOf(entry));
      if (entry.cast != null) {
        fireAlert({
          title: tt("spot.notifTitle"),
          body: tt("spot.notifBody").replace("{spot}", `${tt("spot.spot")} ${entry.spot}`),
          tag: entry.tag || "catchcount-comp-countdown",
        });
      } else {
        const key = entry.key;
        fireAlert({
          title: key === "end" ? tt("sesscomp.finished") : tt(STAGE_TITLE[key]),
          body: tt("sesscomp.title"),
          tag: `catchcount-comp-${key}`,
        });
      }
    }

    function sync() {
      const c = sessionStore.getCompetition();
      const now = Date.now();
      const stageBounds = c.enabled ? getBoundaries(resolveTimes(c)).filter((b) => b.ts > now) : [];
      const cdOn = isCountdownRunning(c);
      // every countdown running now: the shared one of the competition, or (normal
      // session) one per spot
      const cds = [];
      if (cdOn) cds.push({ key: `c${c.cd.castId}`, spot: c.cd.spot, due: countdownDue(c.cd), tag: "catchcount-comp-countdown" });
      if (!c.enabled) {
        const log = sessionStore.getSpotLog();
        for (const [spot, tm] of Object.entries(log.timers || {})) {
          if (tm && tm.startTs && !tm.landingAt) {
            cds.push({ key: `p${spot}:${tm.castId}`, spot: Number(spot), due: countdownDue(tm), tag: `catchcount-spot-${spot}` });
          }
        }
      }
      const live = new Set(cds.map((x) => x.key));
      setAwake(stageBounds.length > 0 || cds.length > 0);
      // a signal of a countdown that was due while the page slept and has not sounded: now (once per moment)
      for (const cd of cds) {
        if (cd.due == null || now < cd.due) continue;
        const k = Math.floor((now - cd.due) / REPEAT_MS);
        const m = cd.due + k * REPEAT_MS;
        const last = sounded.get(cd.key) || 0;
        if (now - m > LATE_MS && last < m - LATE_MS) {
          sounded.set(cd.key, now);
          if (isNativeApp()) continue; // the system rang it at its moment
          playNow();
          fireAlert({
            title: tRef.current("spot.notifTitle"),
            body: tRef.current("spot.notifBody").replace("{spot}", `${tRef.current("spot.spot")} ${cd.spot}`),
            tag: cd.tag,
          });
        }
      }
      for (const key of [...sounded.keys()]) if (!live.has(key)) sounded.delete(key);

      const wanted = new Map();
      for (const b of stageBounds) wanted.set(`s:${b.key}:${b.ts}`, { ts: b.ts, key: b.key, cast: null });
      for (const cd of cds) {
        for (const m of signalMoments(cd.due, now, 0)) {
          wanted.set(`c:${cd.key}:${m.ts}`, { ts: m.ts, cast: cd.key, spot: cd.spot, tag: cd.tag });
        }
      }
      if (!cdOn) clearAlert("catchcount-comp-countdown");
      // a spot whose cast is over: its pop-up goes away too
      const tagsNow = new Set(cds.map((x) => x.tag));
      for (const tag of alertTagsRef.current) if (!tagsNow.has(tag)) clearAlert(tag);
      alertTagsRef.current = tagsNow;

      for (const [id, entry] of [...scheduled]) {
        if (entry.cast != null) {
          // countdown signal: gone as soon as the cast is over (cut a playing one too)
          if (!live.has(entry.cast)) drop(id, entry);
          else if (entry.ts > now && !wanted.has(id)) drop(id, entry); // the time was changed
          else if (now - entry.ts > PLAYING_GRACE_MS) scheduled.delete(id); // already sounded
          continue;
        }
        if (wanted.has(id)) continue;
        if (entry.ts > now) drop(id, entry); // time changed / mode switched off
        else if (now - entry.ts > PLAYING_GRACE_MS) scheduled.delete(id); // already sounded — don't cut a playing beep
      }
      syncAlarms(
        "alerts",
        [...wanted].map(([id, w]) => ({ key: id, ts: w.ts, ...infoOf(w) })),
      );
      for (const [id, w] of wanted) {
        if (scheduled.has(id)) continue;
        // Android app and not in front: no page beeps (the system rings; both would only sound twice)
        const entry = { ...w, id, osc: isNativeApp() && !pageInForeground() ? null : scheduleBeeps(w.ts, SIGNAL_COUNT, SIGNAL_SEC) };
        entry.timer = setTimeout(() => fire(entry), Math.max(0, w.ts - Date.now()));
        scheduled.set(id, entry);
      }
    }

    // the page / the audio clock woke up: what is still ahead is scheduled again, what was missed is caught up
    function wake() {
      const t = Date.now();
      for (const [id, entry] of [...scheduled]) if (entry.ts > t) drop(id, entry);
      sync();
    }

    sync();
    const unsubscribe = sessionStore.subscribe(sync);
    const unsubscribeAudio = onAudioStateChange((st) => {
      if (st === "running") wake();
    });
    const interval = setInterval(sync, 30000);
    const onVisible = () => {
      if (!document.hidden && pageInForeground()) {
        wake();
        return;
      }
      // Android app, the page went to the background / the screen was locked: the page's beeps are cancelled, the system rings
      if (isNativeApp()) {
        const t = Date.now();
        for (const entry of scheduled.values()) {
          if (entry.ts > t && entry.osc) {
            cancelScheduledBeeps(entry.osc);
            entry.osc = null;
          }
        }
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      unsubscribe();
      unsubscribeAudio();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      window.removeEventListener("focus", onVisible);
      for (const entry of scheduled.values()) {
        if (entry.timer) clearTimeout(entry.timer);
        if (entry.ts > Date.now()) cancelScheduledBeeps(entry.osc);
      }
      scheduled.clear();
    };
  }, []);
}
