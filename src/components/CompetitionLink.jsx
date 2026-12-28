import React, { useState, useEffect, useCallback, useRef } from "react";
import { Link2, Loader2, RefreshCw, X, CheckCircle2, AlertTriangle, Pencil, Trophy, ArrowUp, ArrowDown, MessageSquare, Scale, Check, CheckCheck, Clock } from "lucide-react";
import OrganizerMessageDialog from "@/components/OrganizerMessageDialog";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import * as sessionStore from "@/lib/sessionStore";
import { pickableCompetitions, matchRegistrations, makeLink, computeLiveCatch, liveSig, parseRaceTimes, autoCandidates } from "@/lib/competitionLink";
import { useToast } from "@/components/ui/use-toast";
import { pickDefault } from "@/lib/competitionLive";
import { pendingOut } from "@/lib/compInbox";
import { liveSyncDeps } from "@/hooks/useCompetitionLiveSync";
import { useFipsRestrictedLink } from "@/hooks/useFipsRestricted"; // v7.051

// v6.003 — Competition mode: the angler picks the announced competition he takes part in. The app looks for
// him in the list of the participants (his registration - his own or one he made for somebody else) and links
// the session to that registration, with the sector and the box drawn for him. From then on every fish landed
// in the race is reported to the competition by itself (see hooks/useCompetitionLiveSync.js).
const CACHE_KEY = "cc_link_cache_v1";

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
  } catch {
    return null;
  }
}
function writeCache(v) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(v));
  } catch {
    // ignore
  }
}

// the registration as it is on the server now (the cached copy when there is no signal)
async function freshReg(reg) {
  try {
    const row = await base44.entities.CompetitionRegistration.get(reg.id);
    return row && row.id === reg.id ? row : reg;
  } catch {
    return reg;
  }
}

// the competitions and the registrations of the user: from the server, or (no signal) from the last copy
async function loadLinkData(user) {
  try {
    const [all, rs] = await Promise.all([
      base44.entities.Competition.list("-date", 100),
      base44.entities.CompetitionRegistration.list("-created_at", 1000),
    ]);
    const mine = (rs || []).filter((r) => r.approval !== "pending" && matchRegistrations([r], r.competition_id, user).length > 0);
    writeCache({ at: Date.now(), comps: all || [], regs: mine });
    return { comps: all || [], regs: mine };
  } catch {
    const cache = readCache();
    return cache && Array.isArray(cache.comps) ? { comps: cache.comps, regs: cache.regs || [] } : null;
  }
}

function fmtDate(d, lang) {
  if (!d) return "";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "";
  return x.toLocaleDateString(lang === "bg" ? "bg-BG" : "en-GB", { day: "2-digit", month: "2-digit" });
}

const kg = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

// "Сектор А · бокс 5" / "бокс 5" / "жребият още не е теглен"
export function placeText(t, sector, box) {
  if (!box) return t("cmpl.noDraw");
  return `${sector ? `${t("cl.sector")} ${sector} · ` : ""}${t("cl.box")} ${box}`;
}

