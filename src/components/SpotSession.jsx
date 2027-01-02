import React, { useState, useEffect, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Square, Ban, RotateCcw, Lightbulb, X, Check, Pencil, Play, ChevronDown, ChevronUp } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import * as sessionStore from "@/lib/sessionStore";
import { logRodCast } from "@/lib/rodCastRepository";
import { ensureNotificationPermission } from "@/lib/compAlert";
import { ROD_COLORS, spotColorIndex, spotShape } from "@/lib/rodColors";
import SpotShape from "@/components/SpotShape";
import { avgOfLiveCasts, formatCastTime } from "@/lib/castAverage";
import {
  countdownRemainingMs,
  formatCd,
  formatPreset,
  parseMinutesInput,
  spotStats,
  spotAnalysis,
} from "@/lib/competition";

// v5.001 — the working screen of the NORMAL session: the same look, order and sizes as the
// competition screen (CompetitionSession), but with 1 to 5 spots that each have their OWN
// countdown (a card per spot) instead of one shared countdown. Below the cards: the strip
// of all casts and the table of the catch (folded: only the four totals; unfolded: the
// details per spot). The preparation of the spots (tackle, groundbait) is in SpotSetup.

const kg = (n) => (n > 0 ? String(Math.round(n * 100) / 100) : "—");

