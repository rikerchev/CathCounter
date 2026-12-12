import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Scale, CheckCheck, Check, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { hasRole } from "@/lib/roles";
import { parseOut, markOutDone, markOutSeen } from "@/lib/compInbox";
import { fmtKg } from "@/lib/competitionLive";
import { scheduleBeeps, cancelScheduledBeeps, unlockAudioOnFirstTouch } from "@/lib/beep";
import { fireAlert, clearAlert } from "@/lib/compAlert";
import { useToast } from "@/components/ui/use-toast";

// v6.022 - "Кантарна риба": the alert for the organizer / the administrator pops up OVER whatever page he is on. A
// participant landed a scale fish (CompetitionRegistration.msg_out, kind "scale", see lib/compInbox.js): it has to be
// weighed and released. Only for the administrator and the owners of water bodies (they organize the competitions);
// only the competitions they organize (the creator, the owner of the water body, any competition for the admin) of
// yesterday / today / tomorrow are looked at, the registrations about every 15 s while the page is visible, at once
// when the push notification wakes the page. The window stays until "Готово" (weighed and released - it is marked on
// the registration, so every device of the organizer stops showing it) or "По-късно" (closed here; the alert stays in
// the card "Съобщения от участници" on "Състезание в реално време").
// v6.023 - "Получих" confirms that the organizer has got the alert (he goes to weigh the fish): it is marked on the
// registration (seen) and the participant sees "the organizer received your message"; the window no longer shows it.
const POLL_MS = 15000;
const COMPS_MS = 5 * 60 * 1000;
const MAX_AGE_MS = 6 * 3600 * 1000;
const DISMISSED_KEY = "cc_scale_dismissed_v1";
const ALERTED_KEY = "cc_scale_alerted_v1";

