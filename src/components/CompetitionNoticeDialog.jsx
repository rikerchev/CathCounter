import React, { useEffect, useRef, useState } from "react";
import { Megaphone } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import * as sessionStore from "@/lib/sessionStore";
import { fireAlert, clearAlert } from "@/lib/compAlert";
import { scheduleBeeps, cancelScheduledBeeps, unlockAudioOnFirstTouch } from "@/lib/beep";
import { PAUSE_BEEPS, PAUSE_BEEP_SEC, PAUSE_VIBRATE } from "@/lib/competitionLink";
import { COMP_KEYS } from "@/lib/competition";
import { acknowledge, isAcked } from "@/lib/eventAck";
import { liveSyncDeps } from "@/hooks/useCompetitionLiveSync";
import { useToast } from "@/components/ui/use-toast";

// v6.013 — the message of the organizer / the administrator to the participants: it pops up OVER whatever page the
// angler is on (Layout mounts this once), with the same signal as a pause (10 beeps of 1.2 s + 10 vibrations of 1.2 s) and a notification, and stays until the
// angler confirms it ("Разбрах"). Every message has its own id; a confirmed one never comes back. A message that is
// older than 6 hours when the session is linked is not shown (it belongs to an earlier race).
// With a locked screen the push notification (public/sw.js, kind "notice") carries the message; opening the app shows
// this window at once (the message is read from the competition when the app is opened).
const ACK_KEY = "cc_notice_acked_v1";
const ALERTED_KEY = "cc_notice_alerted_v1";
const OLD_MS = 6 * 3600 * 1000;
// v6.023 — the feedback "the organizer received your message / scale fish": a short notice (and a short vibration) the first
// time an item of the participant is marked received (level 1) or done (level 2); an answer older than 10 minutes is not announced
const FB_KEY = "cc_out_fb_v1";
const FB_FRESH_MS = 10 * 60 * 1000;
export function newFeedback(out, known, now = Date.now()) {
  const res = [];
  for (const it of out || []) {
    const level = it.done ? 2 : it.seen ? 1 : 0;
    if (level === 0 || (known[it.id] || 0) >= level) continue;
    const at = level === 2 ? it.done : it.seen;
    res.push({ id: it.id, level, k: it.k, fresh: now - at < FB_FRESH_MS });
  }
  return res;
}
// v6.018 — the message "the times changed" (kind "times") is shown in the language of the participant, one time per line
const KEY_LABEL = { settle: "sesscomp.inputSettle", heavy: "sesscomp.inputHeavy", start: "sesscomp.inputStart", end: "sesscomp.inputEnd" };

