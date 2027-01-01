import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { format } from "date-fns";
import { bg, cs, de, enGB, es, fr, hu, it, mk, nl, pl, ro, ru, sk, srLatn, tr, uk } from "date-fns/locale";
import {
  Loader2, CalendarDays, CloudRain, CloudLightning, Search, LocateFixed, Save, Trash2, FolderOpen, Thermometer, Gauge, Wind, MapPin, ClipboardCheck, ChevronLeft, ChevronRight, LineChart as ChartIcon,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import PlanChart from "@/components/PlanChart";
import { isWeakLevel } from "@/lib/fai";
import { getCurrentLocation, lookupPlaceName } from "@/lib/geolocation";
import { searchPlaces } from "@/lib/placeSearch";
import {
  PLAN_DAYS, fetchForecast, forecastRange, buildPlan, summarizeDay, dayScores, forecastSeries, ymd, fromYmd, readPlans, savePlan, deletePlan, planSnapshot, refreshPlanSnapshot,
} from "@/lib/fishingPlan";
import PlanCheck from "@/components/PlanCheck";
import { listCatches } from "@/lib/catchRepository";

// v3.194 — "Бъди подготвен": pick a day (up to 16 days ahead) and a place on the
// map (the current location by default, or an address) and get an advice for
// each of six periods of the day, from the same analysis as the live advice but
// on the weather FORECAST. Separate from the advice of the active session.
// v3.195 — the calendar shows the best activity percent of every day; the advice of
// the day is written once (a period shows its own text only where it differs) with
// a short "why"; an option shows the weather chart (48 h before .. 12 h after midday).
// v3.201 — the weather comes from WeatherAPI.com (lib/weatherSource.js): 1 day back + 3 days ahead (the free plan), the later days (~9 in all) from MET Norway; the map
// uses the OSM tile address and the attribution the tile policy asks for.
// v3.196 — the days of the neighbouring month shown in the first/last week of the grid
// carry their percent too (and can be picked), so the forecast does not seem to end with the month.

const DATE_LOCALES = { bg, cs, de, en: enGB, es, fr, hu, it, mk, nl, pl, ro, ru, sk, sr: srLatn, tr, uk };
const DEFAULT_CENTER = [42.7, 25.3]; // Bulgaria, used until a place is chosen
const CHIP_ICON = { temp: Thermometer, press: Gauge, wind: Wind, rain: CloudRain, thunder: CloudLightning };

// v7.019 - the colour of one hour in the rain strip: none, light, moderate, heavy rain; thunder is purple
const RAIN_CELL = ["bg-slate-100 dark:bg-muted/40", "bg-sky-200 dark:bg-sky-900/60", "bg-sky-400 dark:bg-sky-700", "bg-blue-700 dark:bg-blue-500"];
const hhh = (h) => String(h).padStart(2, "0");

const LEVEL_STYLE = {
  excellent: "bg-emerald-200 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200",
  high: "bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-300",
  good: "bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-300",
  medium: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  low: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
  veryLow: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
};
const PCT_COLOR = {
  excellent: "text-emerald-700 dark:text-emerald-300",
  high: "text-lime-700 dark:text-lime-300",
  good: "text-lime-700 dark:text-lime-300",
  medium: "text-amber-700 dark:text-amber-300",
  low: "text-orange-700 dark:text-orange-300",
  veryLow: "text-rose-700 dark:text-rose-300",
};

const pinIcon = L.divIcon({
  className: "",
  html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#0891b2;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5);transform:rotate(-45deg);"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

const hh = (n) => String(n % 24).padStart(2, "0") + ":00";

function ClickToPick({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function FlyTo({ target }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.setView([target.lat, target.lng], Math.max(map.getZoom(), 11));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when `target` (a new object per request) changes
  }, [target]);
  return null;
}

export default function BePrepared() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const { toast } = useToast();
  const uid = user?.id || "";

  const [pos, setPos] = useState(null); // { lat, lng, name, cc } — cc: country code (gives the time zone), "" = unknown, undefined = not known yet
  const [fly, setFly] = useState(null); // asks the map to centre on a place
  const [locating, setLocating] = useState(true);
  const [dateStr, setDateStr] = useState(ymd(new Date()));
  const [forecast, setForecast] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null); // null = no search yet
  const [searching, setSearching] = useState(false);
  const [showChart, setShowChart] = useState(false);
  const [chartSel, setChartSel] = useState("temp");
  const [plans, setPlans] = useState(() => readPlans(uid));
  const [checkId, setCheckId] = useState(""); // v7.071 - the saved plan shown against the catches
  const [checkCatches, setCheckCatches] = useState(null);
  const nameReq = useRef(0);
  const detailsRef = useRef(null);

  const dateLocale = DATE_LOCALES[lang] || enGB;

  // name of the picked place (reverse geocoding), without blocking the forecast
  const nameFor = useCallback(
    async (lat, lng, keepName) => {
      const req = ++nameReq.current;
      let name = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      let cc = "";
      try {
        const r = await lookupPlaceName(lat, lng, lang);
        if (r.status === "ok" && r.name) name = r.name;
        cc = r.cc || "";
      } catch {
        // keep the coordinates; the zone then comes from the position
      }
      if (req === nameReq.current) setPos((p) => (p && p.lat === lat && p.lng === lng ? { ...p, name: keepName ? p.name : name, cc } : p));
    },
    [lang]
  );

  const pick = useCallback(
    (lat, lng, name, flyTo, cc) => {
      setPos({ lat, lng, name: name || `${lat.toFixed(4)}, ${lng.toFixed(4)}`, cc });
      if (flyTo) setFly({ lat, lng });
      // the name and/or the country (= the time zone of the place) are still to be found
      if (!name || cc === undefined) nameFor(lat, lng, !!name);
    },
    [nameFor]
  );

  // the current location is the default place
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loc = await getCurrentLocation(lang, false);
        if (!cancelled && loc && Number.isFinite(loc.latitude)) pick(loc.latitude, loc.longitude, loc.name, true);
      } catch {
        // no permission / no GPS: the angler picks a place on the map
      } finally {
        if (!cancelled) setLocating(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const loc = await getCurrentLocation(lang, false);
      pick(loc.latitude, loc.longitude, loc.name, true);
    } catch {
      toast({ title: t("plan.noLocation"), variant: "destructive" });
    } finally {
      setLocating(false);
    }
  };

  // the forecast of the picked place (one request; the day is then chosen locally)
  const loadForecast = useCallback(async (lat, lng, cc) => {
    setLoading(true);
    setError("");
    try {
      setForecast(await fetchForecast(lat, lng, cc));
    } catch {
      setForecast(null);
      setError(t("plan.error"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `t` changes with the language only
  }, []);

  useEffect(() => {
    if (!pos || pos.cc === undefined) return undefined; // wait for the country: the time zone of the place
    const id = setTimeout(() => loadForecast(pos.lat, pos.lng, pos.cc), 400);
    return () => clearTimeout(id);
  }, [pos?.lat, pos?.lng, pos?.cc, loadForecast]);

  const range = useMemo(() => (forecast ? forecastRange(forecast) : null), [forecast]);

  // keep the chosen day inside the forecast
  useEffect(() => {
    if (!range) return;
    if (dateStr < range.today) setDateStr(range.today);
    else if (dateStr > range.max) setDateStr(range.max);
  }, [range, dateStr]);

  const plan = useMemo(() => (forecast ? buildPlan({ forecast, dateStr }) : null), [forecast, dateStr]);
  const sum = useMemo(() => (plan ? summarizeDay(plan, t) : null), [plan, t]);
  const scores = useMemo(() => (forecast ? dayScores(forecast) : {}), [forecast]);
  const chartData = useMemo(() => (forecast && showChart ? forecastSeries(forecast, dateStr, plan && !isWeakLevel(plan.bestLevel) ? plan.best : []) : null), [forecast, showChart, dateStr, plan]);

  const minStr = range ? range.today : ymd(new Date());
  const maxStr = range ? range.max : ymd(new Date(Date.now() + (PLAN_DAYS - 1) * 86400000));
  const daysAvail = range ? Math.round((fromYmd(range.max) - fromYmd(range.today)) / 86400000) + 1 : PLAN_DAYS;
  const selected = fromYmd(dateStr);
  const dateLabel = format(selected, "PPPP", { locale: dateLocale });

  // a calendar cell: the day number and the best activity percent of that day
  const DayContent = useMemo(
    () =>
      function PlanDay({ date, activeModifiers }) {
        const s = scores[ymd(date)];
        return (
          <div className="flex flex-col items-center justify-center leading-none gap-1">
            <span className="text-sm">{date.getDate()}</span>
            {s ? (
              <span className={`text-[10px] font-semibold ${activeModifiers.selected ? "text-primary-foreground" : PCT_COLOR[s.level]}`}>{s.score}%</span>
            ) : (
              <span className="text-[10px] opacity-0">0</span>
            )}
          </div>
        );
      },
    [scores]
  );

  const doSearch = async (e) => {
    e?.preventDefault?.();
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      setResults(await searchPlaces(query, lang));
    } catch {
      setResults([]);
      toast({ title: t("plan.searchError"), variant: "destructive" });
    } finally {
      setSearching(false);
    }
  };

  const choose = (r) => {
    pick(r.lat, r.lng, r.name, true, r.cc || "");
    setResults(null);
    setQuery("");
  };

  const onPickDay = (d) => {
    if (!d) return;
    setDateStr(ymd(d));
    // the details are below the calendar: bring them into view
    setTimeout(() => detailsRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }), 60);
  };

  const onSave = () => {
    if (!pos) return;
    setPlans(savePlan(uid, { date: dateStr, lat: pos.lat, lng: pos.lng, name: pos.name, cc: pos.cc || "", snapshot: planSnapshot(plan) }));
    toast({ title: t("plan.savedToast") });
  };
  const onOpen = (p) => {
    setDateStr(p.date);
    pick(p.lat, p.lng, p.name, true, p.cc);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  };
  const onDelete = (id) => setPlans(deletePlan(uid, id));

  const today = ymd(new Date());

  // v7.071 - while the day is still ahead, the saved plan of this day and place keeps the newest forecast (what the plan said last)
  useEffect(() => {
    if (!plan || !pos || dateStr <= today) return;
    const next = refreshPlanSnapshot(uid, dateStr, pos.lat, pos.lng, planSnapshot(plan));
    if (next) setPlans(next);
  }, [plan, pos, dateStr]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleCheck = (id) => {
    if (checkId === id) { setCheckId(""); return; }
    setCheckId(id);
    if (checkCatches === null) listCatches().then((rows) => setCheckCatches(Array.isArray(rows) ? rows : [])).catch(() => setCheckCatches([]));
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-800 dark:text-foreground flex items-center gap-2">
          <ClipboardCheck className="w-5 h-5 text-cyan-600" />
          {t("nav.beReady")}
        </h1>
        <p className="text-sm text-slate-500 dark:text-muted-foreground">{t("plan.subtitle")}</p>
      </div>

      {/* place: search + map */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{t("plan.location")}</p>
        <form onSubmit={doSearch} className="flex gap-2">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("plan.searchPh")} className="h-10 text-sm" />
          <Button type="submit" variant="outline" className="h-10 px-3" disabled={searching} aria-label={t("plan.search")}>
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          </Button>
          <Button type="button" variant="outline" className="h-10 px-3" onClick={useMyLocation} disabled={locating} aria-label={t("plan.myLocation")} title={t("plan.myLocation")}>
            {locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <LocateFixed className="w-4 h-4" />}
          </Button>
        </form>

        {results && (
          <div className="rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card divide-y divide-slate-100 dark:divide-border">
            {results.length === 0 ? (
              <p className="px-3 py-2 text-sm text-slate-500 dark:text-muted-foreground">{t("plan.noResults")}</p>
            ) : (
              results.map((r, i) => (
                <button key={i} type="button" onClick={() => choose(r)} className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-accent min-h-[40px]">
                  <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0 text-cyan-600" />
                  <span>{r.name}</span>
                </button>
              ))
            )}
          </div>
        )}

        <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-border" style={{ isolation: "isolate" }}>
          <MapContainer center={pos ? [pos.lat, pos.lng] : DEFAULT_CENTER} zoom={pos ? 12 : 7} scrollWheelZoom={false} style={{ height: "240px", width: "100%" }}>
            <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
            <ClickToPick onPick={(la, ln) => pick(la, ln, null, false)} />
            <FlyTo target={fly} />
            {pos && (
              <Marker
                position={[pos.lat, pos.lng]}
                icon={pinIcon}
                draggable
                eventHandlers={{
                  dragend: (e) => {
                    const ll = e.target.getLatLng();
                    pick(ll.lat, ll.lng, null, false);
                  },
                }}
              />
            )}
          </MapContainer>
          <div className="bg-slate-50 dark:bg-card px-3 py-1.5 text-xs text-slate-600 dark:text-muted-foreground">
            {pos ? pos.name : locating ? t("plan.locating") : t("plan.mapHint")}
          </div>
        </div>
      </div>

      {/* calendar: every day shows the best activity percent of that day */}
      <div className="space-y-1">
        <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{t("plan.date")}</p>
        <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-2">
          <Calendar
            mode="single"
            locale={dateLocale}
            weekStartsOn={1}
            selected={selected}
            defaultMonth={selected}
            fromMonth={fromYmd(minStr)}
            toMonth={fromYmd(maxStr)}
            onSelect={onPickDay}
            disabled={(d) => {
              const s = ymd(d);
              return s < minStr || s > maxStr;
            }}
            className="p-1"
            classNames={{
              months: "flex flex-col",
              month: "space-y-2 w-full",
              head_cell: "flex-1 text-muted-foreground rounded-md font-normal text-[0.8rem]",
              cell: "flex-1 relative p-0 text-center text-sm focus-within:relative focus-within:z-20",
              day: cn(buttonVariants({ variant: "ghost" }), "h-12 w-full p-0 font-normal aria-selected:opacity-100"),
            }}
            components={{
              DayContent,
              IconLeft: ({ className, ...p }) => <ChevronLeft className={cn("h-4 w-4", className)} {...p} />,
              IconRight: ({ className, ...p }) => <ChevronRight className={cn("h-4 w-4", className)} {...p} />,
            }}
          />
        </div>
        <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
          {forecast ? t("plan.cal.note") : t("plan.cal.wait")} {t("plan.limit").replace("{n}", String(daysAvail))}
        </p>
      </div>

      {/* the chosen day */}
      <div ref={detailsRef} className="scroll-mt-16">
        {!pos ? (
          <p className="text-sm text-slate-500 dark:text-muted-foreground">{t("plan.pickPlace")}</p>
        ) : loading && !plan ? (
          <div className="flex items-center justify-center gap-2 py-8 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-cyan-500" />
            {t("plan.loading")}
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-900/20 dark:border-rose-900 px-3 py-3 space-y-2">
            <p className="text-sm text-rose-800 dark:text-rose-300">{error}</p>
            <Button type="button" variant="outline" className="h-9" onClick={() => loadForecast(pos.lat, pos.lng, pos.cc)}>
              {t("plan.retry")}
            </Button>
          </div>
        ) : plan && sum ? (
          <div className="space-y-3">
            {/* summary of the day */}
            <div className="rounded-xl bg-white dark:bg-card border border-cyan-100 dark:border-border shadow-sm px-3 py-2.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800 dark:text-foreground first-letter:uppercase flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4 text-cyan-600 flex-shrink-0" />
                  {dateLabel}
                </p>
                <Button type="button" variant="outline" className="h-8 px-2.5 text-xs gap-1" onClick={onSave}>
                  <Save className="w-3.5 h-3.5" />
                  {t("plan.save")}
                </Button>
              </div>
              <p className="text-xs text-slate-500 dark:text-muted-foreground">{pos.name}</p>
              {plan.water != null && (
                <p className="text-xs text-slate-600 dark:text-muted-foreground">
                  {t("plan.water").replace("{w}", String(plan.water).replace(".", t("fa.dec") === "fa.dec" ? "." : t("fa.dec")))}
                </p>
              )}
              <p className="text-[13px] leading-snug font-medium text-cyan-800 dark:text-cyan-200 bg-cyan-50 dark:bg-cyan-900/30 rounded-lg px-3 py-1.5">
                {plan.best.length === 0 ? t("plan.allPassed") : isWeakLevel(plan.bestLevel) ? t("plan.weak") : sum.why}
              </p>
              {sum.main.wxWarn && (
                <p
                  data-testid="plan-wx-warn"
                  className={`text-[13px] leading-snug font-medium rounded-lg px-3 py-1.5 flex items-start gap-1.5 ${
                    sum.main.wxWarn.kind === "thunder"
                      ? "text-purple-900 bg-purple-100 dark:text-purple-200 dark:bg-purple-900/40"
                      : "text-sky-900 bg-sky-100 dark:text-sky-200 dark:bg-sky-900/40"
                  }`}
                >
                  {sum.main.wxWarn.kind === "thunder" ? <CloudLightning className="w-4 h-4 mt-0.5 flex-shrink-0" /> : <CloudRain className="w-4 h-4 mt-0.5 flex-shrink-0" />}
                  <span>{sum.main.wxWarn.text}</span>
                </p>
              )}
              {(forecast.extDate ? dateStr >= forecast.extDate : plan.daysAhead > 3) && <p className="text-[11px] text-amber-700 dark:text-amber-400">{t("plan.far")}</p>}
            </div>

            {/* v7.019 - rain and thunderstorms of the day: hour by hour, and in words */}
            {plan.wx && sum.main.wx && (
              <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card px-3 py-2.5 space-y-1.5" data-testid="plan-wx">
                <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground flex items-center gap-1.5">
                  <CloudRain className="w-3.5 h-3.5" />
                  {t("plan.rain.title")}
                </p>
                <div className="flex gap-px" role="img" aria-label={t("plan.rain.title")}>
                  {plan.wx.hours.map((x, h) => (
                    <div
                      key={h}
                      title={`${hhh(h)}:00${x && x.level ? ` · ${t("plan.rain.l" + x.level)}${x.mm != null ? ` ${x.mm} mm` : ""}` : ""}${x && x.thunder ? ` · ${t("plan.rain.lt")}` : ""}`}
                      data-hour={h}
                      data-level={x ? x.level : -1}
                      data-thunder={x ? x.thunder : 0}
                      className={`h-5 flex-1 rounded-[2px] ${x ? (x.thunder === 2 ? "bg-purple-600 dark:bg-purple-500" : x.thunder === 1 ? "bg-purple-300 dark:bg-purple-800" : RAIN_CELL[x.level]) : "bg-transparent border border-dashed border-slate-200 dark:border-border"}`}
                    />
                  ))}
                </div>
                <div className="flex justify-between text-[10px] text-slate-400 dark:text-muted-foreground tabular-nums">
                  <span>00</span><span>06</span><span>12</span><span>18</span><span>24</span>
                </div>
                {sum.main.wx.lines.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-muted-foreground">{t("plan.rain.none")}</p>
                ) : (
                  <ul className="text-xs text-slate-700 dark:text-foreground space-y-0.5">
                    {sum.main.wx.lines.map((l, i) => (
                      <li key={i} className="flex items-start gap-1.5" data-kind={l.kind}>
                        {l.kind === "rain" ? <CloudRain className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-sky-600" /> : <CloudLightning className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-purple-600" />}
                        <span>{l.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("plan.rain.src")}</p>
              </div>
            )}

            {/* ONE recommendation for the whole day */}
            <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card px-3 py-2.5 space-y-1.5">
              <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{t("plan.dayRec")}</p>
              <p className="text-[13px] leading-snug text-slate-800 dark:text-foreground">{sum.main.rec}</p>
              <p className="text-xs text-slate-600 dark:text-muted-foreground">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">{t("fa.w.h.relief")}: </span>
                {sum.main.rel}
              </p>
              <p className="text-xs text-slate-600 dark:text-muted-foreground">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">{t("fa.w.h.bottom")}: </span>
                {sum.main.bot}
              </p>
              <p className="text-xs text-slate-600 dark:text-muted-foreground">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">{t("fa.w.h.edge")}: </span>
                {t("fa.w.edge")}
              </p>
              {sum.main.fai && (
                <div className="space-y-0.5" data-testid="plan-fai">
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">{sum.main.fai}</p>
                  <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("fa.fai.note")}</p>
                </div>
              )}
              {sum.main.p48 && (
                <p className="text-xs text-slate-600 dark:text-muted-foreground" data-testid="plan-p48">
                  {sum.main.p48}
                </p>
              )}
            </div>

            {/* the chart on request (v6.037: for today it starts 48 hours back from now) */}
            <div className="space-y-2">
              <Button type="button" variant="outline" className="h-9 text-sm gap-1.5" onClick={() => setShowChart((v) => !v)} aria-pressed={showChart}>
                <ChartIcon className="w-4 h-4" />
                {showChart ? t("fa.chart.hide") : t("plan.chart.show")}
              </Button>
              {chartData && (
                <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card px-2 py-2">
                  <PlanChart data={chartData} sel={chartSel} onSel={setChartSel} title={chartData.fromNow ? t("plan.chart.titleNow") : undefined} note={chartData.fromNow ? t("plan.chart.noteNow") : undefined} />
                </div>
              )}
            </div>

            {/* the six periods: weather and, only where it differs, an own text */}
            {plan.periods.map((p) => {
              if (p.unavailable) return null;
              const d = sum.descs[p.id];
              const df = sum.diff[p.id];
              const isBest = plan.best.includes(p.id) && !isWeakLevel(plan.bestLevel);
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border bg-white dark:bg-card px-3 py-2 space-y-1.5 ${p.passed ? "opacity-60" : ""} ${
                    isBest ? "border-emerald-300 dark:border-emerald-700" : "border-slate-200 dark:border-border"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-slate-800 dark:text-foreground">{t("plan.p." + p.id)}</span>
                    <span className="text-xs text-slate-500 dark:text-muted-foreground">
                      {hh(p.from)}–{hh(p.to)}
                    </span>
                    {p.current && <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-300">{t("plan.now")}</span>}
                    {p.passed && <span className="text-[11px] text-slate-500">{t("plan.passed")}</span>}
                    <span className={`ml-auto text-xs font-medium px-2 py-0.5 rounded-full ${LEVEL_STYLE[p.level] || ""}`}>{d.badge}</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {d.chips.map((c) => {
                      const Icon = CHIP_ICON[c.id];
                      return (
                        <span key={c.id} className="inline-flex items-center gap-1 text-[11px] leading-none px-2 py-1 rounded-full border border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground">
                          {Icon && <Icon className="w-3 h-3 flex-shrink-0" />}
                          {c.text}
                        </span>
                      );
                    })}
                  </div>
                  {!p.passed && (df.rec || df.rel || df.bot) && (
                    <div className="text-xs text-slate-700 dark:text-foreground space-y-0.5 bg-slate-50 dark:bg-muted/20 rounded-lg px-2.5 py-1.5">
                      <p className="font-semibold text-emerald-700 dark:text-emerald-300">{t("plan.differs")}</p>
                      {df.rec && <p>{d.rec}</p>}
                      {df.rel && <p>{d.rel}</p>}
                      {df.bot && <p>{d.bot}</p>}
                    </div>
                  )}
                </div>
              );
            })}

            <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("fa.w.note")}</p>
            <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
              {forecast.source === "met"
                ? t("plan.attr")
                : `${t("plan.attr.wapi")}${forecast.station ? ` ${forecast.station}` : ""}`}
            </p>
            {forecast.pastStation && (
              <p className="text-[11px] text-slate-500 dark:text-muted-foreground" data-testid="plan-past-attr">
                {t("plan.attr.past").replace("{station}", forecast.pastStation).replace("{km}", String(forecast.pastKm == null ? "?" : forecast.pastKm))}
              </p>
            )}
            {forecast.extDate && <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("plan.attr")}</p>}
          </div>
        ) : (
          <p className="text-sm text-slate-500 dark:text-muted-foreground">{t("plan.noForecast")}</p>
        )}
      </div>

      {/* saved plans */}
      <div className="space-y-2 pt-2">
        <p className="text-sm font-semibold text-slate-800 dark:text-foreground">{t("plan.myPlans")}</p>
        {plans.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("plan.noPlans")}</p>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card divide-y divide-slate-100 dark:divide-border">
            {plans.map((p) => {
              const past = p.date < today;
              return (
                <div key={p.id}>
                  <div className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-800 dark:text-foreground truncate first-letter:uppercase">{format(fromYmd(p.date), "PPP", { locale: dateLocale })}</p>
                      <p className="text-xs text-slate-500 dark:text-muted-foreground truncate">{past ? `${t("plan.past")} · ` : ""}{p.name}</p>
                    </div>
                    {!past && (
                      <Button type="button" variant="outline" className="h-8 px-2.5 text-xs gap-1" onClick={() => onOpen(p)}>
                        <FolderOpen className="w-3.5 h-3.5" />
                        {t("plan.open")}
                      </Button>
                    )}
                    {(past || p.date === today) && (
                      <Button type="button" variant="outline" className="h-8 px-2.5 text-xs gap-1" data-testid="plan-check-btn" onClick={() => toggleCheck(p.id)}>
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        {checkId === p.id ? t("plan.checkHide") : t("plan.check")}
                      </Button>
                    )}
                    <button type="button" onClick={() => onDelete(p.id)} aria-label={t("plan.delete")} className="p-2 -mr-1 text-slate-400 hover:text-rose-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {checkId === p.id && (checkCatches === null ? <p className="px-3 pb-2 text-xs text-slate-500">…</p> : <PlanCheck saved={p} catches={checkCatches} />)}
                </div>
              );
            })}
          </div>
        )}
        <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("plan.localNote")}</p>
      </div>
    </div>
  );
}