function readList(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function addToList(key, ids) {
  try {
    const list = readList(key);
    for (const id of ids) if (!list.includes(id)) list.push(id);
    localStorage.setItem(key, JSON.stringify(list.slice(-60)));
  } catch {
    // ignore
  }
}

const hm = (ts) => (ts ? new Date(ts).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" }) : "");
const TAG = (id) => `catchcount-scale-${id}`;

export default function ScaleFishAlert() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { toast } = useToast();
  const navigate = useNavigate();
  const isAdmin = !!user && hasRole(user, "admin");
  // v6.024 - the administrator can switch the organizer alerts off in Профил (users.notify_organizer); the change
  // counts at once (the event of Профил), later the setting comes with the user
  const [orgOverride, setOrgOverride] = useState(null);
  useEffect(() => {
    const f = (e) => setOrgOverride(!(e && e.detail === false) ? false : true);
    window.addEventListener("cc-notify-organizer", f);
    return () => window.removeEventListener("cc-notify-organizer", f);
  }, []);
  const orgOff = orgOverride !== null ? orgOverride : !!user && user.notify_organizer === false;
  const enabled = !!user && hasRole(user, "water_owner") && !(isAdmin && orgOff);
  const [items, setItems] = useState([]);
  const [, force] = useState(0);
  const [busy, setBusy] = useState("");
  const compsRef = useRef({ at: 0, list: [] });
  const beepsRef = useRef(null);
  const busyPoll = useRef(false);

  useEffect(() => { unlockAudioOnFirstTouch(); }, []);

  const poll = useCallback(async () => {
    if (!enabled || busyPoll.current) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    busyPoll.current = true;
    try {
      const now = Date.now();
      if (now - compsRef.current.at > COMPS_MS) {
        const [all, wbs] = await Promise.all([base44.entities.Competition.list("-date", 30), base44.entities.WaterBody.list()]);
        const own = new Set((wbs || []).filter((w) => w.created_by_id === user.id).map((w) => w.id));
        const from = now - 36 * 3600 * 1000;
        const to = now + 36 * 3600 * 1000;
        const list = (all || []).filter((c) => {
          if (c.status !== "open" && c.status !== "closed") return false;
          const d = c.date ? new Date(c.date).getTime() : NaN;
          if (!(d >= from && d <= to)) return false;
          return isAdmin || c.created_by_id === user.id || own.has(c.water_body_id);
        });
        compsRef.current = { at: now, list };
      }
      const out = [];
      for (const c of compsRef.current.list) {
        const regs = await base44.entities.CompetitionRegistration.filter({ competition_id: c.id });
        for (const r of regs || []) {
          if (r.status !== "active" || r.approval === "pending") continue;
          for (const it of parseOut(r.msg_out)) {
            if (it.k === "scale" && !it.done && !it.seen && it.at && now - it.at < MAX_AGE_MS) {
              out.push({ ...it, regId: r.id, name: String(r.participant_name || "").trim() || "—", sector: String(r.assigned_sector || "").trim(), box: r.assigned_box == null ? "" : String(r.assigned_box).trim(), compId: c.id });
            }
          }
        }
      }
      out.sort((a, b) => a.at - b.at);
      setItems(out);
    } catch {
      // no signal / not allowed: tried again
    } finally {
      busyPoll.current = false;
    }
  }, [enabled, isAdmin, user]);

  useEffect(() => {
    if (!enabled) return undefined;
    poll();
    const id = setInterval(poll, POLL_MS);
    const onVis = () => { if (!document.hidden) poll(); };
    const onMsg = (e) => { if (e.data && e.data.type === "cc-comp-push" && e.data.kind === "inbox") { compsRef.current.at = 0; poll(); } };
    document.addEventListener("visibilitychange", onVis);
    if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", onMsg);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      if ("serviceWorker" in navigator) navigator.serviceWorker.removeEventListener("message", onMsg);
    };
  }, [enabled, poll]);

  const dismissed = readList(DISMISSED_KEY);
  const open = useMemo(() => items.filter((i) => !dismissed.includes(i.id)), [items, dismissed.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // the signal: once for every new alert (sound + notification with vibration)
  const openIds = open.map((i) => i.id).join(",");
  useEffect(() => {
    const fresh = open.filter((i) => !readList(ALERTED_KEY).includes(i.id));
    if (fresh.length === 0) return;
    addToList(ALERTED_KEY, fresh.map((i) => i.id));
    try {
      cancelScheduledBeeps(beepsRef.current);
      // v6.120 - 10 beeps of 0.4 s (before: 5 of 0.8 s)
      beepsRef.current = scheduleBeeps(Date.now(), 10, 0.4);
    } catch {
      // no audio here
    }
    const f = fresh[fresh.length - 1];
    fireAlert({ title: `${t("ib.scale")} — ${t("ib.scaleText")}`, body: `${f.name}${f.w > 0 ? ` · ${fmtKg(f.w)} ${t("comp.kg")}` : ""}`, tag: TAG(f.id), vibrate: [800, 300, 800, 300, 800] });
  }, [openIds]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!enabled || open.length === 0) return null;

  const stopSignal = () => {
    cancelScheduledBeeps(beepsRef.current);
    beepsRef.current = null;
    try { if (navigator.vibrate) navigator.vibrate(0); } catch { /* ignore */ }
    open.forEach((i) => clearAlert(TAG(i.id)));
  };
  const done = async (it) => {
    setBusy(it.id);
    try {
      await markOutDone({ get: (id) => base44.entities.CompetitionRegistration.get(id), update: (id, d) => base44.entities.CompetitionRegistration.update(id, d) }, it.regId, [it.id]);
      addToList(DISMISSED_KEY, [it.id]);
      clearAlert(TAG(it.id));
      setItems((cur) => cur.filter((x) => x.id !== it.id));
      if (open.length <= 1) stopSignal();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };
  const got = async (it) => {
    setBusy(it.id);
    try {
      await markOutSeen({ get: (id) => base44.entities.CompetitionRegistration.get(id), update: (id, d) => base44.entities.CompetitionRegistration.update(id, d) }, it.regId, [it.id]);
      addToList(DISMISSED_KEY, [it.id]);
      clearAlert(TAG(it.id));
      setItems((cur) => cur.filter((x) => x.id !== it.id));
      if (open.length <= 1) stopSignal();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };
  const later = () => {
    stopSignal();
    addToList(DISMISSED_KEY, open.map((i) => i.id));
    force((n) => n + 1);
  };
  const toCompetition = () => {
    const c = open[0].compId;
    later();
    navigate(`/competition-live?comp=${c}`);
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="scale-title" data-testid="scale-alert">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-card shadow-2xl border-2 border-red-500 overflow-hidden">
        <div className="bg-red-600 text-white px-4 py-3 flex items-center gap-2">
          <Scale className="w-6 h-6 shrink-0" />
          <p id="scale-title" className="font-extrabold text-base leading-tight">{t("ib.scale")} — {t("ib.scaleText")}</p>
        </div>
        <div className="px-4 py-3 space-y-2 max-h-[60vh] overflow-y-auto">
          {open.map((it) => {
            const place = [it.sector, it.box].filter(Boolean).join("·");
            return (
              <div key={it.id} className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/60 dark:bg-red-900/10 p-2.5" data-testid="scale-item">
                <div className="min-w-0 leading-tight">
                  <p className="text-base font-bold text-slate-800 dark:text-foreground break-words">{it.name}{place ? <span className="ml-1.5 text-xs font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-accent text-slate-600 dark:text-foreground align-middle">{place}</span> : null}</p>
                  <p className="text-sm text-red-700 dark:text-red-400 font-semibold">{it.w > 0 ? `${fmtKg(it.w)} ${t("comp.kg")}` : ""} <span className="text-xs font-normal text-slate-400">{hm(it.at)}</span></p>
                </div>
                <div className="flex gap-2 mt-2">
                  <button type="button" onClick={() => got(it)} disabled={busy === it.id} className="flex-1 min-h-[44px] px-3 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-1 disabled:opacity-60" data-testid="scale-got">
                    {busy === it.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}{t("ib.got")}
                  </button>
                  <button type="button" onClick={() => done(it)} disabled={busy === it.id} className="flex-1 min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-1 disabled:opacity-60" data-testid="scale-done">
                    {busy === it.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCheck className="w-4 h-4" />}{t("ib.done")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="px-4 pb-4 flex gap-2">
          <button type="button" onClick={later} className="flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-border text-slate-700 dark:text-foreground font-semibold text-sm" data-testid="scale-later">{t("ib.later")}</button>
          <button type="button" onClick={toCompetition} className="flex-1 min-h-[44px] rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-semibold text-sm" data-testid="scale-open">{t("ib.open")}</button>
        </div>
      </div>
    </div>
  );
}
