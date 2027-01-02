import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import {
  Loader2, MapPin, Thermometer, Wind, Clock, Weight, Trophy,
  ChevronRight, ChevronDown, ChevronUp, Trash2, CalendarArrowDown as CalendarDown,
  Fish, Target, Gauge, ListPlus,
} from "lucide-react";
import Thumbnail from "@/components/Thumbnail";
import SpotBadge from "@/components/SpotBadge";
import SpotShape from "@/components/SpotShape";
import { ROD_COLORS, spotColorIndex, spotShape } from "@/lib/rodColors";
import { biggestBySpot } from "@/lib/spotBiggest";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { useAuth } from "@/lib/AuthContext";
import useSyncVersion from "@/hooks/useSyncVersion";
import { listCatchesByUser, deleteCatch } from "@/lib/catchRepository";
import { listRodCastsByUser, listSessionEndsByUser, listPastSessionEnds } from "@/lib/rodCastRepository";
import { syncRodCasts } from "@/lib/syncEngine";
import SessionCalendar from "@/components/SessionCalendar";
import SessionTackleDialog from "@/components/SessionTackleDialog";

import { parseCatchDate } from "@/lib/dateUtils";
import { saveSessionsView, peekSessionsView, forgetSessionsView, dayKey, dateFromDayKey } from "@/lib/sessionsView";
import { translateSpecies } from "@/lib/speciesUtils";
// Grouping logic moved to src/lib/sessions.js so it's shared with the
// backup/export code (src/lib/photoNaming.js) instead of living only here —
// same rule, same 4-hour gap, just one copy of it now.
import { groupCatchesIntoSessions as groupIntoSessions, assignCastsToSessions, assignEndsToSessions, sessionTimes } from "@/lib/sessions";
import { avgOfCatches, formatCastTime } from "@/lib/castAverage";
function parseDate(c) {
  return parseCatchDate(c).getTime();
}

function mostFrequent(items) {
  const counts = {};
  let best = null;
  let bestCount = 0;
  for (const item of items) {
    if (!item) continue;
    counts[item] = (counts[item] || 0) + 1;
    if (counts[item] > bestCount) {
      best = item;
      bestCount = counts[item];
    }
  }
  return best;
}

function avg(nums) {
  const valid = nums.filter((n) => n != null && !isNaN(n));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function sum(nums) {
  return nums.filter((n) => n != null && !isNaN(n)).reduce((a, b) => a + b, 0);
}

function formatSessionDuration(ms) {
  if (!ms) return "—";
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}ч ${m}м` : `${m}м`;
}

function formatTime(ts) {
  if (!ts) return "—";
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDate(ts) {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// v7.056 — the wait for the first fish: "45с" / "23м" / "1ч 05м"
function formatWait(ms) {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}с`;
  const totalMin = Math.floor(totalSec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}ч ${String(m).padStart(2, "0")}м` : `${m}м`;
}

function formatCatchDuration(s) {
  if (!s && s !== 0) return "—";
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}м ${sec}с`;
}