// The card of one spot: its countdown, "Хвърли" / "Извади" / "Празно" / undo, the two quick times.
function SpotCounter({ spot, label, timer, now, quick, stat, onCast, onLand, onEmpty, onUndo }) {
  const { t } = useLanguage();
  const running = !!timer.startTs;
  const landing = !!timer.landingAt;
  const remMs = countdownRemainingMs(timer, now);
  const over = running && !landing && remMs < 0;
  const warn = running && !landing && remMs >= 0 && remMs <= 10000;

  const [manualOpen, setManualOpen] = useState(false);
  const [manualVal, setManualVal] = useState("");
  const [editSlot, setEditSlot] = useState(0);
  const isPreset = quick.includes(timer.preset);
  // a time that is not one of the two quick ones (an old manual time, or a quick time that was
  // changed meanwhile) is replaced by the nearest quick one while this spot is idle
  useEffect(() => {
    if (running || isPreset) return;
    const nearest = quick.reduce((a, q) => (Math.abs(q - timer.preset) < Math.abs(a - timer.preset) ? q : a), quick[0]);
    sessionStore.setSpotPreset(spot.id, nearest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, isPreset, timer.preset, quick[0], quick[1]]);

  const openEdit = (slot) => {
    setManualVal(formatPreset(quick[slot]));
    setEditSlot(slot);
    setManualOpen(true);
  };
  const applyManual = () => {
    const sec = parseMinutesInput(manualVal);
    if (sec == null) return;
    sessionStore.setSpotQuickPreset(spot.id, editSlot, sec);
    setManualOpen(false);
  };

  return (
    <div className="space-y-1.5" data-spot-card={spot.id}>
      <div className="rounded-2xl bg-slate-900 overflow-hidden shadow-sm">
        <div className="px-3 py-1 flex items-center gap-1.5 text-xs font-semibold text-white" style={{ backgroundColor: spot.hex }}>
          <SpotShape shape={spot.shape} color="#fff" size={14} />
          <span className="truncate">{label}</span>
          <span className="ml-auto flex items-center gap-2 flex-shrink-0">
            {running && (
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> {landing ? t("spot.landing") : t("rod.timing")}
              </span>
            )}
            <span className="flex items-center gap-1 text-[11px] tabular-nums" title={t("spot.fishCount")}>
              <SpotShape shape={spot.shape} color="#fff" size={11} /> {stat ? stat.fish : 0}
            </span>
            <span className="flex items-center gap-1 text-[11px] tabular-nums" title={t("spot.emptyCount")}>
              <SpotShape shape={spot.shape} color="#fff" filled={false} size={11} /> {stat ? stat.empty : 0}
            </span>
          </span>
        </div>
        <div className="px-3 pt-2.5 pb-3 text-center">
          <div
            className={`text-5xl font-black tabular-nums leading-none ${
              over ? "text-rose-400" : warn ? "text-amber-300" : running ? "text-white" : "text-white/60"
            } ${over && !landing ? "animate-pulse" : ""}`}
          >
            {formatCd(remMs)}
          </div>
          <p className="text-[11px] text-white/70 mt-1.5">{over ? t("spot.overtime") : running ? t("spot.countdown") : t("rod.readyToCast")}</p>
        </div>

        {/* the two quick times, each with a pencil to change it */}
        <div className="px-3 pb-1.5 flex items-center gap-1.5">
          {quick.map((sec, idx) => (
            <div key={idx} className="relative flex-1 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setManualOpen(false);
                  sessionStore.setSpotPreset(spot.id, sec);
                }}
                className={`w-full h-7 rounded-lg text-xs font-semibold transition-colors pl-1 pr-6 truncate ${
                  timer.preset === sec ? "bg-cyan-600 text-white" : "bg-white/10 text-white/80 hover:bg-white/20"
                }`}
              >
                {formatPreset(sec)} {t("spot.min")}
              </button>
              <button
                type="button"
                onClick={() => openEdit(idx)}
                aria-label={t("spot.manualMinutes")}
                title={t("spot.manualMinutes")}
                className="absolute right-0.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-white/70 hover:bg-white/20"
              >
                <Pencil className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
        {manualOpen && (
          <div className="px-3 pb-2 flex items-center gap-1.5">
            <Input
              value={manualVal}
              onChange={(e) => setManualVal(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyManual()}
              inputMode="decimal"
              placeholder={formatPreset(sessionStore.DEFAULT_QUICK_PRESETS[editSlot])}
              aria-label={t("spot.manualMinutes")}
              className="h-9 text-sm bg-white"
              autoFocus
            />
            <span className="text-xs text-white/70 flex-shrink-0">{t("spot.min")}</span>
            <Button type="button" onClick={applyManual} className="h-9 px-3 bg-cyan-600 hover:bg-cyan-700 text-white">
              <Check className="w-4 h-4" />
            </Button>
          </div>
        )}
      </div>

      {/* Cast / fish / empty / undo of this spot */}
      <div className="flex gap-2">
        {!running ? (
          <Button key="cast" onClick={onCast} style={{ backgroundColor: spot.hex }} className="flex-1 h-10 text-sm text-white hover:opacity-90">
            <Play className="w-4 h-4 mr-1.5" /> {t("spot.castBtn")}
          </Button>
        ) : (
          <React.Fragment key="running">
            <Button onClick={onLand} disabled={landing} style={{ backgroundColor: spot.hex }} className="flex-1 h-10 text-sm text-white hover:opacity-90">
              <Square className="w-4 h-4 mr-1.5" /> {t("rod.landFish")}
            </Button>
            <Button variant="outline" onClick={onEmpty} disabled={landing} className="h-10 px-4 text-sm">
              <Ban className="w-3.5 h-3.5 mr-1.5" /> {t("spot.empty")}
            </Button>
            <Button
              variant="outline"
              onClick={onUndo}
              disabled={landing}
              title={t("spot.undo")}
              aria-label={t("spot.undo")}
              className="h-10 w-10 px-0"
            >
              <RotateCcw className="w-4 h-4" />
            </Button>
          </React.Fragment>
        )}
      </div>
    </div>
  );
}

export default function SpotSession({ spotLog, rods, onLandFish, showAnalysis = false, onCloseAnalysis, onCloseAll, afterAnalysis = null, closeTick = 0, onShownChange }) {
  const { t } = useLanguage();
  const casts = spotLog.casts;
  const timers = spotLog.timers || {};

  // ---- the spots (a spot is a rod of the session) ----
  const spots = useMemo(
    () =>
      rods.map((r) => {
        const color = ROD_COLORS[spotColorIndex(r)];
        const cfg = r.config || {};
        return { id: r.id, color, hex: color.hex, shape: spotShape(r.id), custom: cfg.spotName || "", dist: cfg.distance || "", config: cfg };
      }),
    [rods]
  );
  const spotIds = useMemo(() => spots.map((s) => s.id), [spots]);
  // a spot that was removed later still has casts in the log: give it its default look
  const look = (id) => {
    const s = spots.find((x) => x.id === id);
    if (s) return s;
    const color = ROD_COLORS[spotColorIndex({ id })];
    return { id, color, hex: color.hex, shape: spotShape(id), custom: "", dist: "", config: {} };
  };
  const spotLabel = (s) => s.custom || `${t("spot.spot")} ${s.id}`;
  const spotFull = (s) => (s.dist ? `${spotLabel(s)} · ${s.dist}` : spotLabel(s));

  // ---- the clock: one tick per second while any spot is counting ----
  const anyRunning = spots.some((s) => timers[s.id] && timers[s.id].startTs);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!anyRunning) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [anyRunning]);

  // v7.019 - every spot has its own countdown and its own two quick times (see sessionStore)
  const timerOf = (id) => sessionStore.spotTimerView(id);

  // ---- statistics: the whole session ----
  const statIds = useMemo(() => {
    const extra = [...new Set(casts.map((c) => c.s))].filter((id) => !spotIds.includes(id));
    return [...spotIds, ...extra.sort((a, b) => a - b)];
  }, [casts, spotIds]);
  const stats = useMemo(() => spotStats(casts, statIds, null), [casts, statIds]);
  // v7.072 - the successful average cast time, live: every fish landed adds its time (cast -> landing) to the mean
  const castAvg = useMemo(() => avgOfLiveCasts(casts), [casts]);
  const castAvgBySpot = useMemo(() => Object.fromEntries(statIds.map((id) => [id, avgOfLiveCasts(casts, id)])), [casts, statIds]);

  // ---- actions ----
  const cast = (spotId) => {
    ensureNotificationPermission();
    const id = sessionStore.castSpot(spotId);
    if (id == null) return;
    // counts toward the casts of the session (same as a rod timer start)
    logRodCast(spotId, sessionStore.getState().sessionStartTime).catch(() => {});
    try {
      window.dispatchEvent(new Event("catchcount:cast"));
    } catch {
      // non-browser environment
    }
    setNow(Date.now());
  };
  const land = (spotId) => {
    const r = sessionStore.startSpotLanding(spotId);
    if (!r) return;
    const s = look(r.spot);
    onLandFish({ ...s.config, rod: r.spot, duration: r.duration }, r.castId, r.spot);
  };

  // ---- all the casts in one row (oldest on the left, the newest on the right); a tap
  // shows what it was for 3 seconds ----
  const shown = casts;
  const stripRef = useRef(null);
  useEffect(() => {
    // follow the newest cast
    const el = stripRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [casts.length]);
  const [tip, setTip] = useState(null); // cast id
  const tipTimer = useRef(null);
  useEffect(() => () => clearTimeout(tipTimer.current), []);
  const showTip = (c) => {
    clearTimeout(tipTimer.current);
    setTip(c.i);
    tipTimer.current = setTimeout(() => setTip(null), 3000);
  };
  const tipCast = tip != null ? shown.find((c) => c.i === tip) : null;

  // the cast with the biggest fish per spot (and overall); the first one wins a tie
  const { bestBySpot, bestAll, bestIds } = useMemo(() => {
    const by = {};
    let all = null;
    for (const c of casts) {
      const w = c.r === 1 ? Number(c.w) || 0 : 0;
      if (w <= 0) continue;
      if (!by[c.s] || w > by[c.s].w) by[c.s] = c;
      if (!all || w > all.w) all = c;
    }
    const ids = new Set(Object.values(by).map((c) => c.i));
    return { bestBySpot: by, bestAll: all, bestIds: ids };
  }, [casts]);
  // a link in the table: scroll the row of casts to that cast and show what it was
  const jumpToCast = (c) => {
    if (!c) return;
    const el = stripRef.current;
    const btn = el && el.querySelector(`[data-cast="${c.i}"]`);
    if (el && btn) {
      const er = el.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      el.scrollTo({ left: el.scrollLeft + (br.left - er.left) - (er.width / 2 - br.width / 2), behavior: "smooth" });
    }
    clearTimeout(tipTimer.current);
    setTip(c.i);
    tipTimer.current = setTimeout(() => setTip(null), 6000);
  };
  // a tap anywhere else brings the row back to the newest cast
  useEffect(() => {
    const onDown = (e) => {
      if (e.target && e.target.closest && e.target.closest("[data-keep-strip]")) return;
      const el = stripRef.current;
      if (el) el.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
      clearTimeout(tipTimer.current);
      setTip(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);
  const tipText = (c) => {
    const s = look(c.s);
    const time = new Date(c.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    let what;
    if (c.r === 1) {
      const d = Number(c.d);
      const fight = d > 0 ? ` · ${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, "0")} ${t("spot.min")}` : "";
      const star = bestIds.has(c.i) ? ` · ★ ${t("spot.statBiggest")}` : "";
      what = `${c.f || t("spot.fish")}${c.w ? ` · ${kg(c.w)} kg` : ""}${fight}${star}`;
    } else if (c.r === 2) what = t("spot.emptyCast");
    else what = t("spot.inProgress");
    return `${spotFull(s)} · ${time} · ${what}`;
  };

  // ---- analysis and advice: only with 2 or more spots (there is nothing to compare otherwise) ----
  const analysisEnabled = spots.length >= 2;
  const analysis = useMemo(
    () => (analysisEnabled ? spotAnalysis(casts, spotIds, { now: Date.now(), since: null, endTs: null }) : null),
    // the clock moves on: refreshed whenever a cast changes or the advice is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analysisEnabled, casts, spotIds, showAnalysis, Math.floor(now / 60000)]
  );
  const [dismissedSig, setDismissedSig] = useState(null);
  const analysisOn = analysisEnabled && (showAnalysis || (analysis && analysis.auto && analysis.sig !== dismissedSig));
  // the Съвет button closes everything: also an analysis that opened by itself
  const analysisSigRef = useRef(null);
  analysisSigRef.current = analysis ? analysis.sig : null;
  useEffect(() => {
    if (closeTick && analysisSigRef.current != null) setDismissedSig(analysisSigRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeTick]);
  useEffect(() => {
    if (onShownChange) onShownChange(!!analysisOn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisOn]);
  const closeAnalysis = () => {
    if (analysis) setDismissedSig(analysis.sig);
    if (onCloseAnalysis) onCloseAnalysis();
    if (onCloseAll) onCloseAll(); // one "x" closes the weather advice too
  };
  const fill = (tpl, vals) => Object.keys(vals).reduce((acc, k) => acc.split(`{${k}}`).join(String(vals[k])), tpl);
  const pct = (x) => Math.round(x * 100);
  const advText = (a) =>
    t("spot.adviceText")
      .split("{to}").join(spotLabel(look(a.to)))
      .split("{from}").join(spotLabel(look(a.from)))
      .replace("{toFish}", String(a.toFish))
      .replace("{toCasts}", String(a.toCasts))
      .replace("{fromFish}", String(a.fromFish))
      .replace("{fromCasts}", String(a.fromCasts));

  // the table of the catch: folded = only the four totals
  const [tableOpen, setTableOpen] = useState(false);
  const COLS = "grid-cols-[1.3fr_0.7fr_0.6fr_1fr_1.1fr]";

  return (
    <div className="space-y-2">
      {/* Analysis of the casts per spot and the advice */}
      {analysisOn && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-3 py-1.5 flex items-start gap-2">
          <Lightbulb className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="leading-snug">
              <span className="text-sm font-semibold text-slate-800 dark:text-foreground">{t("spot.anTitle")}</span>
              {analysis && (
                <span className="ml-2 text-[11px] font-medium text-slate-600 dark:text-muted-foreground">
                  {fill(t("spot.anPeriod"), { min: analysis.windowMin, casts: analysis.done }).replace(/[:\s]+$/, "")}
                </span>
              )}
            </p>
            {!analysis ? (
              <p className="text-xs text-slate-700 dark:text-muted-foreground">{t("spot.anNoData")}</p>
            ) : (
              <>
                {analysis.change && (
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-800 dark:text-foreground flex items-center gap-1.5">
                      {t("spot.adviceTitle")}
                      <SpotShape shape={look(analysis.change.from).shape} color={look(analysis.change.from).hex} size={14} />
                      <span className="text-slate-400">→</span>
                      <SpotShape shape={look(analysis.change.to).shape} color={look(analysis.change.to).hex} size={14} />
                    </p>
                    <p className="text-xs text-slate-700 dark:text-muted-foreground">{advText(analysis.change)}</p>
                  </div>
                )}
                {analysis.big && (
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-800 dark:text-foreground flex items-center gap-1.5">
                      {t("spot.anBigTitle")}
                      <SpotShape shape={look(analysis.big.spot.id).shape} color={look(analysis.big.spot.id).hex} size={14} />
                    </p>
                    <p className="text-xs text-slate-700 dark:text-muted-foreground">
                      {fill(t("spot.anBigText"), {
                        big: spotLabel(look(analysis.big.spot.id)),
                        safe: spotLabel(look(analysis.big.safe.id)),
                        bigP: pct(analysis.big.spot.p),
                        safeP: pct(analysis.big.safe.p),
                        bigAvg: kg(analysis.big.spot.avg),
                        safeAvg: kg(analysis.big.safe.avg),
                        bigMax: kg(analysis.big.spot.max),
                      })}
                    </p>
                  </div>
                )}
                <div className="space-y-px">
                  <p className="text-[11px] leading-snug text-slate-700 dark:text-foreground flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    {analysis.per.map((x) => {
                      const sp = look(x.id);
                      return (
                        <span key={x.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                          <SpotShape shape={sp.shape} color={sp.hex} size={12} />
                          <span className="font-semibold">
                            {x.fish}/{x.casts}
                          </span>
                          {x.fish > 0 && <span>· {kg(x.weight)} kg</span>}
                        </span>
                      );
                    })}
                  </p>
                  {analysis.best != null && analysis.per.filter((x) => x.casts >= 3).length > 1 && (
                    <p className="text-[11px] leading-snug text-slate-700 dark:text-muted-foreground">
                      {fill(t("spot.anBest"), { spot: spotLabel(look(analysis.best)), e: kg(analysis.bestPerCast) })}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={closeAnalysis}
            aria-label={t("fa.dismiss")}
            className="p-1 -m-1 text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* the weather advice comes after the analysis of the spots */}
      {typeof afterAnalysis === "function" ? afterAnalysis(!!analysisOn) : afterAnalysis}

      {/* One card per spot, each with its own countdown */}
      <div className={`grid gap-2 ${spots.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
        {spots.map((s) => (
          <SpotCounter
            key={s.id}
            spot={s}
            label={spotFull(s)}
            timer={timerOf(s.id)}
            now={now}
            quick={timerOf(s.id).presets}
            stat={stats.by[s.id]}
            onCast={() => cast(s.id)}
            onLand={() => land(s.id)}
            onEmpty={() => sessionStore.markSpotEmpty(s.id)}
            onUndo={() => sessionStore.undoSpotCast(s.id)}
          />
        ))}
      </div>

      {/* All the casts: filled = fish, hollow = empty cast. Oldest on the left, the newest
          on the right (the row follows it); swipe left/right to see the earlier ones. */}
      <div data-keep-strip className="rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm px-2.5 py-1.5">
        <div className="flex items-center justify-between mb-0.5">
          <p className="text-[11px] font-medium text-slate-600 dark:text-muted-foreground">
            {t("spot.castsTitle")}
            {shown.length > 0 && <span className="text-slate-400 tabular-nums"> · {shown.length}</span>}
          </p>
          <p className="text-[10px] text-slate-400 flex items-center gap-1">
            <SpotShape shape="circle" color="#64748b" size={10} /> {t("spot.fish")}
            <SpotShape shape="circle" color="#64748b" filled={false} size={10} className="ml-1" /> {t("spot.emptyCast")}
          </p>
        </div>
        {shown.length === 0 ? (
          <p className="text-xs text-slate-400 py-1">{t("spot.noCasts")}</p>
        ) : (
          <>
            <div ref={stripRef} className="flex gap-0.5 overflow-x-auto pb-1 [scrollbar-width:thin]" style={{ WebkitOverflowScrolling: "touch" }}>
              {shown.map((c, idx) => {
                const s = look(c.s);
                const newest = idx === shown.length - 1;
                return (
                  <button
                    key={c.i}
                    type="button"
                    data-cast={c.i}
                    onClick={() => showTip(c)}
                    aria-label={tipText(c)}
                    className={`relative flex-shrink-0 w-6 flex flex-col items-center justify-center rounded-md py-px ${
                      tip === c.i ? "bg-slate-200 dark:bg-accent" : newest ? "bg-slate-100 dark:bg-accent/60" : ""
                    }`}
                  >
                    <SpotShape shape={s.shape} color={s.hex} filled={c.r === 1} pulse={c.r === 0} size={15} />
                    <span className="text-[8px] leading-none text-slate-400 tabular-nums mt-px">{c.i}</span>
                    {bestIds.has(c.i) && <span className="absolute -top-1 -right-0.5 text-[10px] leading-none text-amber-500 pointer-events-none">★</span>}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 leading-none">
              <span>← {t("spot.older")}</span>
              <span>{t("spot.newest")} →</span>
            </div>
          </>
        )}
        {tipCast && <p className="text-[11px] text-slate-700 dark:text-foreground mt-1 leading-snug">{tipText(tipCast)}</p>}
      </div>

      {/* The table of the catch. Folded: only its title row with the four totals (fish, empty
          casts, the biggest fish, the total weight). Unfolded: the details per spot. */}
      <div className="rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm px-2.5 py-2">
        <button type="button" data-keep-strip onClick={() => setTableOpen((o) => !o)} aria-expanded={tableOpen} className="block w-full text-left">
          <span className={`grid ${COLS} gap-x-1 text-[10px] text-slate-500 dark:text-muted-foreground pb-1 border-b border-slate-100 dark:border-border`}>
            <span className="flex items-center gap-1 font-semibold text-slate-700 dark:text-foreground">
              {tableOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {t("spot.tableTitle")}
            </span>
            <span className="text-right">{t("spot.statFish")}</span>
            <span className="text-right">{t("spot.statEmpty")}</span>
            <span className="text-right">{t("spot.statBiggest")}</span>
            <span className="text-right">{t("spot.statWeight")}</span>
          </span>
          <span className={`grid ${COLS} gap-x-1 items-center pt-0.5 tabular-nums font-bold text-slate-900 dark:text-foreground`}>
            <span className="text-xs">{t("spot.total")}</span>
            <span className="text-right text-lg leading-tight">{stats.total.fish}</span>
            <span className="text-right text-sm text-slate-500 dark:text-muted-foreground">{stats.total.empty}</span>
            <span className="text-right text-base leading-tight">{kg(stats.total.max)}</span>
            <span className="text-right text-lg leading-tight text-cyan-700 dark:text-cyan-400">{kg(stats.total.weight)}</span>
          </span>
        </button>
        {castAvg.n > 0 && (
          <p className="mt-1 pt-1 border-t border-slate-100 dark:border-border text-[11px] text-slate-600 dark:text-muted-foreground flex items-center justify-between" data-testid="live-cast-avg">
            <span>{t("castAvg.short")}</span>
            <span className="tabular-nums"><b className="text-sm text-cyan-700 dark:text-cyan-400">{formatCastTime(castAvg.avg)}</b> · {t("castAvg.count").replace("{n}", String(castAvg.n))}</span>
          </p>
        )}
        {tableOpen && (
          <div className="mt-1 pt-1 border-t border-slate-100 dark:border-border">
            {statIds.map(look).map((s) => {
              const st = stats.by[s.id];
              return (
                <div key={s.id} className={`grid ${COLS} gap-x-1 items-center py-0 tabular-nums text-slate-800 dark:text-foreground`}>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <SpotShape shape={s.shape} color={s.hex} size={14} />
                    <span className="truncate text-xs">{spotLabel(s)}</span>
                  </span>
                  <span className="text-right text-base font-bold leading-tight">{st.fish}</span>
                  <span className="text-right text-sm text-slate-500 dark:text-muted-foreground">{st.empty}</span>
                  {bestBySpot[s.id] ? (
                    <button
                      type="button"
                      data-keep-strip
                      onClick={() => jumpToCast(bestBySpot[s.id])}
                      className="text-right text-sm font-semibold leading-tight underline decoration-dotted underline-offset-2 decoration-slate-400"
                    >
                      {kg(st.max)}
                    </button>
                  ) : (
                    <span className="text-right text-sm font-semibold leading-tight">{kg(st.max)}</span>
                  )}
                  <span className="text-right text-base font-bold leading-tight">{kg(st.weight)}</span>
                </div>
              );
            })}
            {statIds.map(look).filter((sp) => castAvgBySpot[sp.id] && castAvgBySpot[sp.id].n > 0).map((sp) => (
              <div key={"ca" + sp.id} className="flex items-center justify-between text-[11px] text-slate-600 dark:text-muted-foreground" data-testid="live-cast-avg-spot">
                <span className="flex items-center gap-1.5 min-w-0"><SpotShape shape={sp.shape} color={sp.hex} size={12} /><span className="truncate">{t("castAvg.short")}</span></span>
                <span className="tabular-nums">{formatCastTime(castAvgBySpot[sp.id].avg)} · {castAvgBySpot[sp.id].n}</span>
              </div>
            ))}
            <p className="text-[10px] text-slate-400 mt-1">{t("spot.statsAll")} · kg</p>
          </div>
        )}
      </div>
    </div>
  );
}