function LinkDialog({ open, onOpenChange, link }) {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;
  const [state, setState] = useState("loading"); // loading | ready | offline
  const [comps, setComps] = useState([]);
  const [regs, setRegs] = useState([]);
  const [compId, setCompId] = useState("");
  const [regId, setRegId] = useState("");

  const load = useCallback(async () => {
    setState("loading");
    // no signal on the water: the last list that was loaded (when there is one)
    const data = await loadLinkData(userRef.current);
    if (data) {
      setComps(data.comps);
      setRegs(data.regs);
      setState("ready");
    } else {
      setState("offline");
    }
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const list = pickableCompetitions(comps);
  // the competition shown first: the one already linked, else the one of the angler that is closest in time
  useEffect(() => {
    if (!open || state !== "ready" || compId) return;
    const first = (link && list.find((c) => c.id === link.competitionId)) || pickDefault(list, regs, user && user.id) || null;
    if (first) setCompId(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, state, list.length]);

  const mine = compId ? matchRegistrations(regs, compId, user) : [];
  useEffect(() => {
    if (mine.length === 0) {
      if (regId) setRegId("");
      return;
    }
    if (!mine.some((r) => r.id === regId)) {
      setRegId((link && mine.find((r) => r.id === link.regId)) ? link.regId : mine[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compId, mine.length]);

  const comp = list.find((c) => c.id === compId) || null;
  const reg = mine.find((r) => r.id === regId) || null;

  const confirm = async () => {
    if (!comp || !reg) return;
    // the freshest copy of the registration: what its other sessions have already sent is part of the live catch
    const latest = await freshReg(reg);
    sessionStore.setCompetitionLink(makeLink(comp, latest, sessionStore.getCompetition().sid));
    // v6.005 — the times the organizer set for the race become the timers (nothing to type)
    sessionStore.applyLinkTimers(parseRaceTimes(comp.race_times), comp.date);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("cmpl.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {state === "loading" && (
            <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" />{t("cmpl.loading")}</p>
          )}
          {state === "offline" && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("cmpl.needNet")}</p>
              <Button variant="outline" onClick={load} className="h-10"><RefreshCw className="w-4 h-4 mr-1.5" />{t("cmpl.retry")}</Button>
            </div>
          )}
          {state === "ready" && list.length === 0 && <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("cmpl.noComps")}</p>}
          {state === "ready" && list.length > 0 && (
            <>
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-600 dark:text-muted-foreground">{t("cmpl.pick")}</p>
                <Select value={compId} onValueChange={(v) => { setCompId(v); setRegId(""); }}>
                  <SelectTrigger className="h-11" data-testid="cmpl-select"><SelectValue placeholder={t("cmpl.pick")} /></SelectTrigger>
                  <SelectContent>
                    {list.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.title}{c.date ? ` · ${fmtDate(c.date, lang)}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {comp && mine.length === 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/10 dark:border-amber-900/40 p-3 space-y-1" data-testid="cmpl-notlisted">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-400"><AlertTriangle className="w-4 h-4 flex-shrink-0" />{t("cmpl.notListed")}</p>
                  <p className="text-xs text-amber-700 dark:text-amber-500">{t("cmpl.notListedHelp")}</p>
                </div>
              )}
              {comp && mine.length > 0 && (
                <div className="space-y-1.5" data-testid="cmpl-listed">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-4 h-4 flex-shrink-0" />{t("cmpl.listed")}</p>
                  {mine.map((r) => {
                    const on = r.id === regId;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRegId(r.id)}
                        className={`w-full text-left rounded-xl border p-2.5 ${on ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-900/20" : "border-slate-200 dark:border-border bg-white dark:bg-card"}`}
                      >
                        <span className="block text-sm font-medium text-slate-800 dark:text-foreground break-words">
                          {r.participant_name}
                          {r.slot_type === "reserve" && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-accent align-middle">{t("cl.reserve")}</span>}
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-muted-foreground">{placeText(t, String(r.assigned_sector || "").trim(), r.assigned_box == null ? "" : String(r.assigned_box).trim())}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="h-11">{t("cmpl.cancel")}</Button>
          <Button onClick={confirm} disabled={!comp || !reg} className="h-11 bg-cyan-600 hover:bg-cyan-700" data-testid="cmpl-confirm">
            <Link2 className="w-4 h-4 mr-1.5" />{t("cmpl.link")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// v6.013 — "Класиране: #3 от 28" and the neighbours (who is just ahead and how far, who is just behind)
export function StandingLines({ standing }) {
  const { t } = useLanguage();
  const st = standing;
  const nb = (arrow, who, sign) => (
    <p className="flex items-center gap-1 text-[13px] text-slate-500 dark:text-muted-foreground min-w-0" data-testid={`cmpl-standing-${arrow}`}>
      {arrow === "prev" ? <ArrowUp className="w-3.5 h-3.5 shrink-0 text-red-500" /> : <ArrowDown className="w-3.5 h-3.5 shrink-0 text-emerald-600" />}
      <span className="truncate">{who.name}</span>
      {/* v6.021 — the sector and the box of the neighbour: "A·3" */}
      {(who.sector || who.box) && <span className="shrink-0 text-[11px] font-semibold px-1 rounded bg-slate-100 text-slate-600 dark:bg-accent dark:text-foreground" data-testid={`cmpl-standing-${arrow}-place`}>{[who.sector, who.box].filter(Boolean).join("·")}</span>}
      <span className="shrink-0 tabular-nums">· {kg(who.total)} {t("comp.kg")}</span>
      <span className={`shrink-0 tabular-nums font-semibold ${arrow === "prev" ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>({sign}{kg(who.diff)})</span>
    </p>
  );
  return (
    <div className="mt-1 pt-1 border-t border-slate-100 dark:border-border space-y-0.5" data-testid="cmpl-standing">
      <p className="flex items-center gap-1 text-[13px] text-slate-600 dark:text-foreground">
        <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        {t("st.rank")}: <span className="font-bold text-amber-700 dark:text-amber-400" data-testid="cmpl-standing-rank">#{st.rank}</span> {t("st.of")} {st.of}
        <span className="text-slate-400">({t("st.provisional")}{st.tied ? `, ${t("st.tied")}` : ""})</span>
      </p>
      {st.prev ? nb("prev", st.prev, "+") : st.of > 1 && <p className="text-[13px] font-semibold text-emerald-700 dark:text-emerald-400" data-testid="cmpl-standing-first">{t("st.first")}</p>}
      {st.next && nb("next", st.next, "−")}
    </div>
  );
}

// v6.023 — what the participant sent to the organizer (a message, a scale fish) and the answer: "sent" -> "the organizer
// received it HH:MM" -> "done". What is not written yet (no signal) waits in the device: "waiting for a signal".
const OUT_DONE_SHOW_MS = 20 * 60 * 1000;
const hmOf = (ts) => (ts ? new Date(ts).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" }) : "");
export function outLines(link, waiting, now = Date.now()) {
  const lines = [];
  const have = new Set();
  for (const it of (link && link.out) || []) {
    have.add(it.id);
    if (it.done && now - it.done > OUT_DONE_SHOW_MS) continue;
    lines.push({ ...it, state: it.done ? "done" : it.seen ? "seen" : "sent" });
  }
  for (const e of waiting || []) {
    if (!e || !e.item || e.regId !== (link && link.regId) || have.has(e.item.id)) continue;
    lines.push({ id: e.item.id, k: e.item.k, t: e.item.t || "", w: e.item.w || 0, at: e.item.at, state: "waiting" });
  }
  return lines.sort((a, b) => a.at - b.at).slice(-3);
}
const OUT_STYLE = {
  waiting: "text-amber-700 dark:text-amber-400",
  sent: "text-slate-500 dark:text-muted-foreground",
  seen: "text-cyan-700 dark:text-cyan-400",
  done: "text-emerald-700 dark:text-emerald-400",
};
export function OutStatus({ link }) {
  const { t } = useLanguage();
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    window.addEventListener("cc-out-changed", f);
    return () => window.removeEventListener("cc-out-changed", f);
  }, []);
  const lines = outLines(link, pendingOut(liveSyncDeps));
  if (lines.length === 0) return null;
  return (
    <div className="mt-1 pt-1 border-t border-slate-100 dark:border-border space-y-0.5" data-testid="cmpl-out">
      {lines.map((it) => {
        const label = it.k === "scale" ? `${t("ib.scale")}${it.w > 0 ? ` ${kg(it.w)} ${t("comp.kg")}` : ""}` : `${t("ib.st.msg")}${it.t ? `: ${it.t}` : ""}`;
        const status = it.state === "waiting" ? t("ib.st.waiting") : it.state === "done" ? `${t("ib.st.done")} ${hmOf(it.done)}` : it.state === "seen" ? `${t("ib.st.seen")} ${hmOf(it.seen)}` : t("ib.st.sent");
        const Icon = it.state === "waiting" ? Clock : it.state === "done" ? CheckCheck : it.state === "seen" ? CheckCheck : Check;
        return (
          <p key={it.id} className="flex items-center gap-1 text-[13px] min-w-0" data-testid={`cmpl-out-${it.state}`}>
            {it.k === "scale" ? <Scale className="w-3.5 h-3.5 shrink-0 text-red-500" /> : <MessageSquare className="w-3.5 h-3.5 shrink-0 text-cyan-600" />}
            <span className="truncate text-slate-600 dark:text-foreground">{label}</span>
            <span className={`ml-auto shrink-0 inline-flex items-center gap-0.5 font-semibold ${OUT_STYLE[it.state]}`}><Icon className="w-3.5 h-3.5" />{status}</span>
          </p>
        );
      })}
    </div>
  );
}

// the strip in the active session (Competition mode only)
export default function CompetitionLink({ competition }) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [msgOpen, setMsgOpen] = useState(false); // v6.020 - a message to the organizer
  const { user } = useAuth();
  const { toast } = useToast();
  const link = competition.link || null;
  const fipsOn = useFipsRestrictedLink(link); // v7.051 - the device by the rules of FIPS: no place, no neighbours during the race
  const live = computeLiveCatch(competition);

  // v6.007 — the session links itself to the competition of today the angler is registered in (when there is
  // exactly one): the sector, the box and the timers of the organizer come by themselves
  const tried = useRef(false);
  const off = !!competition.autoLinkOff;
  useEffect(() => {
    if (!competition.enabled || link || off || tried.current || !user) return;
    tried.current = true;
    (async () => {
      const data = await loadLinkData(user);
      if (!data) return;
      const found = autoCandidates(data.comps, data.regs, user);
      const cur = sessionStore.getCompetition();
      if (found.length !== 1 || !cur.enabled || cur.link || cur.autoLinkOff) return;
      const { comp, reg } = found[0];
      const latest = await freshReg(reg);
      if (sessionStore.getCompetition().link) return;
      sessionStore.setCompetitionLink(makeLink(comp, latest, sessionStore.getCompetition().sid));
      sessionStore.applyLinkTimers(parseRaceTimes(comp.race_times), comp.date);
      toast({ title: t("cmpl.autoLinked") });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [competition.enabled, !!link, off, user && user.id]);
  const waiting = !!link && !link.invalid && link.syncedSig !== liveSig(live);

  const unlink = () => {
    if (!window.confirm(t("cmpl.unlinkConfirm"))) return;
    sessionStore.setCompetitionLink(null);
    sessionStore.setCompetitionAutoLinkOff(true);
  };

  return (
    <div className="rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm px-2.5 py-1.5" data-testid="comp-link">
      {!link ? (
        <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-2 text-left" data-testid="cmpl-open">
          <Link2 className="w-4 h-4 text-cyan-600 flex-shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium text-slate-700 dark:text-foreground">{t("cmpl.btn")}</span>
            <span className="block text-[10px] leading-tight text-slate-500 dark:text-muted-foreground">{t("cmpl.hint")}</span>
          </span>
        </button>
      ) : (
        <div className="flex items-start gap-2">
          <Link2 className={`w-4 h-4 flex-shrink-0 mt-0.5 ${link.invalid ? "text-red-500" : "text-cyan-600"}`} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold text-slate-800 dark:text-foreground">
              {link.title}{link.date ? ` · ${fmtDate(link.date, lang)}` : ""}
            </p>
            <p className="truncate text-[13px] text-slate-600 dark:text-muted-foreground">
              {link.name} · {placeText(t, link.sector, link.box)}
            </p>
            {link.invalid ? (
              <p className="text-[13px] text-red-600 dark:text-red-400 mt-0.5">{t("cmpl.invalid")}</p>
            ) : (
              <p className="text-[13px] text-slate-500 dark:text-muted-foreground mt-0.5" data-testid="cmpl-live">
                {t("cmpl.live")}: <span className="font-semibold text-amber-700 dark:text-amber-400">{kg(live.total)} {t("comp.kg")}</span> · {live.fish} {t("cmpl.fish")}
                {" · "}
                <span className={waiting ? "text-amber-600" : "text-emerald-600"}>{waiting ? t("cmpl.waiting") : t("cmpl.synced")}</span>
              </p>
            )}
            {/* v6.013 — the provisional place in the overall ranking, with the participant before and after */}
            {!link.invalid && link.standing && !fipsOn && <StandingLines standing={link.standing} />}
            {!link.invalid && fipsOn && (
              <p className="text-[13px] text-slate-500 dark:text-muted-foreground mt-0.5" data-testid="cmpl-fips-note">{t("fips.noStanding")}</p>
            )}
            {/* v6.023 — what was sent to the organizer and whether he has received it */}
            {!link.invalid && <OutStatus link={link} />}
            {/* v6.009 — a refused / failed write is shown, not hidden behind "waiting" */}
            {!link.invalid && waiting && link.error && (
              <p className="text-[13px] text-red-600 dark:text-red-400 mt-0.5" data-testid="cmpl-error">{t("cmpl.syncError")}: {link.error}</p>
            )}
          </div>
          {!link.invalid && (
            <button type="button" onClick={() => setMsgOpen(true)} aria-label={t("mo.btn")} title={t("mo.btn")} className="p-1.5 rounded-lg text-cyan-700 hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-accent" data-testid="mo-open">
              <MessageSquare className="w-4 h-4" />
            </button>
          )}
          <button type="button" onClick={() => setOpen(true)} aria-label={t("cmpl.change")} title={t("cmpl.change")} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-accent">
            <Pencil className="w-4 h-4" />
          </button>
          <button type="button" onClick={unlink} aria-label={t("cmpl.unlink")} title={t("cmpl.unlink")} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-accent">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <LinkDialog open={open} onOpenChange={setOpen} link={link} />
      {link && !link.invalid && <OrganizerMessageDialog open={msgOpen} onOpenChange={setMsgOpen} />}
    </div>
  );
}
