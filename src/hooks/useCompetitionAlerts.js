import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import * as sessionStore from "@/lib/sessionStore";
import { scheduleBeeps, cancelScheduledBeeps } from "@/lib/beep";
import {
  resolveTimes,
  getBoundaries,
  isCountdownRunning,
  countdownDue,
  signalMoments,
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

  useWakeLock(awake && onActiveSessionPage && keepScreenAwake);

  useEffect(() => {
    const scheduled = scheduledRef.current;

    function drop(id, entry) {
      cancelScheduledBeeps(entry.osc);
      if (entry.timer) clearTimeout(entry.timer);
      scheduled.delete(id);
    }

    function fire(entry) {
      const tt = tRef.current;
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
      for (const [id, w] of wanted) {
        if (scheduled.has(id)) continue;
        const entry = { ...w, osc: scheduleBeeps(w.ts, SIGNAL_COUNT, SIGNAL_SEC) };
        entry.timer = setTimeout(() => fire(entry), Math.max(0, w.ts - Date.now()));
        scheduled.set(id, entry);
      }
    }

    sync();
    const unsubscribe = sessionStore.subscribe(sync);
    const interval = setInterval(sync, 30000);
    const onVisible = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      unsubscribe();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      for (const entry of scheduled.values()) {
        if (entry.timer) clearTimeout(entry.timer);
        if (entry.ts > Date.now()) cancelScheduledBeeps(entry.osc);
      }
      scheduled.clear();
    };
  }, []);
}