function readList(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function addToList(key, id) {
  try {
    const list = readList(key).filter((x) => x !== id);
    list.push(id);
    localStorage.setItem(key, JSON.stringify(list.slice(-30)));
  } catch {
    // ignore
  }
}

export default function CompetitionNoticeDialog() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [, force] = useState(0);
  const beepsRef = useRef(null);
  useEffect(() => { unlockAudioOnFirstTouch(); }, []);
  useEffect(() => sessionStore.subscribe(() => force((n) => n + 1)), []);

  const comp = sessionStore.getCompetition();
  const link = comp && comp.enabled ? comp.link : null;
  // v6.020 — the message to everybody and the private messages for this angler; the oldest one not confirmed yet is shown
  const cands = [];
  if (link && !link.invalid) {
    if (link.notice) cands.push(link.notice);
    for (const m of link.msgs || []) cands.push({ ...m, priv: true });
  }
  const acked = readList(ACK_KEY);
  const notice = cands
    .filter((n) => (!n.at || Date.now() - n.at < OLD_MS) && !acked.includes(n.id) && !isAcked(n.id, liveSyncDeps))
    .sort((a, b) => (a.at || 0) - (b.at || 0))[0] || null;
  const open = !!notice;

  // v6.023 — the organizer has received / done what the angler sent: he is told on whatever page he is
  const outSig = link && !link.invalid ? JSON.stringify(link.out || []) : "";
  useEffect(() => {
    if (!outSig) return;
    try {
      const known = JSON.parse(localStorage.getItem(FB_KEY) || "{}") || {};
      const fresh = newFeedback(JSON.parse(outSig), known);
      if (fresh.length === 0) return;
      for (const f of fresh) known[f.id] = f.level;
      const keys = Object.keys(known);
      if (keys.length > 40) for (const k of keys.slice(0, keys.length - 40)) delete known[k];
      localStorage.setItem(FB_KEY, JSON.stringify(known));
      const show = fresh.filter((f) => f.fresh);
      if (show.length === 0) return;
      const best = show.some((f) => f.level === 2) ? 2 : 1;
      toast({ title: best === 2 ? t("ib.fb.done") : t("ib.fb.seen") });
      try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch { /* ignore */ }
    } catch {
      // ignore
    }
  }, [outSig]); // eslint-disable-line react-hooks/exhaustive-deps

  // the signal: once for every message (also when the page is opened again with the message still waiting)
  useEffect(() => {
    if (!open) return;
    if (readList(ALERTED_KEY).includes(notice.id)) return;
    addToList(ALERTED_KEY, notice.id);
    try {
      cancelScheduledBeeps(beepsRef.current);
      beepsRef.current = scheduleBeeps(Date.now(), PAUSE_BEEPS, PAUSE_BEEP_SEC);
    } catch {
      // no audio here
    }
    fireAlert({ title: notice.priv ? t("nt.privateTitle") : notice.kind === "times" ? t("nt.timesTitle") : t("nt.title"), body: notice.text, tag: `catchcount-comp-notice-${notice.id}`, vibrate: PAUSE_VIBRATE });
  }, [open, notice ? notice.id : ""]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const isTimes = notice.kind === "times" && notice.times;
  const ok = () => {
    cancelScheduledBeeps(beepsRef.current);
    beepsRef.current = null;
    try { if (navigator.vibrate) navigator.vibrate(0); } catch { /* ignore */ }
    addToList(ACK_KEY, notice.id);
    acknowledge(liveSyncDeps, notice.id); // tells the organizer that the message has been read (lib/eventAck.js)
    clearAlert(`catchcount-comp-notice-${notice.id}`);
    force((n) => n + 1);
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="notice-title" data-testid="notice-dialog">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-card shadow-2xl border-2 border-amber-400 overflow-hidden">
        <div className="bg-amber-500 text-white px-4 py-3 flex items-center gap-2">
          <Megaphone className="w-6 h-6 shrink-0" />
          <p id="notice-title" className="font-extrabold text-base leading-tight">{notice.priv ? t("nt.privateTitle") : isTimes ? t("nt.timesTitle") : t("nt.title")}</p>
        </div>
        <div className="px-4 py-4 space-y-3">
          {isTimes ? (
            <div data-testid="notice-times">
              <p className="text-sm text-slate-600 dark:text-muted-foreground mb-2">{t("nt.timesBody")}</p>
              <div className="grid grid-cols-2 gap-2">
                {COMP_KEYS.filter((k) => notice.times[k]).map((k) => (
                  <div key={k} className="rounded-lg bg-amber-50 dark:bg-amber-900/10 px-2 py-1.5 text-center">
                    <p className="text-[11px] leading-tight text-slate-600 dark:text-muted-foreground">{t(KEY_LABEL[k])}</p>
                    <p className="text-xl font-bold tabular-nums text-slate-800 dark:text-foreground">{notice.times[k]}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-base leading-snug text-slate-800 dark:text-foreground whitespace-pre-wrap break-words" data-testid="notice-text">{notice.text}</p>
          )}
          {notice.at && (
            <p className="text-[11px] text-slate-400">{new Date(notice.at).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" })}</p>
          )}
          <button type="button" onClick={ok} className="w-full min-h-[48px] rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-semibold text-base" data-testid="notice-ack">
            {t("tm.ok")}
          </button>
        </div>
      </div>
    </div>
  );
}