function SessionCard({ session, sessionNumber, casts, ends, t, expanded, onToggle, onDeleteSession, onDeleteCatch, onOpenCatch, onFillTackle }) {
  // v7.056 — the session starts with the first CAST, not with the first fish (see sessionTimes in lib/sessions.js)
  const { startTs, endTs, firstFishAfterMs, endSource } = sessionTimes(session, casts, ends); // v7.073 - the end: closed by hand / last cast taken out
  const durationMs = endTs - startTs;
  const castAvg = avgOfCatches(session);

  const temperatures = session.map((c) => c.air_temperature);
  const windSpeeds = session.map((c) => c.wind_speed);
  const pressures = session.map((c) => c.air_pressure);
  const weights = session.map((c) => c.weight);

  const biggestFish = weights.some((w) => w != null)
    ? session.reduce((best, c) => (c.weight != null && (!best || c.weight > best.weight) ? c : best), null)
    : null;

  const topBait = mostFrequent(session.map((c) => c.bait));
  const topGroundbait = mostFrequent(session.map((c) => c.feeder));
  const topHook = mostFrequent(session.map((c) => c.hook_size));
  const topDistance = mostFrequent(session.map((c) => c.distance));
  const location = mostFrequent(session.map((c) => c.location));

  const avgTemp = avg(temperatures);
  const avgWind = avg(windSpeeds);
  const avgPressure = avg(pressures);
  const totalWeight = sum(weights);

  // v3.108 — total casts (every "Старт" press, win or not) for this
  // session, plus the same broken out per rod.
  // v3.125 — the total over ALL rods = every landed fish + every empty cast.
  // Every fish was a cast too, so the total can never be below the number of
  // catches (a press of "Старт" that was not recorded / not yet synced from
  // another device used to leave the count under the fish count). Sessions
  // with no recorded casts at all (older ones) still show "—".
  const loggedCasts = (casts || []).length;
  const totalCasts = loggedCasts > 0 ? Math.max(loggedCasts, session.length) : 0;
  const castsByRod = {};
  for (const cast of casts || []) {
    castsByRod[cast.rod] = (castsByRod[cast.rod] || 0) + 1;
  }
  const rodNumbersWithCasts = Object.keys(castsByRod).map(Number).sort((a, b) => a - b);
  // v7.063 - the biggest fish of every spot is marked in the list of the catches
  const biggestOfSpot = biggestBySpot(session);

  return (
    <div className="rounded-2xl bg-white border border-slate-100 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-cyan-600 to-blue-600 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="text-white">
            {sessionNumber != null && (
              <div className="text-[11px] uppercase tracking-wide text-white/70 font-semibold mb-0.5">
                {t("sessions.sessionLabel")} {sessionNumber}
              </div>
            )}
            <div className="font-bold flex items-center gap-1.5">
              <MapPin className="w-4 h-4" /> {location || t("common.unknown")}
            </div>
            <div className="text-xs text-white/80 mt-0.5">{formatDate(startTs)}</div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right text-white">
              <div className="text-xs text-white/80">{t("sessions.catches")}</div>
              <div className="font-bold text-lg">{session.length}</div>
            </div>
            <button
              onClick={onDeleteSession}
              className="p-2 rounded-lg bg-white/20 hover:bg-white/30 text-white min-h-[44px] min-w-[44px] flex items-center justify-center"
              title={t("sessions.deleteSession")}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Time + Duration */}
      <div className="px-4 py-3 border-b border-slate-50 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <Clock className="w-4 h-4 text-slate-400" />
          <span>{formatTime(startTs)} – {formatTime(endTs)}</span>
        </div>
        <div className="text-sm font-semibold text-cyan-600">
          {formatSessionDuration(durationMs)}
        </div>
      </div>
      {/* v7.074 - where the end of the session comes from, so a wrong end can be seen at once */}
      <div className="px-4 pb-1.5 -mt-1 text-[11px] text-slate-400" data-testid="session-end-source" data-source={endSource}>
        {t(`sessions.endSrc.${endSource}`)}
      </div>
      {/* v7.056 — how long after the start the first fish came (only when the casts of the session are recorded) */}
      {firstFishAfterMs != null && (
        <div className="px-4 py-1.5 border-b border-slate-50 flex items-center justify-between text-xs" data-testid="first-fish-after">
          <span className="text-slate-400">{t("sessions.firstFishAfter")}</span>
          <span className="font-medium text-slate-700">{formatWait(firstFishAfterMs)}</span>
        </div>
      )}

      {/* v7.072 - the successful average cast time of the session (cast -> fish landed) */}
      {castAvg.n > 0 && (
        <div className="px-4 py-1.5 border-b border-slate-50 flex items-center justify-between text-xs" data-testid="session-cast-avg">
          <span className="text-slate-400">{t("castAvg.short")}</span>
          <span className="font-medium text-slate-700">{formatCastTime(castAvg.avg)} <span className="text-slate-400">· {t("castAvg.count").replace("{n}", String(castAvg.n))}</span></span>
        </div>
      )}

      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-px bg-slate-50">
        <StatCell icon={Thermometer} label={t("sessions.avgTemp")} value={avgTemp != null ? `${avgTemp.toFixed(1)}°C` : "—"} />
        <StatCell icon={Wind} label={t("sessions.avgWind")} value={avgWind != null ? `${avgWind.toFixed(1)} m/s` : "—"} />
        <StatCell icon={Gauge} label={t("sessions.avgPressure")} value={avgPressure != null ? `${avgPressure.toFixed(1)} hPa` : "—"} />
        <StatCell icon={Weight} label={t("sessions.totalWeight")} value={totalWeight ? `${totalWeight.toFixed(2)} kg` : "—"} />
        <StatCell icon={Trophy} label={t("sessions.biggestFish")} value={biggestFish ? `${biggestFish.weight} kg` : "—"} />
        <StatCell icon={Target} label={t("sessions.totalCasts")} value={totalCasts ? String(totalCasts) : "—"} />
      </div>

      {/* Top items */}
      <div className="px-4 py-3 space-y-1.5 border-t border-slate-50">
        <TopItem label={t("sessions.topBait")} value={topBait} />
        <TopItem label={t("sessions.topGroundbait")} value={topGroundbait} />
        <TopItem label={t("sessions.topHook")} value={topHook} />
        <TopItem label={t("sessions.topDistance")} value={topDistance} />
        {/* v7.055 — fill in the tackle that was not entered during the fishing, per spot */}
        <button
          onClick={onFillTackle}
          className="mt-1 w-full flex items-center justify-center gap-1.5 rounded-lg border border-cyan-200 text-cyan-700 hover:bg-cyan-50 text-sm font-medium min-h-[44px]"
          data-testid="fill-tackle-btn"
        >
          <ListPlus className="w-4 h-4" /> {t("tk.fillButton")}
        </button>
      </div>

      {/* v3.108 — casts per rod */}
      {rodNumbersWithCasts.length > 0 && (
        <div className="px-4 py-3 space-y-1.5 border-t border-slate-50">
          <div className="text-xs text-slate-400 font-medium mb-1">{t("sessions.castsByRod")}</div>
          {rodNumbersWithCasts.map((rodNum) => (
            <TopItem key={rodNum} label={<span className="inline-flex items-center gap-1.5"><SpotShape shape={spotShape(rodNum)} color={ROD_COLORS[spotColorIndex({ id: rodNum })].hex} size={14} />{`${t("spot.spot")} ${rodNum}`}</span>} value={String(castsByRod[rodNum])} />
          ))}
        </div>
      )}

      {/* Expand/collapse catches */}
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-center gap-1 px-4 py-2.5 border-t border-slate-50 text-sm text-slate-500 hover:bg-slate-50 min-h-[44px]"
      >
        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        {expanded ? t("sessions.collapseCatches") : t("sessions.expandCatches")}
      </button>

      {/* Individual catches */}
      {expanded && (
        <div className="divide-y divide-slate-50 border-t border-slate-50">
          {session.map((c) => {
            // v7.057 - the groundbaits and the bait of the catch: one full-width line under the catch (the right side
            // of the row is taken by the photo, the arrow and the bin, so on a phone they were cut off after 3-4 letters)
            const groundbaits = [c.feeder, c.feeder2].filter(Boolean).join(" + ");
            const distance = c.distance ? String(c.distance).trim() : ""; // v7.059 - after the groundbait and the bait
            return (
            <div key={c.id} className="px-4 py-2.5" data-catch-row={c.id}>
              <div className="flex items-center gap-3">
                <Link to={`/catch-details?id=${c.id}`} onClick={() => onOpenCatch && onOpenCatch(c.id)} className="flex items-center gap-3 flex-1 min-w-0">
                  <SpotBadge rod={c.rod} className="w-8 h-8" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-slate-700 text-sm truncate">{translateSpecies(c.species, t) || t("common.unknown")}</span>
                      {biggestOfSpot[Number(c.rod) || 1] === c.id && (
                        <span className="inline-flex items-center gap-1 flex-shrink-0 rounded-full bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold leading-none" data-testid="biggest-of-spot" data-spot={Number(c.rod) || 1}>
                          <Trophy className="w-3 h-3" />{t("sessions.biggestFish")}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 truncate">
                      {formatTime(parseDate(c))}
                      {` · ${formatCatchDuration(c.duration)}`}
                      {c.weight ? ` · ${c.weight} kg` : ""}
                    </div>
                  </div>
                  {c.photo_url && (
                    <Thumbnail src={c.photo_url} alt="catch" width={40} height={40} className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
                  )}
                  <ChevronRight className="w-4 h-4 text-slate-300 flex-shrink-0" />
                </Link>
                <button
                  onClick={() => onDeleteCatch(c.id)}
                  className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 min-h-[44px] min-w-[44px] flex items-center justify-center flex-shrink-0"
                  title={t("sessions.deleteCatch")}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {(groundbaits || c.bait || distance) && (
                <div className="mt-0.5 pl-11 text-xs text-slate-500 break-words" data-testid="catch-tackle-line">
                  {groundbaits && <span><span className="text-slate-400">{t("rod.groundbait")}:</span> {groundbaits}</span>}
                  {groundbaits && c.bait && <span className="text-slate-300"> · </span>}
                  {c.bait && <span><span className="text-slate-400">{t("rod.bait")}:</span> {c.bait}</span>}
                  {(groundbaits || c.bait) && distance && <span className="text-slate-300"> · </span>}
                  {distance && <span><span className="text-slate-400">{t("logCatch.castDistance")}:</span> {distance}</span>}
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatCell({ icon: Icon, label, value }) {
  return (
    <div className="bg-white px-3 py-2">
      <div className="flex items-center gap-1 text-xs text-slate-400 mb-0.5">
        <Icon className="w-3 h-3" /> {label}
      </div>
      <div className="text-sm font-semibold text-slate-700">{value}</div>
    </div>
  );
}

function TopItem({ label, value }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-400">{label}</span>
      <span className="font-medium text-slate-700">{value || "—"}</span>
    </div>
  );
}

export default function Sessions() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const syncVersion = useSyncVersion();
  const [sessions, setSessions] = useState([]);
  const [casts, setCasts] = useState([]);
  const [ends, setEnds] = useState([]); // v7.073 - when the sessions were closed / their last cast was taken out
  const [loading, setLoading] = useState(true);
  // v7.046 — the session that was open when a catch was opened from it (see lib/sessionsView.js): coming back shows it open again
  const restored = useRef(undefined);
  if (restored.current === undefined) restored.current = peekSessionsView();
  const [selectedDate, setSelectedDate] = useState(() => dateFromDayKey(restored.current?.date));
  const [expandedKey, setExpandedKey] = useState(() => restored.current?.sessionKey ?? null);
  const scrolledRef = useRef(false);
  const { toast } = useToast();
  const [fillSession, setFillSession] = useState(null); // v7.055 — the session whose tackle is being filled in

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [catches, rodCasts, sessionEnds] = await Promise.all([
        listCatchesByUser(user.id),
        listRodCastsByUser(user.id),
        listSessionEndsByUser(user.id),
      ]);
      setSessions(groupIntoSessions(catches));
      setCasts(rodCasts);
      setEnds([...sessionEnds, ...listPastSessionEnds()]); // v7.074 - plus the closings this phone remembers from before 7.073
    } catch {
      toast({ title: t("history.couldNotLoad"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast, t, user, syncVersion]);

  // v3.108 — { sessionNumber -> RodCast[] }, keyed the same way
  // sessionNumber is computed below (sessions.indexOf(session) + 1).
  const castsBySession = useMemo(
    () => assignCastsToSessions(sessions.flat(), casts),
    [sessions, casts]
  );

  // v7.073 - { sessionNumber -> end[] } (closed by hand / last cast taken out)
  const endsBySession = useMemo(() => assignEndsToSessions(sessions.flat(), ends), [sessions, ends]);

  useEffect(() => {
    load();
  }, [load]);

  // v3.125 — opening Sessions while online: first send this device's pending
  // casts and fetch the other devices' ones, then redraw with the full count.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    syncRodCasts().then((done) => { if (done && !cancelled) load(); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleDeleteSession = async (session) => {
    if (!window.confirm(t("sessions.deleteConfirm"))) return;
    try {
      for (const c of session) {
        await deleteCatch(c.id);
      }
      toast({ title: t("sessions.deleted") });
      setExpandedKey(null);
      await load();
    } catch {
      toast({ title: t("sessions.deleteFailed"), variant: "destructive" });
    }
  };

  const handleDeleteCatch = async (catchId) => {
    if (!window.confirm(t("sessions.deleteCatchConfirm"))) return;
    try {
      await deleteCatch(catchId);
      toast({ title: t("sessions.catchDeleted") });
      await load();
    } catch {
      toast({ title: t("sessions.deleteFailed"), variant: "destructive" });
    }
  };

  // v7.046 — once the list is drawn: bring the catch that was looked at into view and forget the saved state (it is used once)
  useEffect(() => {
    if (loading || scrolledRef.current) return;
    scrolledRef.current = true;
    const v = restored.current;
    if (!v) return;
    forgetSessionsView();
    const row = v.catchId ? document.querySelector(`[data-catch-row="${CSS.escape(v.catchId)}"]`) : null;
    if (row && row.scrollIntoView) row.scrollIntoView({ block: "center" });
  }, [loading, sessions.length]);

  const sessionKeyOf = (session) => String(session[0].id);
  const openCatch = (session, catchId) => saveSessionsView({ sessionKey: sessionKeyOf(session), catchId, date: dayKey(selectedDate) });

  const sessionDateStrings = new Set(
    sessions.map((s) => new Date(parseDate(s[0])).toDateString())
  );

  const filteredSessions = selectedDate
    ? sessions.filter((s) => {
        const sd = new Date(parseDate(s[0]));
        return sd.toDateString() === selectedDate.toDateString();
      })
    : sessions;

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-800">{t("sessions.title")}</h1>
        <p className="text-sm text-slate-400">
          {sessions.length} {sessions.length === 1 ? t("sessions.sessionLabel") : t("sessions.sessionsLabel")}
        </p>
      </div>

      <SessionCalendar
        sessionDates={sessionDateStrings}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
      />

      {selectedDate && (
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-slate-600">
            {selectedDate.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
          </p>
          <Button variant="ghost" size="sm" onClick={() => setSelectedDate(null)} className="min-h-[44px]">
            {t("sessions.showAll")}
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <CalendarDown className="w-12 h-12 text-slate-200 mb-3" />
          <p className="text-slate-400 font-medium">
            {selectedDate ? t("sessions.noSessionsDay") : t("sessions.noSessions")}
          </p>
          <p className="text-slate-300 text-sm mt-1">{t("sessions.startFishing")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSessions.map((session) => (
            <SessionCard
              key={sessionKeyOf(session)}
              session={session}
              sessionNumber={sessions.indexOf(session) + 1}
              casts={castsBySession.get(sessions.indexOf(session) + 1)}
              ends={endsBySession.get(sessions.indexOf(session) + 1)}
              t={t}
              expanded={expandedKey === sessionKeyOf(session)}
              onToggle={() => setExpandedKey(expandedKey === sessionKeyOf(session) ? null : sessionKeyOf(session))}
              onOpenCatch={(catchId) => openCatch(session, catchId)}
              onDeleteSession={() => handleDeleteSession(session)}
              onDeleteCatch={handleDeleteCatch}
              onFillTackle={() => setFillSession(session)}
            />
          ))}
        </div>
      )}
      <SessionTackleDialog
        open={!!fillSession}
        session={fillSession || []}
        onClose={() => setFillSession(null)}
        onSaved={async (n) => {
          setFillSession(null);
          if (n < 0) { toast({ title: t("tk.failed"), variant: "destructive" }); return; }
          toast({ title: t("tk.saved").replace("{n}", String(n)) });
          await load();
        }}
      />
    </div>
  );
}