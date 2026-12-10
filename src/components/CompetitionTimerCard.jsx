import React, { useEffect, useState } from "react";
import { Timer, Pencil, PauseCircle, PlayCircle, Loader2, Megaphone, CheckCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import DialogSaveBar from "@/components/DialogSaveBar";
import { TimeField } from "@/components/CompetitionPanel";
import { COMP_KEYS } from "@/lib/competition";
import { parseRaceTimes, stringifyRaceTimes, parsePause, stringifyPause, startPause, endPause, raceStatus, pausedTotal, parseNotice, makeNotice, stringifyNotice } from "@/lib/competitionLink";
import { makeMsg, addMsg } from "@/lib/compInbox";

// v6.011 — "Състезание в реално време": the TIMER of the race (what stage it is in and how long to the next
// time), for everybody who follows it; for the organizer / the administrator also the editing of the times
// (without touching the draw) and the PAUSE of the race: while it is on, the participants' screens show the message
// to stop fishing (components/CompetitionPauseBanner.jsx). The end of the race is not moved by a pause: the
// organizer sets it himself by editing the times.
const KEY_LABEL = { settle: "sesscomp.inputSettle", heavy: "sesscomp.inputHeavy", start: "sesscomp.inputStart", end: "sesscomp.inputEnd" };
const PHASE_LABEL = { before: "tm.phase.before", settle: "tm.phase.settle", heavy: "tm.phase.heavy", race: "tm.phase.race", ended: "tm.phase.ended" };
const UNTIL_LABEL = { settle: "tm.until.settle", heavy: "tm.until.heavy", start: "tm.until.start", end: "tm.until.end" };

export function fmtClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
const hm = (ts) => (ts == null ? "—" : new Date(ts).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" }));

export default function CompetitionTimerCard({ comp, canManage, canEditTimes = true, onChanged, ackSummary = null, participants = [], replyTo = null, onReplyHandled = null }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [now, setNow] = useState(Date.now());
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({ settle: "", heavy: "", start: "", end: "" });
  const [pauseOpen, setPauseOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  // v6.013 — the pop-up message to the participants
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgText, setMsgText] = useState("");
  // v6.020 - to everybody, or to the chosen participants only (their registration ids)
  const [msgTo, setMsgTo] = useState("all");
  const [msgSel, setMsgSel] = useState([]);

  // "Отговори" on a message of a participant: the dialog opens with him chosen
  useEffect(() => {
    if (!replyTo) return;
    setMsgTo("sel");
    setMsgSel([replyTo.regId]);
    setMsgText("");
    setMsgOpen(true);
    if (onReplyHandled) onReplyHandled();
  }, [replyTo]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const pause = parsePause(comp && comp.race_pause);
  const st = raceStatus(comp && comp.race_times, comp && comp.date, pause, now);
  const paused = st.paused;

  const openEdit = () => {
    setForm({ settle: "", heavy: "", start: "", end: "", ...(parseRaceTimes(comp.race_times) || {}) });
    setEditOpen(true);
  };

  // v6.012 — after the pause / resume is saved the server sends the notification to the phones of the participants
  // (it reads the state from the database); a failure here never undoes the pause
  const notifyPhones = async () => {
    try {
      const r = await base44.push.competitionPause(comp.id);
      if (r && r.devices > 0) toast({ title: `${t("tm.push.sent")}: ${r.sent}/${r.devices}` });
      if (r && r.devices > 0 && r.sent === 0) toast({ title: t("tm.push.fail"), variant: "destructive" });
    } catch {
      toast({ title: t("tm.push.fail"), variant: "destructive" });
    }
  };

  const lastNotice = parseNotice(comp && comp.race_notice);

  // v6.013 — the message is saved in the competition first (every device reads it there), then the phones are told
  // v6.020 - a private message: saved in the competition's list first, then only the chosen phones are told
  const sendPrivate = async () => {
    const msg = makeMsg(msgText, msgSel);
    if (!msg) return;
    setBusy(true);
    try {
      let latest = comp;
      try {
        const fresh = await base44.entities.Competition.get(comp.id);
        if (fresh && fresh.id === comp.id) latest = fresh;
      } catch {
        // the copy on the screen
      }
      await base44.entities.Competition.update(comp.id, { race_msgs: addMsg(latest.race_msgs, msg) });
      setMsgOpen(false);
      setMsgText("");
      toast({ title: `${t("ms.sentTo")}: ${msg.to.length}` });
      if (onChanged) await onChanged();
      try {
        const r = await base44.push.competitionMessage(comp.id, msg.id);
        if (r && r.devices > 0) toast({ title: `${t("tm.push.sent")}: ${r.sent}/${r.devices}` });
      } catch {
        toast({ title: t("tm.push.fail"), variant: "destructive" });
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const sendNotice = async () => {
    if (msgTo === "sel") return sendPrivate();
    const notice = makeNotice(msgText);
    if (!notice) return;
    setBusy(true);
    try {
      await base44.entities.Competition.update(comp.id, { race_notice: stringifyNotice(notice) });
      setMsgOpen(false);
      setMsgText("");
      toast({ title: t("nt.sentToast") });
      if (onChanged) await onChanged();
      try {
        const r = await base44.push.competitionMessage(comp.id);
        if (r && r.devices > 0) toast({ title: `${t("tm.push.sent")}: ${r.sent}/${r.devices}` });
      } catch {
        // the message is in the competition anyway: the phones with the app open get it in 20 s
        toast({ title: t("tm.push.fail"), variant: "destructive" });
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const fail = (err) => toast({ title: t("wb.errorSaving"), description: (err && err.message) || "", variant: "destructive" });

  // v6.018 — a change of the times is told to every participant by itself (a message with its own id, which each of
  // them confirms with "Разбрах"): the new times are saved together with the message, then the phones are told
  const saveTimes = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const next = stringifyRaceTimes(form);
      const changed = next !== stringifyRaceTimes(parseRaceTimes(comp.race_times));
      const parsed = parseRaceTimes(next);
      const lines = parsed ? COMP_KEYS.filter((k) => parsed[k]).map((k) => `${t(KEY_LABEL[k])} ${parsed[k]}`).join(", ") : "";
      const notice = changed && parsed ? makeNotice(`${t("nt.timesBody")} ${lines}`, Date.now(), { kind: "times", times: parsed }) : null;
      await base44.entities.Competition.update(comp.id, notice ? { race_times: next, race_notice: stringifyNotice(notice) } : { race_times: next });
      toast({ title: t("ct.saved") });
      setEditOpen(false);
      if (onChanged) await onChanged();
      if (notice) {
        try {
          const r = await base44.push.competitionMessage(comp.id);
          if (r && r.devices > 0) toast({ title: `${t("tm.push.sent")}: ${r.sent}/${r.devices}` });
        } catch {
          // the message is in the competition anyway: the phones with the app open get it in 20 s
          toast({ title: t("tm.push.fail"), variant: "destructive" });
        }
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const doPause = async () => {
    setBusy(true);
    try {
      // the pause is read again from the server first, so a second organizer's pause is never lost
      let latest = comp;
      try {
        const fresh = await base44.entities.Competition.get(comp.id);
        if (fresh && fresh.id === comp.id) latest = fresh;
      } catch {
        // the copy on the screen
      }
      await base44.entities.Competition.update(comp.id, { race_pause: stringifyPause(startPause(latest.race_pause, reason)) });
      toast({ title: t("tm.pausedToast") });
      setPauseOpen(false);
      setReason("");
      if (onChanged) await onChanged();
      await notifyPhones();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const doResume = async () => {
    setBusy(true);
    try {
      let latest = comp;
      try {
        const fresh = await base44.entities.Competition.get(comp.id);
        if (fresh && fresh.id === comp.id) latest = fresh;
      } catch {
        // the copy on the screen
      }
      await base44.entities.Competition.update(comp.id, { race_pause: stringifyPause(endPause(latest.race_pause)) });
      toast({ title: t("tm.resumedToast") });
      setPauseOpen(false);
      if (onChanged) await onChanged();
      await notifyPhones();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl bg-white border border-slate-100 dark:bg-card dark:border-border p-3 shadow-sm space-y-2" data-testid="timer-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold text-slate-800 dark:text-foreground flex items-center gap-1.5 text-[13px]">
          <Timer className="w-3.5 h-3.5 text-cyan-600" /> {t("tm.title")}
        </h2>
        {paused && (
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-600 text-white" data-testid="timer-paused-tag">{t("tm.phase.paused")}</span>
        )}
      </div>

      {st.phase === "none" ? (
        <p className="text-sm text-slate-400" data-testid="timer-none">{t("tm.noTimes")}</p>
      ) : (
        <div className="text-center">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-muted-foreground" data-testid="timer-phase">{t(PHASE_LABEL[st.phase])}</p>
          {st.ms != null && (
            <>
              <p className={`text-xl leading-tight font-bold tabular-nums ${paused ? "text-slate-300 dark:text-muted-foreground" : "text-slate-800 dark:text-foreground"}`} data-testid="timer-clock">{fmtClock(st.ms)}</p>
              <p className="text-[10px] text-slate-400">{t(UNTIL_LABEL[st.nextKey])} · {hm(st.nextTs)}</p>
            </>
          )}
        </div>
      )}

      {paused && (
        <div className="rounded-lg bg-red-50 border border-red-200 dark:bg-red-900/10 dark:border-red-900/40 p-2 text-center" data-testid="timer-pause-box">
          <p className="text-xs font-bold text-red-700 dark:text-red-400">{t("tm.paused")}</p>
          <p className="text-lg leading-tight font-bold tabular-nums text-red-700 dark:text-red-400" data-testid="timer-pause-clock">{fmtClock(now - pause.since)}</p>
          <p className="text-[11px] text-red-600 dark:text-red-400">{t("tm.pausedSince")} {hm(pause.since)}{pause.reason ? ` · ${pause.reason}` : ""}</p>
          {st.times.end != null && st.phase !== "ended" && <p className="text-[11px] text-red-600 dark:text-red-400">{t("tm.endStays")} {hm(st.times.end)}</p>}
        </div>
      )}

      {st.phase !== "none" && (
        <div className="grid grid-cols-4 gap-1" data-testid="timer-times">
          {COMP_KEYS.map((k) => {
            const done = st.times[k] != null && st.times[k] <= now;
            return (
              <div key={k} className={`rounded-md px-1 py-1 text-center ${st.times[k] == null ? "bg-slate-50 text-slate-300 dark:bg-accent" : done ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400" : "bg-slate-50 text-slate-700 dark:bg-accent dark:text-foreground"}`}>
                <p className="text-[8px] leading-tight text-slate-500 dark:text-muted-foreground break-words min-h-[20px]">{t(KEY_LABEL[k])}</p>
                <p className="text-xs font-bold tabular-nums">{hm(st.times[k])}</p>
              </div>
            );
          })}
        </div>
      )}

      {pause && pause.segments.length > 0 && (
        <p className="text-[11px] text-slate-500 dark:text-muted-foreground" data-testid="timer-pause-log">
          {t("tm.pausesTotal")}: {pause.segments.length} · {fmtClock(pausedTotal(pause, now))}
        </p>
      )}

      {canManage && (
        <div className="flex flex-wrap gap-1.5" data-testid="timer-manage">
          {canEditTimes && <Button type="button" variant="outline" className="min-h-[34px] h-auto py-1 px-2 text-xs leading-tight whitespace-normal flex-1 min-w-[120px]" onClick={openEdit} data-testid="timer-edit">
            <Pencil className="w-3.5 h-3.5 mr-1" /> {t("tm.edit")}
          </Button>}
          {paused ? (
            <Button type="button" className="min-h-[34px] h-auto py-1 px-2 text-xs leading-tight whitespace-normal flex-1 min-w-[120px] bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => setPauseOpen(true)} data-testid="timer-resume">
              <PlayCircle className="w-3.5 h-3.5 mr-1" /> {t("tm.resume")}
            </Button>
          ) : (
            <Button type="button" className="min-h-[34px] h-auto py-1 px-2 text-xs leading-tight whitespace-normal flex-1 min-w-[120px] bg-red-600 hover:bg-red-700 text-white" onClick={() => setPauseOpen(true)} disabled={st.phase === "ended"} data-testid="timer-pause">
              <PauseCircle className="w-3.5 h-3.5 mr-1" /> {t("tm.pause")}
            </Button>
          )}
          <Button type="button" variant="outline" className="min-h-[34px] h-auto py-1 px-2 text-xs leading-tight whitespace-normal flex-1 min-w-[120px]" onClick={() => { setMsgTo("all"); setMsgSel([]); setMsgOpen(true); }} data-testid="timer-notice">
            <Megaphone className="w-3.5 h-3.5 mr-1" /> {t("nt.send")}
          </Button>
        </div>
      )}
      {canManage && lastNotice && (
        <p className="text-[10px] text-slate-500 dark:text-muted-foreground break-words" data-testid="timer-notice-last">
          {t("nt.last")}: {lastNotice.text}{lastNotice.at ? ` · ${hm(lastNotice.at)}` : ""}
        </p>
      )}
      {canManage && ackSummary && (
        <details className="rounded-lg bg-slate-50 dark:bg-accent px-2 py-1.5" data-testid="ack-summary">
          <summary className="text-[11px] font-semibold text-slate-700 dark:text-foreground cursor-pointer select-none flex items-center gap-1">
            <CheckCheck className={`w-3.5 h-3.5 shrink-0 ${ackSummary.missing.length === 0 ? "text-emerald-600" : "text-amber-500"}`} />
            <span className="min-w-0 break-words">{t("nt.ack.summary")} „{t(`nt.ack.${ackSummary.kind}`)}“ ({hm(ackSummary.at)}): <span data-testid="ack-count">{ackSummary.acked}/{ackSummary.total}</span></span>
          </summary>
          {ackSummary.missing.length > 0 ? (
            <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400" data-testid="ack-missing">
              <p className="font-semibold">{t("nt.ack.missing")}:</p>
              <p className="break-words">{ackSummary.missing.join(", ")}</p>
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">{t("nt.ack.all")}</p>
          )}
        </details>
      )}
      {canManage && <p className="text-[9px] leading-snug text-slate-400">{t("tm.endHint")}</p>}

      {/* edit the times — the draw is not touched */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogSaveBar title={<>{t("ct.title")} — {comp.title}</>} formId="live-race-times-form" saving={busy} onCancel={() => setEditOpen(false)} />
          <form id="live-race-times-form" onSubmit={saveTimes} className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("ct.hint")}</p>
            <div className="grid grid-cols-2 gap-3">
              {COMP_KEYS.map((k) => (
                <div key={k} className="space-y-1">
                  <Label className="text-xs text-slate-600 dark:text-muted-foreground">{t(KEY_LABEL[k])}</Label>
                  <TimeField value={form[k] || ""} label={t(KEY_LABEL[k])} className="h-11 text-lg px-3 tabular-nums" onCommit={(v) => setForm((f) => ({ ...f, [k]: v }))} />
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("tm.editLive")}</p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400">{t("ct.noDrawImpact")}</p>
          </form>
        </DialogContent>
      </Dialog>

      {/* the message to the participants */}
      <Dialog open={msgOpen} onOpenChange={(o) => { if (!busy) setMsgOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("nt.send")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("nt.hint")}</p>
            {/* v6.020 - to whom */}
            <div className="space-y-1.5" data-testid="msg-to">
              <p className="text-xs font-semibold text-slate-600 dark:text-muted-foreground">{t("ms.to")}</p>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => setMsgTo("all")} className={`flex-1 min-h-[36px] rounded-lg border text-xs font-semibold ${msgTo === "all" ? "bg-cyan-600 border-cyan-600 text-white" : "border-slate-300 dark:border-border text-slate-700 dark:text-foreground"}`} data-testid="msg-to-all">{t("ms.all")}</button>
                <button type="button" onClick={() => setMsgTo("sel")} className={`flex-1 min-h-[36px] rounded-lg border text-xs font-semibold ${msgTo === "sel" ? "bg-cyan-600 border-cyan-600 text-white" : "border-slate-300 dark:border-border text-slate-700 dark:text-foreground"}`} data-testid="msg-to-sel">{t("ms.selected")}{msgSel.length ? ` (${msgSel.length})` : ""}</button>
              </div>
              {msgTo === "sel" && (
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-border divide-y divide-slate-100 dark:divide-border" data-testid="msg-recipients">
                  {participants.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 px-2 py-1.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={msgSel.includes(p.id)}
                        onChange={(e) => setMsgSel((cur) => (e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id)))}
                        data-testid={`msg-rcpt-${p.id}`}
                      />
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      {p.place && <span className="text-[11px] text-slate-400 shrink-0">{p.place}</span>}
                    </label>
                  ))}
                  {participants.length === 0 && <p className="px-2 py-2 text-xs text-slate-400">{t("cl.noParticipants")}</p>}
                </div>
              )}
            </div>
            <textarea
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              maxLength={500}
              rows={4}
              placeholder={t("nt.placeholder")}
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              data-testid="notice-input"
            />
            <p className="text-[11px] text-slate-400 text-right">{msgText.length}/500</p>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setMsgOpen(false)} disabled={busy}>{t("common.cancel")}</Button>
            <Button type="button" className="min-h-[44px] bg-cyan-600 hover:bg-cyan-700 text-white" onClick={sendNotice} disabled={busy || !msgText.trim() || (msgTo === "sel" && msgSel.length === 0)} data-testid="notice-send">
              {busy && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}{t("nt.sendBtn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* pause / resume */}
      <Dialog open={pauseOpen} onOpenChange={(o) => { if (!busy) setPauseOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{paused ? t("tm.resume") : t("tm.pause")}</DialogTitle>
          </DialogHeader>
          {paused ? (
            <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("tm.resumeConfirm")}</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("tm.pauseConfirm")}</p>
              <div className="space-y-1">
                <Label className="text-xs">{t("tm.reason")}</Label>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("tm.reasonPh")} maxLength={120} className="min-h-[44px]" data-testid="pause-reason-input" />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setPauseOpen(false)} disabled={busy}>{t("common.cancel")}</Button>
            {paused ? (
              <Button type="button" className="min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white" onClick={doResume} disabled={busy} data-testid="pause-confirm-resume">
                {busy && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}{t("tm.resume")}
              </Button>
            ) : (
              <Button type="button" className="min-h-[44px] bg-red-600 hover:bg-red-700 text-white" onClick={doPause} disabled={busy} data-testid="pause-confirm">
                {busy && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}{t("tm.pause")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
