import React, { useEffect, useRef, useState } from "react";
import { PauseCircle, PlayCircle, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import * as sessionStore from "@/lib/sessionStore";
import { fireAlert } from "@/lib/compAlert";
import { scheduleBeeps, cancelScheduledBeeps, unlockAudioOnFirstTouch } from "@/lib/beep";
import { PAUSE_BEEPS, PAUSE_BEEP_SEC, PAUSE_VIBRATE, RESUME_BEEPS, RESUME_VIBRATE } from "@/lib/competitionLink";

// v6.011 — the organizer (or the administrator) paused the race (an incident, bad weather): the message is shown
// at the top of EVERY page of every participant whose session is linked to the competition, with a vibration and a
// notification, until the organizer resumes it. The pause comes with the link (competition.link.pause, read again
// every 20 s by hooks/useCompetitionLiveSync, at once when the push notification arrives). The signal: 10 beeps of
// 1.2 s and 10 vibrations of 1.2 s - the beeps are put on the audio clock, which keeps running with the screen locked.
// When it ends, a green message tells that the fishing may go on.
const hm = (ts) => new Date(ts).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" });
const SEEN_KEY = "cc_pause_seen_v1";

function readSeen() {
  try {
    return JSON.parse(sessionStorage.getItem(SEEN_KEY) || "{}") || {};
  } catch {
    return {};
  }
}
function writeSeen(v) {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify(v));
  } catch {
    // ignore
  }
}

export default function CompetitionPauseBanner() {
  const { t } = useLanguage();
  const [, force] = useState(0);
  const [resumedAt, setResumedAt] = useState(0);
  const [hidden, setHidden] = useState("");
  const prevPaused = useRef(null);
  const beepsRef = useRef(null);

  // the audio of the phone is started by the first touch in the app, so the beeps can sound later with no touch
  useEffect(() => { unlockAudioOnFirstTouch(); }, []);

  useEffect(() => sessionStore.subscribe(() => force((n) => n + 1)), []);

  const comp = sessionStore.getCompetition();
  const link = comp && comp.enabled ? comp.link : null;
  const pause = link && !link.invalid ? link.pause : null;
  const paused = !!(pause && pause.paused);
  const since = paused ? pause.since : 0;

  // the sound / vibration / notification: once for every pause (and once when it ends)
  useEffect(() => {
    if (!link) {
      prevPaused.current = null;
      return;
    }
    const seen = readSeen();
    if (paused) {
      if (seen.paused !== since) {
        writeSeen({ ...seen, paused: since });
        cancelScheduledBeeps(beepsRef.current);
        beepsRef.current = scheduleBeeps(Date.now(), PAUSE_BEEPS, PAUSE_BEEP_SEC);
        fireAlert({ title: t("tm.banner.title"), body: pause.reason ? `${pause.reason} — ${t("tm.banner.body")}` : t("tm.banner.body"), tag: "catchcount-comp-pause", vibrate: PAUSE_VIBRATE });
      }
      setResumedAt(0);
    } else if (prevPaused.current === true) {
      // from "paused" to "resumed" while this screen was open
      // v6.017 — the resume has its own signal: 3 beeps + 3 vibrations of 1.2 s
      cancelScheduledBeeps(beepsRef.current);
      beepsRef.current = scheduleBeeps(Date.now(), RESUME_BEEPS, PAUSE_BEEP_SEC);
      setResumedAt(Date.now());
      fireAlert({ title: t("tm.banner.resumedTitle"), body: t("tm.banner.resumed"), tag: "catchcount-comp-pause", vibrate: RESUME_VIBRATE });
    }
    prevPaused.current = paused;
  }, [link ? link.regId : null, paused, since]); // eslint-disable-line react-hooks/exhaustive-deps

  // the green message goes away by itself
  useEffect(() => {
    if (!resumedAt) return undefined;
    const id = setTimeout(() => setResumedAt(0), 20000);
    return () => clearTimeout(id);
  }, [resumedAt]);

  if (paused) {
    return (
      <div role="alert" aria-live="assertive" data-testid="pause-banner" className="bg-red-600 text-white px-4 py-3 flex items-start gap-3 shadow-lg">
        <PauseCircle className="w-8 h-8 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="font-extrabold text-base leading-tight tracking-wide">{t("tm.banner.title")}</p>
          <p className="text-sm font-semibold leading-snug">{t("tm.banner.body")}</p>
          {pause.reason && <p className="text-sm leading-snug break-words" data-testid="pause-reason">{pause.reason}</p>}
          <p className="text-xs opacity-90 mt-0.5">{t("tm.pausedSince")} {hm(pause.since)}</p>
        </div>
      </div>
    );
  }
  if (link && resumedAt && hidden !== String(resumedAt)) {
    return (
      <div role="status" data-testid="resume-banner" className="bg-emerald-600 text-white px-4 py-2.5 flex items-center gap-3">
        <PlayCircle className="w-6 h-6 shrink-0" />
        <p className="text-sm font-semibold flex-1">{t("tm.banner.resumed")}</p>
        <button type="button" onClick={() => setHidden(String(resumedAt))} aria-label={t("tm.ok")} className="p-1.5 rounded-lg hover:bg-white/20">
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }
  return null;
}
