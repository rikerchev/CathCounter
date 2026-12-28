import React, { useState, useEffect, useCallback, useMemo, useRef, createContext, useContext } from "react";
import { useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { Radio, RefreshCw, Calendar, Users, Map as MapIcon, LayoutGrid, Scale, CheckCheck, Clock, Check, ArrowLeft, Trash2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import BoxMapView from "@/components/BoxMapView";
import CompetitionTimerCard from "@/components/CompetitionTimerCard";
import CompetitionInboxCard, { pendingInbox } from "@/components/CompetitionInboxCard";
import CompetitionFinalCard from "@/components/CompetitionFinalCard";
import CompetitionFinder from "@/components/CompetitionFinder";
import FrenchSectorWarning from "@/components/FrenchSectorWarning";
import LeagueDrawCard from "@/components/LeagueDrawCard";
import LeagueApprovalCard from "@/components/ApprovalSettings";
import { isLeagueOrganizer, canDrawLots } from "@/lib/leagueOrganizer";
import { parseSectorsConfig } from "@/lib/competitionSectors";
import { competitionEnded } from "@/lib/competitionFinal";
import { markOutDone, markOutSeen } from "@/lib/compInbox";
import { scheduleBeeps, unlockAudioOnFirstTouch } from "@/lib/beep";
import { hasAnyResult, combinedResults } from "@/lib/competitionResults";
import { parseBoxMap, normLabel } from "@/lib/boxMap";
import { hasRole } from "@/lib/roles";
import { latestEvent, competitionEvents, clearedLiveJson } from "@/lib/competitionLink";
import { markAckManual } from "@/lib/eventAck";
import { markActivity } from "@/lib/authSession";
import SponsorBanners from "@/components/SponsorBanners";
import { useFipsRestricted } from "@/hooks/useFipsRestricted"; // v7.051
import { canFollow, buildRows, isDrawn, isAssigned, groupBySector, byCatch, rowsByPin, fmtKg } from "@/lib/competitionLive";

// v6.001 — "Състезание в реално време": the results of the participants of an announced competition, live
// (the page asks the server again every few seconds), in three views:
//  - sectors and boxes (who sits in which box, what he has caught);
//  - by catch (the heaviest first);
//  - the map of the boxes: after the draw (жребий) every participant is on his box; a tap on a box shows the
//    name of the participant and the kilograms of his catch.
const REFRESH_MS = 12000;

function formatDate(d, lang) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString(lang === "bg" ? "bg-BG" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatTime(d, lang) {
  return d.toLocaleTimeString(lang === "bg" ? "bg-BG" : "en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function RoundChips({ row, t }) {
  if (!row.results || row.results.length <= 1) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-0.5">
      {row.results.map((w, i) => (
        <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground">
          {t("comp.round")} {i + 1}: {typeof w === "number" ? fmtKg(w) : "—"}
        </span>
      ))}
    </div>
  );
}

// v6.011 — fish landed while the organizer had paused the race: counted, marked
// v6.025 — the same for fish landed before the start / after the end of the race
// v6.118 - for the organizer / the administrator: delete the catch the participant reported from his device (the official results are not touched)
function ClearLive({ row, t }) {
  const ctx = useContext(AckCtx);
  if (!ctx || !ctx.clearLive || !row || !row.live || !(row.live.fish > 0)) return null;
  const go = () => { if (window.confirm(`${row.name}: ${t("cl.clearLiveConfirm")}`)) ctx.clearLive(row); };
  return (
    <button type="button" onClick={go} disabled={ctx.clearBusy === row.id} className="mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] leading-none font-medium text-red-700 bg-red-50 hover:bg-red-100 dark:text-red-300 dark:bg-red-900/20 disabled:opacity-60" data-testid="clear-live">
      <Trash2 className="w-3 h-3" />{t("cl.clearLive")}
    </button>
  );
}

function PauseNote({ row, t }) {
  if (!row || !(row.pauseFish || row.beforeFish || row.afterFish || (row.live && row.live.fish > 0))) return null;
  const line = (n, kg, key, id, cls) => (n ? (
    <p className={`text-[10px] leading-tight ${cls}`} data-testid={id}>
      {t(key)}: {n} {t("cmpl.fish")} · {fmtKg(kg)} {t("comp.kg")}
    </p>
  ) : null);
  return (
    <>
      {line(row.pauseFish, row.pauseKg, "tm.fishInPause", "pause-note", "text-red-600 dark:text-red-400")}
      {line(row.beforeFish, row.beforeKg, "tm.fishBefore", "before-note", "text-amber-700 dark:text-amber-400")}
      {line(row.afterFish, row.afterKg, "tm.fishAfter", "after-note", "text-amber-700 dark:text-amber-400")}
      <ClearLive row={row} t={t} />
    </>
  );
}

// v6.018 — for the organizer / the administrator: did the participant confirm the last message (a pause, its end, a
// message, new times) with "Разбрах"? A green double tick with the time, or an amber clock.
// v6.027 — the amber clock tells WHICH messages are not confirmed (all of them, however many): a chip for each, with the
// kind of the message and the time ("Пауза 10:12", "Съобщение „Дъжд…“ 10:30"). The organizer / the administrator taps a
// chip to mark that message as read when he passed it to the participant in person ("Всички" marks every one).
const AckCtx = createContext(null);
const evHm = (ts) => new Date(ts).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" });
export function eventLabel(e, t) {
  const text = (e.kind === "notice" || e.kind === "private") && e.text ? String(e.text).replace(/\s+/g, " ") : "";
  const snippet = text ? ` „${text.slice(0, 22)}${text.length > 22 ? "…" : ""}“` : "";
  return `${t(`ack.k.${e.kind}`)}${snippet} ${evHm(e.at)}`;
}
function AckMark({ row, t }) {
  const ctx = useContext(AckCtx);
  if (!row.ackOn) return null;
  const pending = row.ackPending || [];
  if (pending.length > 0) {
    const mark = (ids) => { if (ctx && ctx.markRead && window.confirm(`${row.name}: ${t("ack.markHint")}`)) ctx.markRead(row, ids); };
    return (
      <span className="ml-1 inline-flex flex-wrap items-center gap-0.5 align-middle" data-testid="ack-unread" title={t("nt.ack.unread")}>
        <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
        {pending.map((e) => (
          <button key={e.id} type="button" onClick={() => mark([e.id])} disabled={!!ctx && ctx.busy === row.id} title={t("ack.markHint")} className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] leading-none font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 disabled:opacity-60" data-testid="ack-pending">
            {eventLabel(e, t)}<Check className="w-2.5 h-2.5" />
          </button>
        ))}
        {pending.length > 1 && (
          <button type="button" onClick={() => mark(pending.map((e) => e.id))} disabled={!!ctx && ctx.busy === row.id} className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] leading-none font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 disabled:opacity-60" data-testid="ack-mark-all">
            {t("ack.markAll")}<CheckCheck className="w-2.5 h-2.5" />
          </button>
        )}
      </span>
    );
  }
  const at = row.ackAt || 0;
  const time = at ? new Date(at).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" }) : "";
  return at ? (
    <span className="ml-1 inline-flex items-center gap-0.5 text-[9px] leading-none text-emerald-700 dark:text-emerald-400 align-middle" title={`${row.ackManual ? t("ack.manual") : t("nt.ack.read")} ${time}`} data-testid="ack-read">
      <CheckCheck className="w-3 h-3" />{time}{row.ackManual && <span data-testid="ack-manual">*</span>}
    </span>
  ) : null;
}

function RowName({ row, t }) {
  return (
    <span className="text-[13px] leading-tight font-medium text-slate-800 dark:text-foreground break-words">
      {row.name}
      <AckMark row={row} t={t} />
      {row.mine && <span className="ml-1 text-[9px] px-1 py-px rounded bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400 align-middle">{t("cl.you")}</span>}
      {row.reserve && <span className="ml-1 text-[9px] px-1 py-px rounded bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground align-middle">{t("cl.reserve")}</span>}
    </span>
  );
}

function TotalCell({ row, t }) {
  return row.hasCatch ? (
    <span className="text-right whitespace-nowrap">
      {row.liveOnly && <span className="mr-1 text-[8px] leading-none font-medium uppercase tracking-wide text-rose-600 dark:text-rose-400 align-middle" data-testid="live-badge">{t("cl.liveBadge")}</span>}
      <span className="text-[13px] font-bold tabular-nums text-amber-700 dark:text-amber-400">{fmtKg(row.total)} {t("comp.kg")}</span>
    </span>
  ) : (
    <span className="text-xs text-slate-300 dark:text-muted-foreground whitespace-nowrap">—</span>
  );
}

function DetailCard({ row, boxLabel, t }) {
  if (!row) {
    return (
      <div className="rounded-xl bg-slate-50 dark:bg-accent p-3 text-sm text-slate-500 dark:text-muted-foreground">
        {t("cl.freeBox")}{boxLabel ? ` ${boxLabel}` : ""}
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-cyan-200 bg-cyan-50/60 dark:bg-cyan-900/10 dark:border-cyan-900/40 p-3 space-y-1">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <RowName row={row} t={t} />
          <p className="text-xs text-slate-500 dark:text-muted-foreground">
            {row.sector ? `${t("cl.sector")} ${row.sector} · ` : ""}{t("cl.box")} {row.box}
          </p>
        </div>
        <TotalCell row={row} t={t} />
      </div>
      <RoundChips row={row} t={t} />
      <PauseNote row={row} t={t} />
      {(row.place || row.penalty != null) && (
        <p className="text-[11px] text-indigo-700 dark:text-indigo-400">
          {t("comp.standings")}{row.place ? ` #${row.place}` : ""}{row.penalty != null ? ` · ${row.penalty} ${t("comp.pointsUnit")}` : ""}
        </p>
      )}
      {row.liveOnly && (
        <p className="text-[11px] text-rose-700 dark:text-rose-400" data-testid="live-note">
          {t("cl.liveNote")} · {row.live.fish} {t("cmpl.fish")}
          {row.live.big > 0 ? ` · ${t("cl.liveBig")} ${fmtKg(row.live.big)} ${t("comp.kg")}` : ""}
          {row.live.upd ? ` · ${new Date(row.live.upd).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" })}` : ""}
        </p>
      )}
      {!row.hasCatch && <p className="text-xs text-slate-400">{t("cl.noCatch")}</p>}
    </div>
  );
}

export default function CompetitionLive() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [allComps, setAllComps] = useState([]);
  // v6.038 — every announced / closed competition: the search by date and country / region shows them (the live view
  // only the ones that have something to follow)
  const [finderComps, setFinderComps] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [waterBodies, setWaterBodies] = useState([]);
  // v6.092 - the leagues (read once): the organizer of a league draws the lots of its rounds here
  const [leagues, setLeagues] = useState([]);
  useEffect(() => {
    let alive = true;
    base44.entities.League.list("-created_date", 200).then((l) => { if (alive) setLeagues(l || []); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [mode, setMode] = useState(null); // null = the default view: sectors and boxes
  const [selected, setSelected] = useState("");
  const failedRef = useRef(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    try {
      const [all, regs, wbs] = await Promise.all([
        base44.entities.Competition.list("-date", 100),
        base44.entities.CompetitionRegistration.list("-created_at", 1000),
        base44.entities.WaterBody.list(),
      ]);
      setRegistrations((regs || []).filter((r) => r.approval !== "pending"));
      setWaterBodies(wbs || []);
      // an announced (open) competition, or a closed one that already has results — the same rule as the list of
      // the competitions
      const list = (all || []).filter((c) => {
        if (c.status === "open") return true;
        if (c.status !== "closed") return false;
        return (regs || []).some((r) => r.competition_id === c.id && r.status === "active" && hasAnyResult(combinedResults(r)));
      });
      setAllComps(list);
      setFinderComps((all || []).filter((c) => c.status === "open" || c.status === "closed"));
      setUpdatedAt(new Date());
      failedRef.current = false;
    } catch (e) {
      // a failing refresh in the background is silent (it tries again); only the first one tells
      if (!failedRef.current) toast({ title: t("wb.errorLoading"), description: e.message, variant: "destructive" });
      failedRef.current = true;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast, t]);

  useEffect(() => { load(true); }, [load]);

  // live: ask again every few seconds while the page is in front, and at once when it comes back
  useEffect(() => {
    // v6.130 - an organizer who watches the live race without touching the screen is not signed out (see lib/authSession.js)
    const tick = () => { if (!document.hidden) { markActivity(); load(true); } };
    const id = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [load]);

  // v6.006 — only the administrator, the organizer (owner of the water body) and the registered participants follow it
  const isAdmin = hasRole(user, "admin");
  const competitions = useMemo(
    () => allComps.filter((c) => !(c.league_id && leagues.length > 0 && !leagues.some((l) => l.id === c.league_id)) && canFollow(c, waterBodies.find((w) => w.id === c.water_body_id), registrations, user, isAdmin) || isLeagueOrganizer(c, leagues, user)),
    [allComps, waterBodies, registrations, user, isAdmin, leagues],
  );
  const compId = searchParams.get("comp") || "";
  // v6.038 — the live view opens only for a chosen competition; without one the search by date / country / region shows
  const comp = useMemo(
    () => competitions.find((c) => c.id === compId) || null,
    [competitions, compId],
  );
  const wb = comp ? waterBodies.find((w) => w.id === comp.water_body_id) : null;
  const compRegs = useMemo(() => (comp ? registrations.filter((r) => r.competition_id === comp.id) : []), [comp, registrations]);
  const boxMap = useMemo(() => parseBoxMap(wb?.box_map), [wb?.box_map]);
  // v6.108/6.109 - the organizer is the one who ORGANIZES it: a round of a league - the organizer of the league; any other competition - the one who created it (only an
  // old competition without a creator falls back to the owner of the water body). The owner of the water body who is not the organizer is a participant like the others:
  // the standings, the boxes, the list of the participants - without the pause, the draw, the times, the inbox and the other panels of the organizer.
  const leagueOfComp = comp && comp.league_id ? leagues.find((l) => l.id === comp.league_id) : null;
  const canManage = !!comp && (isAdmin || (!!user?.id && (leagueOfComp ? leagueOfComp.created_by_id === user.id : (comp.created_by_id ? comp.created_by_id === user.id : wb?.created_by_id === user.id))));
  // v7.051 - "the device by the rules of FIPS": during the race a participant sees nothing about the others here (the organizer and the administrator see everything)
  const fipsOn = useFipsRestricted(comp, canManage);
  // v6.092 - the draw of a round of a league: the organizer of the league (and the administrator)
  const canDraw = !!comp && !!comp.league_id && canDrawLots(comp, leagues, user, isAdmin);
  // v6.107 - the same card with the button "Тегли жребий" in EVERY competition: a round of a league - its organizer; any other - its organizer / the owner of the water body
  const showDrawCard = !!comp && (comp.league_id ? canDraw : canManage);
  // v6.018 — the last message of the organizer (pause / resume / message / new times) and who has confirmed it
  const ackEvent = useMemo(() => (canManage ? latestEvent(comp) : null), [canManage, comp]);
  const rows = useMemo(() => {
    const list = buildRows(comp, registrations, user?.id);
    // a private message has to be confirmed only by the ones it was sent to
    if (!canManage) return list;
    // v6.027 — every recent message the participant has not confirmed (not only the last one)
    const recent = competitionEvents(comp).filter((e) => Date.now() - e.at <= 6 * 3600 * 1000);
    return list.map((r) => {
      if (r.reserve) return r;
      const mine = recent.filter((e) => !e.to || e.to.includes(r.id));
      const pending = mine.filter((e) => !r.ack[e.id]);
      const last = mine.length > 0 ? mine[mine.length - 1] : null; // the last message that was meant for him
      return { ...r, ackOn: mine.length > 0, ackPending: pending, ackAt: last ? r.ack[last.id] || 0 : 0, ackManual: !!(last && r.ackMan && r.ackMan[last.id]) };
    });
  }, [comp, registrations, user?.id, ackEvent, canManage]);
  // v6.020 - the participants the organizer can choose as recipients of a private message
  const participants = useMemo(
    () => rows.map((r) => ({ id: r.id, name: r.name, place: [r.sector, r.box].filter(Boolean).join("·") })).sort((a, b) => a.name.localeCompare(b.name)),
    [rows],
  );
  const [replyTo, setReplyTo] = useState(null);
  const [doneBusy, setDoneBusy] = useState("");
  const inboxApi = useMemo(() => ({ get: (id) => base44.entities.CompetitionRegistration.get(id), update: (id, d) => base44.entities.CompetitionRegistration.update(id, d) }), []);
  const markDone = async (it) => {
    setDoneBusy(it.id);
    try {
      await markOutDone(inboxApi, it.regId, [it.id]);
      await load(true);
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setDoneBusy("");
    }
  };
  // v6.027 - the organizer marks messages as read for a participant (passed in person)
  const [ackBusy, setAckBusy] = useState("");
  const markRead = useCallback(async (row, ids) => {
    setAckBusy(row.id);
    try {
      await markAckManual(inboxApi, row.id, ids);
      await load(true);
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setAckBusy("");
    }
  }, [inboxApi, load, toast, t]);
  // v6.118 - the organizer / the administrator deletes the catch a participant reported from his device
  const [clearBusy, setClearBusy] = useState("");
  const clearLive = useCallback(async (row) => {
    setClearBusy(row.id);
    try {
      await base44.entities.CompetitionRegistration.update(row.id, { live_catch: clearedLiveJson(Date.now()) });
      toast({ title: t("cl.clearLiveDone") });
      await load(true);
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setClearBusy("");
    }
  }, [load, toast, t]);
  const ackCtx = useMemo(() => ({ markRead, busy: ackBusy, clearLive: canManage ? clearLive : null, clearBusy }), [markRead, ackBusy, canManage, clearLive, clearBusy]);
  // v6.023 - "Получих": the participant sees that the organizer has the message / the alert (also when he answers)
  const markSeen = async (it) => {
    setDoneBusy(it.id);
    try {
      await markOutSeen(inboxApi, it.regId, [it.id]);
      await load(true);
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: (e && e.message) || "", variant: "destructive" });
    } finally {
      setDoneBusy("");
    }
  };
  // a new message / a "scale fish" alert while the page is open: a toast and a short sound (the first load only
  // remembers what is already there)
  const seenInbox = useRef(null);
  useEffect(() => { unlockAudioOnFirstTouch(); }, []);
  useEffect(() => {
    if (!canManage) return;
    const items = pendingInbox(rows);
    if (seenInbox.current === null) {
      seenInbox.current = new Set(items.map((i) => i.id));
      return;
    }
    const fresh = items.filter((i) => !seenInbox.current.has(i.id));
    fresh.forEach((i) => seenInbox.current.add(i.id));
    // v6.022 - a scale fish alert pops up on every page by itself (components/ScaleFishAlert.jsx), with its own sound
    const msgs = fresh.filter((i) => i.k !== "scale");
    if (msgs.length === 0) return;
    toast({ title: t("ib.newMsg"), description: msgs.map((i) => i.name).join(", ") });
    try { scheduleBeeps(Date.now(), 2, 0.5); } catch { /* no audio */ }
  }, [rows, canManage]); // eslint-disable-line react-hooks/exhaustive-deps
  // the push notification of a participant's message wakes the page: read the registrations at once
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return undefined;
    const onMsg = (e) => { if (e.data && e.data.type === "cc-comp-push" && e.data.kind === "inbox") load(true); };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, [load]);

  const ackSummary = useMemo(() => {
    if (!ackEvent) return null;
    // (the last message only; the unconfirmed older ones are shown on the participants themselves)
    const list = rows.filter((r) => !r.reserve && (!ackEvent.to || ackEvent.to.includes(r.id)));
    if (list.length === 0) return null;
    return {
      kind: ackEvent.kind,
      at: ackEvent.at,
      total: list.length,
      acked: list.filter((r) => r.ackAt).length,
      missing: list.filter((r) => !r.ackAt).map((r) => r.name),
    };
  }, [ackEvent, rows]);
  const drawn = isDrawn(rows);
  const groups = useMemo(() => groupBySector(comp, rows), [comp, rows]);
  const catchView = useMemo(() => byCatch(rows), [rows]);
  const pinRows = useMemo(() => rowsByPin(boxMap, rows), [boxMap, rows]);

  // v6.007 — the list of the participants in sectors and boxes opens first (also after the draw)
  const view = mode || "sectors";

  // v6.016 — "По улов": the places go DOWN the columns in the order of the catch (1, 2, 3 ... in the first column,
  // then the next column) and as many rows are put in a column as fit in the height of the screen, so that all the
  // participants are seen at once without scrolling (as many columns as the width allows; more rows only when the
  // width does not allow more columns).
  const catchRef = useRef(null);
  const [catchGrid, setCatchGrid] = useState({ rowsPerCol: 0, cols: 1 });
  useEffect(() => {
    if (view !== "catch") return undefined;
    const n = catchView.ranked.length;
    const fit = () => {
      const el = catchRef.current;
      if (!el || n === 0) return;
      const rect = el.getBoundingClientRect();
      const first = el.firstElementChild;
      const rowH = first ? Math.max(24, first.getBoundingClientRect().height) : 32;
      const maxCols = Math.max(1, Math.min(4, Math.floor(rect.width / 270)));
      const reserve = catchView.without.length > 0 ? 90 : 24;
      const avail = Math.max(0, window.innerHeight - Math.max(0, rect.top) - reserve);
      const byHeight = Math.max(5, Math.floor(avail / rowH));
      const rowsPerCol = Math.min(n, Math.max(byHeight, Math.ceil(n / maxCols)));
      const cols = Math.max(1, Math.ceil(n / rowsPerCol));
      setCatchGrid((g) => (g.rowsPerCol === rowsPerCol && g.cols === cols ? g : { rowsPerCol, cols }));
    };
    fit();
    const id = setTimeout(fit, 150); // after the first layout
    window.addEventListener("resize", fit);
    return () => { clearTimeout(id); window.removeEventListener("resize", fit); };
  }, [view, catchView.ranked.length, catchView.without.length, loading, comp && comp.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const weighed = rows.filter((r) => r.hasCatch).length;
  const totalKg = rows.reduce((s, r) => s + (r.hasCatch ? r.total : 0), 0);
  const unassigned = rows.filter((r) => !isAssigned(r));

  const chooseComp = (id) => {
    setSelected("");
    setSearchParams({ comp: id }, { replace: true });
  };

  // ---- the map
  const marks = {};
  if (boxMap) {
    for (const p of boxMap.pins) {
      const key = normLabel(p.label);
      const row = pinRows.get(key);
      marks[key] = row
        ? {
            tone: row.mine ? "mine" : row.hasCatch ? "caught" : "assigned",
            bubble: `${row.name} · ${row.hasCatch ? `${fmtKg(row.total)} ${t("comp.kg")}${row.liveOnly ? ` (${t("cl.liveBadge")})` : ""}` : t("cl.noCatch")}`,
          }
        : { tone: "empty", bubble: `${t("cl.freeBox")} ${p.label}` };
    }
  }
  const selectedRow = selected ? (boxMap ? pinRows.get(normLabel(selected)) : null) : null;

  // boxes of the sectors that have no place on the map (or no map at all): plain tiles
  const tileTone = (row) => (row ? (row.mine ? "bg-cyan-600 text-white ring-2 ring-cyan-300" : row.hasCatch ? "bg-amber-500 text-white" : "bg-cyan-600 text-white") : "bg-slate-200 text-slate-600 dark:bg-accent dark:text-muted-foreground");
  const tileSelectedRow = selected.startsWith("tile:")
    ? groups.flatMap((g) => g.boxes.map((b) => ({ key: `tile:${normLabel(g.name)}|${normLabel(b.box)}`, row: b.row, box: b.box }))).find((x) => x.key === selected)
    : null;

  if (loading) {
    return <p className="text-sm text-slate-400 py-10 text-center">{t("common.loading")}</p>;
  }

  const modeBtn = (id, Icon, label) => (
    <button
      key={id}
      type="button"
      onClick={() => { setMode(id); setSelected(""); }}
      className={`flex-1 min-h-[36px] px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border transition-colors ${
        view === id
          ? "bg-cyan-600 text-white border-cyan-600"
          : "bg-white text-slate-600 border-slate-200 hover:border-cyan-300 dark:bg-card dark:text-foreground dark:border-border"
      }`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{label}</span>
    </button>
  );

  return (
    <AckCtx.Provider value={ackCtx}>
    <div className="space-y-2.5 p-3 sm:p-4 pb-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-slate-800 dark:text-foreground flex items-center gap-2">
          <Radio className="w-4 h-4 text-red-500" /> {t("cl.title")}
        </h1>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
          </span>
          {t("cl.live")}
        </span>
      </div>

      {!comp ? (
        <CompetitionFinder
          competitions={finderComps}
          registrations={registrations}
          waterBodies={waterBodies}
          user={user}
          isAdmin={isAdmin}
          onOpen={chooseComp}
          onReload={() => load(true)}
        />
      ) : (
        <>
          <button type="button" onClick={() => { setSelected(""); setSearchParams({}, { replace: true }); }} className="inline-flex items-center gap-1 text-xs text-cyan-700 hover:underline dark:text-cyan-400" data-testid="cl-back">
            <ArrowLeft className="w-3.5 h-3.5" /> {t("cf.back")}
          </button>
          {competitions.length > 1 && (
            <Select value={comp.id} onValueChange={chooseComp}>
              <SelectTrigger className="min-h-[38px] h-9 text-sm" aria-label={t("cl.pick")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {competitions.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.title}{c.date ? ` · ${formatDate(c.date, lang).slice(0, 10)}` : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* v6.020 — what the participants wrote to the organizer and the "scale fish" alerts */}
          {canManage && <CompetitionInboxCard rows={rows} t={t} busyId={doneBusy} onDone={markDone} onSeen={markSeen} onReply={(it) => { if (!it.seen) markOutSeen(inboxApi, it.regId, [it.id]).then(() => load(true)).catch(() => {}); setReplyTo({ regId: it.regId, n: Date.now() }); }} />}

          <div className="grid gap-2.5 lg:grid-cols-2 items-start">
          <div className="rounded-xl bg-white border border-slate-100 dark:bg-card dark:border-border p-3 shadow-sm space-y-1">
            <h2 className="font-bold text-sm text-slate-800 dark:text-foreground">{comp.title}</h2>
            <p className="text-[11px] text-slate-400">{comp.water_body_name || wb?.name || ""}{comp.scoring_system === "french" ? ` · ${t("sc.badge")}` : ""}</p>
            <SponsorBanners value={comp.sponsor_banners} className="py-1" />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-muted-foreground">
              <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {formatDate(comp.date, lang)}</span>
              <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" /> {t("cl.participants")}: {rows.length}</span>
              {!fipsOn && <span className="inline-flex items-center gap-1"><Scale className="w-3.5 h-3.5" /> {weighed} · {fmtKg(totalKg)} {t("comp.kg")}</span>}
            </div>
            {rows.some((r) => r.liveOnly) && <p className="text-[10px] leading-snug text-rose-600 dark:text-rose-400" data-testid="live-legend">{t("cl.liveLegend")}</p>}
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] px-2 py-0.5 rounded-full ${drawn ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" : "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"}`}>
                {drawn ? t("cl.drawn") : t("cl.notDrawn")}
              </span>
              <button
                type="button"
                onClick={() => load(false)}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-600"
                aria-label={t("cl.refresh")}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                {updatedAt ? `${t("cl.updated")} ${formatTime(updatedAt, lang)}` : t("cl.refresh")}
              </button>
            </div>
          </div>

          {/* v6.011 — the timer of the race; the organizer / the administrator edit the times and pause it */}
          <CompetitionTimerCard
            comp={comp}
            canManage={canManage}
            canEditTimes={!comp.league_id || canDraw}
            ackSummary={ackSummary}
            participants={participants}
            replyTo={replyTo}
            onReplyHandled={() => setReplyTo(null)}
            onChanged={() => load(true)}
          />
          </div>

          {/* v6.039 — French system: the organizer / the administrator see when the sectors are unequal */}
          {canManage && <FrenchSectorWarning comp={comp} sectors={parseSectorsConfig(comp.sectors_config)} regs={compRegs} />}

          {/* v6.092 — the draw of the lots of a round of a league: only the organizer of the league (and the administrator) */}
          {showDrawCard && !competitionEnded(comp) && <LeagueDrawCard key={comp.id} comp={comp} regs={compRegs} onDone={() => load(true)} />}

          {/* v6.101 — the approval of the registrations for a round of a league: the organizer of the league (and the administrator) decide, not the owner of the water body */}
          {canDraw && !!comp.league_id && !competitionEnded(comp) && <LeagueApprovalCard key={`ap-${comp.id}`} comp={comp} regs={compRegs} onChanged={() => load(true)} />}

          {/* v6.028 — after the end of the race: the real weighing, the final ranking and its export */}
          {competitionEnded(comp) && (
            <CompetitionFinalCard key={comp.id} comp={comp} waterBody={wb} regs={compRegs} canManage={canManage} t={t} lang={lang} onSaved={() => load(true)} />
          )}

          {fipsOn && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-accent dark:border-border p-3 text-sm text-amber-800 dark:text-amber-300" data-testid="fips-hidden">
              {t("fips.liveHidden")}
            </div>
          )}
          {!fipsOn && (<>
          <div className="flex gap-2 max-w-xl">
            {modeBtn("sectors", LayoutGrid, t("cl.bySectors"))}
            {modeBtn("catch", Scale, t("cl.byCatch"))}
            {modeBtn("map", MapIcon, t("cl.map"))}
          </div>

          {rows.length === 0 && <p className="text-sm text-slate-400 text-center py-8">{t("cl.noParticipants")}</p>}

          {/* ---- sectors and boxes */}
          {rows.length > 0 && view === "sectors" && (
            <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3 items-start">
              {groups.map((g) => {
                const filled = g.boxes.filter((b) => b.row).length;
                return (
                  <div key={g.name} className="rounded-xl bg-white border border-slate-100 dark:bg-card dark:border-border shadow-sm overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-1 bg-slate-50 dark:bg-accent">
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-foreground">{t("cl.sector")} {g.name}</h3>
                      <span className="text-[11px] text-slate-400">{filled}/{g.boxes.length}</span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-border">
                      {g.boxes.map(({ box, row }) => (
                        <div key={box} className={`flex items-center gap-2 px-3 py-1 ${row?.mine ? "bg-cyan-50/70 dark:bg-cyan-900/10" : ""}`}>
                          <span className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-bold shrink-0 ${tileTone(row)}`}>{box}</span>
                          <div className="min-w-0 flex-1">
                            {row ? (
                              <>
                                <RowName row={row} t={t} />
                                <RoundChips row={row} t={t} />
                                <PauseNote row={row} t={t} />
                              </>
                            ) : (
                              <span className="text-xs text-slate-300 dark:text-muted-foreground">{t("cl.freeBox")}</span>
                            )}
                          </div>
                          {row && <TotalCell row={row} t={t} />}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              {unassigned.length > 0 && (
                <div className="rounded-xl bg-white border border-slate-100 dark:bg-card dark:border-border shadow-sm overflow-hidden">
                  <div className="px-3 py-1 bg-slate-50 dark:bg-accent">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-foreground">{drawn ? t("cl.unassigned") : t("cl.participants")}</h3>
                    {!drawn && <p className="text-[11px] text-slate-400">{t("cl.notDrawnHint")}</p>}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-border">
                    {unassigned.map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-2 px-3 py-1">
                        <div className="min-w-0">
                          <RowName row={r} t={t} />
                          <PauseNote row={r} t={t} />
                        </div>
                        <TotalCell row={r} t={t} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---- by catch */}
          {rows.length > 0 && view === "catch" && (
            <div className="rounded-xl bg-white border border-slate-100 dark:bg-card dark:border-border shadow-sm overflow-hidden">
              {catchView.ranked.length === 0 && <p className="text-sm text-slate-400 text-center py-6">{t("cl.noCatchYet")}</p>}
              <div
                ref={catchRef}
                data-testid="catch-grid"
                data-cols={catchGrid.cols}
                data-rows={catchGrid.rowsPerCol}
                style={catchGrid.rowsPerCol ? { display: "grid", gridAutoFlow: "column", gridTemplateRows: `repeat(${catchGrid.rowsPerCol}, auto)`, gridTemplateColumns: `repeat(${catchGrid.cols}, minmax(0, 1fr))` } : undefined}
              >
                {catchView.ranked.map((r) => (
                  <div key={r.id} className={`flex items-center gap-2 px-3 py-1 border-b border-slate-100 dark:border-border ${r.mine ? "bg-cyan-50/70 dark:bg-cyan-900/10" : ""}`}>
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${r.rank === 1 ? "bg-amber-400 text-white" : r.rank === 2 ? "bg-slate-300 text-slate-700" : r.rank === 3 ? "bg-orange-300 text-orange-900" : "bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground"}`}>
                      {r.rank}
                    </span>
                    <div className="min-w-0 flex-1">
                      <RowName row={r} t={t} />
                      <span className="ml-1.5 text-[10px] text-slate-400 whitespace-nowrap">
                        {isAssigned(r) ? `${r.sector ? `${r.sector}·` : ""}${r.box}` : ""}
                        {r.penalty != null ? `${isAssigned(r) ? " · " : ""}${r.penalty} ${t("comp.pointsUnit")}` : ""}
                      </span>
                      <RoundChips row={r} t={t} />
                      <PauseNote row={r} t={t} />
                    </div>
                    <TotalCell row={r} t={t} />
                  </div>
                ))}
              </div>
              {catchView.without.length > 0 && (
                <div className="px-3 py-1.5 bg-slate-50 dark:bg-accent">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-muted-foreground mb-1">{t("cl.noCatchYet")} ({catchView.without.length})</p>
                  <p className="text-xs text-slate-500 dark:text-muted-foreground break-words">
                    {catchView.without.map((r) => `${r.name}${isAssigned(r) ? ` (${r.box})` : ""}`).join(", ")}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* ---- the map of the boxes */}
          {rows.length > 0 && view === "map" && (
            <div className="space-y-3">
              {!drawn ? (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/40 p-3 text-sm text-amber-800 dark:text-amber-300">
                  {t("cl.mapNeedsDraw")}
                </div>
              ) : boxMap ? (
                <>
                  <BoxMapView
                    map={boxMap}
                    imageUrl={wb?.scheme_image_url}
                    marks={marks}
                    selected={selected}
                    onPinClick={(p) => setSelected((prev) => (normLabel(prev) === normLabel(p.label) ? "" : p.label))}
                  />
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-cyan-600" />{t("cl.legendDrawn")}</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" />{t("cl.legendCatch")}</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-slate-300" />{t("cl.freeBox")}</span>
                  </div>
                  {selected ? <DetailCard row={selectedRow} boxLabel={selected} t={t} /> : <p className="text-xs text-slate-400">{t("cl.tapBox")}</p>}
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("cl.noMap")}</p>
                  {groups.map((g) => (
                    <div key={g.name} className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-600 dark:text-muted-foreground">{t("cl.sector")} {g.name}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {g.boxes.map(({ box, row }) => {
                          const key = `tile:${normLabel(g.name)}|${normLabel(box)}`;
                          return (
                            <button
                              key={box}
                              type="button"
                              onClick={() => setSelected((prev) => (prev === key ? "" : key))}
                              className={`min-w-[2.5rem] h-10 px-2 rounded-full text-xs font-bold ${tileTone(row)} ${selected === key ? "ring-4 ring-amber-300" : ""}`}
                            >
                              {box}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {tileSelectedRow ? <DetailCard row={tileSelectedRow.row} boxLabel={tileSelectedRow.box} t={t} /> : <p className="text-xs text-slate-400">{t("cl.tapBox")}</p>}
                </>
              )}
              {drawn && unassigned.length > 0 && (
                <p className="text-[11px] text-slate-400">{t("cl.unassigned")}: {unassigned.map((r) => r.name).join(", ")}</p>
              )}
            </div>
          )}
          </>)}
        </>
      )}
    </div>
    </AckCtx.Provider>
  );
}
