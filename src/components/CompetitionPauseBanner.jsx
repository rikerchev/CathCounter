import React, { useEffect, useRef, useState } from "react";
import { PauseCircle, PlayCircle, CheckCheck } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import * as sessionStore from "@/lib/sessionStore";
import { fireAlert, clearAlert } from "@/lib/compAlert";
import { acknowledge, isAcked } from "@/lib/eventAck";
import { liveSyncDeps } from "@/hooks/useCompetitionLiveSync";
import { scheduleBeeps, cancelScheduledBeeps, unlockAudioOnFirstTouch } from "@/lib/beep";
import { PAUSE_BEEPS, PAUSE_BEEP_SEC, PAUSE_VIBRATE, RESUME_BEEPS, RESUME_VIBRATE } from "@/lib/competitionLink";

// v6.011 — the organizer (or the administrator) paused the race (an incident, bad weather): the message is shown
// at the top of EVERY page of every participant whose session is linked to the competition, with a vibration and a
// notification, until the organizer resumes it. The pause comes with the link (competition.link.pause, read again
// every 20 s by hooks/useCompetitionLiveSync, at once when the push notification arrives). The signal: 10 beeps of
// 1.2 s and 10 vibrations of 1.2 s - the beeps are put on the audio clock, which keeps running with the screen locked.
// When it ends, a green message tells that the fishing may go on (3 beeps + 3 vibrations of 1.2 s).
// v6.018 — both messages have the button "Разбрах": it stops the signal and tells the organizer (CompetitionRegistration
// .ack_state, see lib/eventAck.js) that the message was read. The green one stays until it is confirmed.
const hm = (ts) => new Date(ts).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" });
const SEEN_KEY = "cc_pause_seen_v1";
const TAG = "catchcount-comp-pause";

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
  // the pause and its end are events with ids (see competitionLink.js, competitionEvents)
  const pauseId = paused ? `p${since}` : "";
  const lastSeg = pause && !paused && (pause.segments || []).length ? pause.segments[pause.segments.length - 1] : null;
  const resumeId = lastSeg ? `r${lastSeg.to}` : "";
  const showResume = !!lastSeg && !isAcked(resumeId, liveSyncDeps) && Date.now() - lastSeg.to < 3 * 3600 * 1000;

  // the sound / vibration / notification: once for every pause (and once when it ends)
  useEffect(() => {
    if (!link) {
      prevPaused.current = null;
      return;
    }
    const seen = readSeen();
    if (paused) {
      if (seen.paused !== since && !isAcked(pauseId, liveSyncDeps)) {
        writeSeen({ ...seen, paused: since });
        cancelScheduledBeeps(beepsRef.current);
        beepsRef.current = scheduleBeeps(Date.now(), PAUSE_BEEPS, PAUSE_BEEP_SEC);
        fireAlert({ title: t("tm.banner.title"), body: pause.reason ? `${pause.reason} — ${t("tm.banner.body")}` : t("tm.banner.body"), tag: TAG, vibrate: PAUSE_VIBRATE });
      }
    } else if (prevPaused.current === true) {
      // from "paused" to "resumed" while this screen was open: 3 beeps + 3 vibrations of 1.2 s
      cancelScheduledBeeps(beepsRef.current);
      beepsRef.current = scheduleBeeps(Date.now(), RESUME_BEEPS, PAUSE_BEEP_SEC);
      fireAlert({ title: t("tm.banner.resumedTitle"), body: t("tm.banner.resumed"), tag: TAG, vibrate: RESUME_VIBRATE });
    }
    prevPaused.current = paused;
  }, [link ? link.regId : null, paused, since]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Разбрах": stops the signal and tells the organizer that the message has been read
  const ack = (id) => {
    cancelScheduledBeeps(beepsRef.current);
    beepsRef.current = null;
    try { if (navigator.vibrate) navigator.vibrate(0); } catch { /* ignore */ }
    clearAlert(TAG);
    acknowledge(liveSyncDeps, id);
    force((n) => n + 1);
  };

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
        {isAcked(pauseId, liveSyncDeps) ? (
          <span className="shrink-0 self-center inline-flex items-center gap-1 text-xs font-semibold bg-white/20 rounded-lg px-2.5 py-2" data-testid="pause-acked"><CheckCheck className="w-4 h-4" />{t("nt.ack.confirmed")}</span>
        ) : (
          <button type="button" onClick={() => ack(pauseId)} className="shrink-0 self-center min-h-[44px] px-4 rounded-xl bg-white text-red-700 font-bold text-sm shadow" data-testid="pause-ack">{t("tm.ok")}</button>
        )}
      </div>
    );
  }
  if (link && showResume) {
    return (
      <div role="status" data-testid="resume-banner" className="bg-emerald-600 text-white px-4 py-2.5 flex items-center gap-3">
        <PlayCircle className="w-6 h-6 shrink-0" />
        <p className="text-sm font-semibold flex-1">{t("tm.banner.resumed")}</p>
        <button type="button" onClick={() => ack(resumeId)} className="shrink-0 min-h-[40px] px-4 rounded-xl bg-white text-emerald-700 font-bold text-sm shadow" data-testid="resume-ack">{t("tm.ok")}</button>
      </div>
    );
  }
  return null;
}
