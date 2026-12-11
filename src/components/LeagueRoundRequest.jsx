import React, { useEffect, useMemo, useState } from "react";
import { Loader2, Map as MapIcon, Plus, Send, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseSectorsConfig } from "@/lib/competitionSectors";
import RoundSetup from "@/components/RoundSetup";
import RoundBoxMapDialog from "@/components/RoundBoxMapDialog";
import RaceTimesFields, { EMPTY_TIMES, timesLine } from "@/components/RaceTimesFields";
import DatePicker from "@/components/DatePicker";
import { ApprovalFields, approvalPayload } from "@/components/ApprovalSettings";
import { parseRaceTimes, stringifyRaceTimes } from "@/lib/competitionLink";
import { parseBoxMap } from "@/lib/boxMap";
import { cleanScoring, groupsFromChosen, regroupError, sectorsOfGroups } from "@/lib/roundSetup";
import { MAX_ROUND_SECTORS, boxLabel, countsOf, daysBetween, localStart, offerError, offerSectors, offerText, periodText, pickedSectors, resizeBoxes, roundStart, schemeOf, takenCells } from "@/lib/leagueRound";

// v6.081 — the organizer of a league asks the owner of a registered water body for a round (how many competitors, which days). The owner
// answers with the sectors and boxes he has (see LeagueRoundAnswer.jsx); the organizer accepts the offer here and the competition is created
// in HIS name on that water (the water is rented outside the platform, by agreement between the two).
const SELECT_CLS = "h-10 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-input";

// v6.090 — the water body of the organizer himself goes the SAME way as somebody else's (the water, the days, the boxes of its scheme) but there
// is nobody to ask: the round is approved at once, the competition is created in the same step and no message / e-mail / push is sent to
// himself (the server sends a notice only to the OTHER side, see notifyLeagueRound). The owners of a water body who organize their own leagues
// are not limited: the same form, the same boxes, no waiting.
export function RoundRequestForm({ league, waterBodies, nextNo, onSent, userId, comps }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [f, setF] = useState({ wb: "", from: "", to: "", note: "" });
  const [picked, setPicked] = useState(() => new Set());
  const [own, setOwn] = useState(() => [{ name: "A", boxes: resizeBoxes([], 10) }]); // the sectors the organizer writes when the water has no scheme
  const [reservations, setReservations] = useState([]);
  const [busy, setBusy] = useState(false);
  const [scoring, setScoring] = useState("classic"); // v6.097 - the system of scoring of the competition
  const [groups, setGroups] = useState(null); // v6.097 - the grouping of the chosen boxes in sectors of the competition (null = as in the water)
  const [times, setTimes] = useState(EMPTY_TIMES); // v6.099 - the times of the race (settle / heavy / start / end) of the own competition
  const [appr, setAppr] = useState({ mode: "manual", text: "" }); // v6.101 - the approval of every registration (own water: set at once); v6.105 - on by default: the requests wait in the queue
  const [mapOpen, setMapOpen] = useState(false); // v6.097 - the map of the boxes (look and choose, nothing can be moved)
  const [oc, setOc] = useState({}); // v6.090 — what the organizer typed for the competition of his own water (title, fishing type, start, places); the rest is a default
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const w = waterBodies.find((x) => x.id === f.wb);
  const isOwn = !!w && !!userId && w.created_by_id === userId;
  const scheme = useMemo(() => schemeOf(w), [w]);
  const days = daysBetween(f.from, f.to || f.from);
  const taken = useMemo(() => takenCells(reservations, f.wb), [reservations, f.wb]);
  const isTaken = (sector, box) => days.some((d) => taken.has(`${d}|${boxLabel(sector, box)}`));

  // the reservations of the chosen water (only that a box is taken on a day is visible to others)
  useEffect(() => {
    let alive = true;
    setPicked(new Set());
    setReservations([]);
    if (!f.wb) return undefined;
    base44.entities.SectorReservation.list().then((rows) => { if (alive) setReservations(rows || []); }).catch(() => {});
    return () => { alive = false; };
  }, [f.wb]);

  // a box that became taken (other dates) is not kept
  useEffect(() => {
    setPicked((cur) => {
      const next = new Set([...cur].filter((k) => { const [sec, ...rest] = k.split("|"); return !isTaken(sec, rest.join("|")); }));
      return next.size === cur.size ? cur : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.from, f.to, taken]);

  const chosen = scheme.length > 0 ? pickedSectors(scheme, picked) : own.filter((s) => String(s.name || "").trim() && s.boxes.length > 0);
  const counts = countsOf(chosen);
  // v6.097 - a new choice of boxes starts the grouping again from the sectors of the water
  const chosenKey = offerText(chosen);
  useEffect(() => { setGroups(null); }, [chosenKey]);
  const finalSectors = groups ? sectorsOfGroups(groups) : chosen;
  const setupError = groups ? regroupError(chosen, finalSectors) : null;
  const hasMap = scheme.length > 0 && !!parseBoxMap(w && w.box_map);
  const toggle = (sector, box) => setPicked((cur) => { const next = new Set(cur); const k = `${sector}|${box}`; if (next.has(k)) next.delete(k); else next.add(k); return next; });
  const toggleSector = (s) => setPicked((cur) => {
    const free = s.boxes.filter((b) => !isTaken(s.name, b));
    const all = free.length > 0 && free.every((b) => cur.has(`${s.name}|${b}`));
    const next = new Set(cur);
    free.forEach((b) => (all ? next.delete(`${s.name}|${b}`) : next.add(`${s.name}|${b}`)));
    return next;
  });
  const patchOwn = (i, patch) => setOwn((list) => list.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const ownError = scheme.length === 0 && f.wb ? offerError(own) : null;
  const ready = !!w && days.length > 0 && counts.boxes > 0 && !ownError && !setupError;
  // v6.090 — the competition of an own water: defaults from the league, the days and the boxes; the organizer may change them
  const lastFishing = ((comps || []).find((c) => w && c.water_body_id === w.id && c.fishing_type) || {}).fishing_type || "";
  const own_ = {
    title: oc.title ?? `${league.name} — ${t("lg.roundNo")} ${nextNo}`,
    fishing: oc.fishing ?? lastFishing,
    start: oc.start ?? localStart(f.from),
    max: oc.max ?? String(counts.boxes || ""),
  };
  const ownReady = ready && own_.title.trim() && own_.fishing.trim() && own_.start && Number(own_.max) >= 1 && Number(own_.max) <= counts.boxes;

  // v6.090 — own water: the competition is created and the round is approved in one step (no request, no message to himself)
  async function sendOwn() {
    if (!w || !ready) { toast({ title: days.length === 0 && f.from ? t("lg.req.maxDays") : t("lg.req.boxesNeeded"), variant: "destructive" }); return; }
    if (!ownReady) { toast({ title: t("lg.req.fieldsNeeded"), variant: "destructive" }); return; }
    setBusy(true);
    let created = null;
    try {
      created = await base44.entities.Competition.create({
        water_body_id: w.id,
        water_body_name: w.name || "",
        title: own_.title.trim(),
        fishing_type: own_.fishing.trim(),
        max_participants: Math.round(Number(own_.max)),
        max_reserves: 5,
        date: new Date(own_.start).toISOString(),
        sectors_config: offerText(finalSectors),
        race_times: stringifyRaceTimes(times),
        ...approvalPayload(appr.mode, appr.text, true),
        rounds_count: 1,
        visible_all: true,
        live_all: false,
        scoring_system: cleanScoring(scoring),
        status: "open",
        league_id: league.id,
        league_round: String(nextNo),
      });
      await base44.entities.LeagueRound.create({
        league_id: league.id, round_no: nextNo, water_body_id: w.id, water_body_name: w.name || "", status: "accepted", competition_id: created.id,
        expected_participants: String(Math.round(Number(own_.max))), date_from: f.from, date_to: f.to || f.from, offer_sectors: offerText(chosen), request_note: f.note.trim(),
      });
      toast({ title: t("lg.req.createdOk") });
      setF({ wb: "", from: "", to: "", note: "" });
      setScoring("classic");
      setTimes(EMPTY_TIMES);
      setAppr({ mode: "manual", text: "" });
      setOc({});
      if (onSent) await onSent();
    } catch (e) {
      if (created && created.id) { try { await base44.entities.Competition.delete(created.id); } catch { /* the organizer removes it from his list */ } }
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (isOwn) { await sendOwn(); return; }
    if (!w || !ready) { toast({ title: days.length === 0 && f.from ? t("lg.req.maxDays") : t("lg.req.boxesNeeded"), variant: "destructive" }); return; }
    setBusy(true);
    try {
      await base44.entities.LeagueRound.create({
        league_id: league.id, round_no: nextNo, water_body_id: w.id, water_body_name: w.name || "", status: "invited",
        request_sectors: offerText(chosen), date_from: f.from, date_to: f.to || f.from, request_note: f.note.trim(),
        comp_scoring: cleanScoring(scoring), ...(groups ? { comp_sectors: offerText(finalSectors) } : {}), ...(stringifyRaceTimes(times) ? { comp_times: stringifyRaceTimes(times) } : {}),
      });
      toast({ title: t("lg.req.sent") });
      setF({ wb: "", from: "", to: "", note: "" });
      setScoring("classic");
      setTimes(EMPTY_TIMES);
      if (onSent) await onSent();
    } catch (e) {
      toast({ title: t("lg.error"), description: /already reserved/i.test(e.message || "") ? t("lg.req.boxTaken") : e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-100 dark:border-border p-2.5" data-testid="round-request-form">
      <p className="text-xs font-bold text-slate-700 dark:text-foreground">{isOwn ? t("lg.own.title") : t("lg.req.title")}</p>
      <select className={SELECT_CLS} value={f.wb} onChange={(e) => { set({ wb: e.target.value }); setOc({}); }} data-testid="league-pick-wb">
        <option value="">{t("lg.pickWb")}</option>
        {waterBodies.map((x) => <option key={x.id} value={x.id}>{x.name}{userId && x.created_by_id === userId ? ` · ${t("lg.own.mine")}` : ""}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.dateFrom")}</label>
          <DatePicker value={f.from} onChange={(v) => set({ from: v, to: f.to && f.to < v ? v : f.to })} className="min-h-[40px]" testId="request-from" />
        </div>
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.dateTo")}</label>
          <DatePicker min={f.from || undefined} value={f.to} onChange={(v) => set({ to: v })} className="min-h-[40px]" testId="request-to" />
        </div>
      </div>
      {f.from && days.length === 0 && <p className="text-[11px] text-amber-700 dark:text-amber-400" data-testid="request-days-bad">{t("lg.req.maxDays")}</p>}
      {w && (
        <div className="space-y-1.5" data-testid="request-boxes">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-slate-500">{t("lg.req.pickBoxes")}</p>
            {hasMap && (
              <button type="button" onClick={() => setMapOpen(true)} className="inline-flex items-center gap-1 text-[11px] text-cyan-700 underline" data-testid="request-open-map">
                <MapIcon className="w-3.5 h-3.5" />{t("rr.map.open")}
              </button>
            )}
          </div>
          {scheme.length > 0 ? scheme.map((s) => (
            <div key={s.name} className="space-y-1" data-testid="request-sector">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-foreground">{s.name}</span>
                <button type="button" onClick={() => toggleSector(s)} className="text-[11px] text-cyan-700 underline" data-testid="request-sector-all">{t("lg.req.all")}</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {s.boxes.map((b) => {
                  const busyBox = isTaken(s.name, b);
                  const on = picked.has(`${s.name}|${b}`);
                  return (
                    <button
                      key={b}
                      type="button"
                      disabled={busyBox}
                      onClick={() => toggle(s.name, b)}
                      title={busyBox ? t("lg.req.taken") : undefined}
                      className={`min-w-[2.5rem] h-9 px-2 rounded-md border text-xs ${busyBox ? "bg-slate-100 text-slate-400 line-through cursor-not-allowed dark:bg-accent" : on ? "bg-cyan-600 text-white border-cyan-600" : "bg-white dark:bg-card border-slate-200 dark:border-border text-slate-700 dark:text-foreground"}`}
                      data-testid="request-box"
                      data-box={`${s.name}|${b}`}
                    >
                      {b}
                    </button>
                  );
                })}
              </div>
            </div>
          )) : (
            <div className="space-y-1.5">
              <p className="text-[11px] text-amber-700 dark:text-amber-400" data-testid="request-no-scheme">{t("lg.req.noScheme")}</p>
              {own.map((s, i) => (
                <div key={i} className="flex items-center gap-2" data-testid="request-own-sector">
                  <Input value={s.name} maxLength={40} onChange={(e) => patchOwn(i, { name: e.target.value })} placeholder={t("lg.ans.sectorName")} className="min-h-[38px] flex-1 min-w-0" data-testid="request-own-name" />
                  <label className="flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                    {t("lg.ans.boxes")}
                    <Input type="number" min="0" max="600" value={s.boxes.length} onChange={(e) => patchOwn(i, { boxes: resizeBoxes(s.boxes, e.target.value) })} className="min-h-[38px] w-20" data-testid="request-own-boxes" />
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => setOwn((list) => list.filter((_s, k) => k !== i))} className="shrink-0" aria-label={t("lg.req.cancel")}><X className="w-4 h-4" /></Button>
                </div>
              ))}
              <Button size="sm" variant="outline" onClick={() => setOwn((list) => (list.length >= MAX_ROUND_SECTORS ? list : [...list, { name: String.fromCharCode(65 + (list.length % 26)) + (list.length >= 26 ? String(Math.floor(list.length / 26)) : ""), boxes: resizeBoxes([], 10) }]))} className="min-h-[34px] text-xs" data-testid="request-own-add"><Plus className="w-3.5 h-3.5 mr-1" /> {t("lg.ans.addSector")}</Button>
              {ownError && <p className="text-[11px] text-red-500">{t(ownError)}</p>}
            </div>
          )}
          <p className="text-[11px] text-slate-500" data-testid="request-selected">{t("lg.req.selected").replace("{boxes}", String(counts.boxes)).replace("{sectors}", String(counts.sectors))}</p>
          {counts.boxes > 0 && <RoundSetup chosen={chosen} scoring={scoring} onScoring={setScoring} groups={groups} onGroups={setGroups} />}
        </div>
      )}
      {mapOpen && hasMap && (
        <RoundBoxMapDialog open onClose={() => setMapOpen(false)} water={w} scheme={scheme} picked={picked} isTaken={isTaken} onToggle={toggle} />
      )}
      {isOwn && (
        <div className="space-y-2" data-testid="own-competition">
          <Input value={own_.title} onChange={(e) => setOc((x) => ({ ...x, title: e.target.value }))} className="min-h-[40px]" aria-label={t("lg.req.compTitle")} placeholder={t("lg.req.compTitle")} data-testid="own-title" />
          <Input value={own_.fishing} onChange={(e) => setOc((x) => ({ ...x, fishing: e.target.value }))} className="min-h-[40px]" aria-label={t("lg.req.fishingType")} placeholder={t("lg.req.fishingType")} data-testid="own-fishing" />
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <div>
              <label className="text-[11px] text-slate-500">{t("lg.req.compDate")}</label>
              <DatePicker withTime required value={own_.start} onChange={(v) => setOc((x) => ({ ...x, start: v }))} className="min-h-[40px]" testId="own-start" />
            </div>
            <div>
              <label className="text-[11px] text-slate-500">{t("lg.req.maxP")}</label>
              <Input type="number" min="1" max={counts.boxes || undefined} value={own_.max} onChange={(e) => setOc((x) => ({ ...x, max: e.target.value }))} className="min-h-[40px]" data-testid="own-max" />
            </div>
          </div>
        </div>
      )}
      {w && <RaceTimesFields value={times} onChange={setTimes} />}
      {isOwn && <ApprovalFields mode={appr.mode} text={appr.text} onMode={(mode) => setAppr((x) => ({ ...x, mode }))} onText={(text) => setAppr((x) => ({ ...x, text }))} />}
      <Input value={f.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} placeholder={t("lg.req.note")} className="min-h-[40px]" data-testid="request-note" />
      <Button onClick={send} disabled={busy || !ready || (isOwn && !ownReady)} variant="outline" className="min-h-[40px]" data-testid="league-invite">
        {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : isOwn ? <Plus className="w-4 h-4 mr-1" /> : <Send className="w-4 h-4 mr-1" />} {isOwn ? t("lg.own.add") : t("lg.req.send")}
      </Button>
      <p className="text-[11px] text-slate-400" data-testid={isOwn ? "own-hint" : "request-hint"}>{isOwn ? t("lg.own.hint") : t("lg.req.hintBoxes")}</p>
    </div>
  );
}

// the summary of a round in the list of the organizer: what was asked, what the owner offered
export function RoundSummary({ r }) {
  const { t } = useLanguage();
  if (!r.expected_participants && !r.offer_sectors && !r.request_sectors) return null;
  const asked = periodText(r.date_from, r.date_to);
  const counts = countsOf(offerSectors(r.offer_sectors));
  const offerFrom = r.offer_date_from || r.date_from;
  const offerTo = r.offer_date_to || (r.offer_date_from ? r.offer_date_from : r.date_to);
  return (
    <div className="text-[11px] text-slate-500 space-y-0.5" data-testid="round-summary">
      {r.request_sectors
        ? <p>{t("lg.req.boxesAsked").replace("{boxes}", String(countsOf(offerSectors(r.request_sectors)).boxes)).replace("{sectors}", String(countsOf(offerSectors(r.request_sectors)).sectors)).replace("{period}", asked)}</p>
        : r.expected_participants && <p>{t("lg.req.asked").replace("{n}", String(r.expected_participants)).replace("{period}", asked)}</p>}
      {counts.boxes > 0 && <p className="text-emerald-700 dark:text-emerald-400">{t("lg.req.offer").replace("{boxes}", String(counts.boxes)).replace("{sectors}", String(counts.sectors)).replace("{period}", periodText(offerFrom, offerTo))}</p>}
      {r.comp_times && timesLine(r.comp_times, t) && <p data-testid="round-times-summary">{t("ct.title")}: {timesLine(r.comp_times, t)}</p>}
      {(r.comp_scoring || r.comp_sectors) && (
        <p data-testid="round-setup-summary">
          {r.comp_scoring ? t("rr.sum.scoring").replace("{system}", t(`sc.${cleanScoring(r.comp_scoring)}`)) : ""}
          {r.comp_scoring && r.comp_sectors ? " · " : ""}
          {r.comp_sectors ? t("rr.sum.groups").replace("{sectors}", offerSectors(r.comp_sectors).map((x) => `${x.name} (${x.boxes.join(", ")})`).join("; ")) : ""}
        </p>
      )}
      {r.owner_note && <p>{t("lg.req.ownerNote").replace("{note}", r.owner_note)}</p>}
    </div>
  );
}

// the organizer accepts the offer: the competition is created in his name on the water body with the offered sectors and boxes
export function AcceptOffer({ league, round, comps, onDone, onCancel }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const sectors = parseSectorsConfig(round.offer_sectors);
  const counts = countsOf(sectors);
  const expected = Number(round.expected_participants) || 0;
  const [f, setF] = useState({
    title: `${league.name} — ${t("lg.roundNo")} ${round.round_no}`,
    fishing: ((comps || []).find((c) => c.water_body_id === round.water_body_id && c.fishing_type) || {}).fishing_type || "",
    date: localStart(roundStart(round)),
    max: String(Math.min(expected || counts.boxes, counts.boxes) || ""),
  });
  const [busy, setBusy] = useState(false);
  // v6.097 - the scoring and the grouping the organizer chose with the request (he may still change them here)
  const [appr, setAppr] = useState({ mode: "manual", text: "" }); // v6.101 - the approval of every registration; v6.105 - on by default
  const [times, setTimes] = useState(() => ({ ...EMPTY_TIMES, ...(parseRaceTimes(round.comp_times) || {}) })); // v6.099 - prefilled with the times the organizer asked for with the request
  const [scoring, setScoring] = useState(cleanScoring(round.comp_scoring));
  const [groups, setGroups] = useState(() => { const g = parseSectorsConfig(round.comp_sectors); return g.length > 0 ? groupsFromChosen(g) : null; });
  const finalSectors = groups ? sectorsOfGroups(groups) : sectors;
  const setupError = groups ? regroupError(sectors, finalSectors) : null;
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const ready = f.title.trim() && f.fishing.trim() && f.date && Number(f.max) >= 1 && !setupError;

  async function accept() {
    if (!ready) { toast({ title: t("lg.req.fieldsNeeded"), variant: "destructive" }); return; }
    setBusy(true);
    let created = null;
    try {
      created = await base44.entities.Competition.create({
        water_body_id: round.water_body_id,
        water_body_name: round.water_body_name || "",
        title: f.title.trim(),
        fishing_type: f.fishing.trim(),
        max_participants: Math.round(Number(f.max)),
        max_reserves: 5,
        date: new Date(f.date).toISOString(),
        sectors_config: offerText(finalSectors),
        race_times: stringifyRaceTimes(times),
        ...approvalPayload(appr.mode, appr.text, true),
        rounds_count: 1,
        visible_all: true,
        live_all: false,
        scoring_system: cleanScoring(scoring),
        status: "open",
        league_id: league.id,
        league_round: String(round.round_no || ""),
      });
      await base44.entities.LeagueRound.update(round.id, { status: "accepted", competition_id: created.id });
      toast({ title: t("lg.req.createdOk") });
      if (onDone) await onDone();
    } catch (e) {
      if (created && created.id) { try { await base44.entities.Competition.delete(created.id); } catch { /* the organizer removes it from his list */ } }
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-emerald-200 dark:border-emerald-900/40 p-2.5 w-full" data-testid="accept-offer-form">
      <p className="text-xs font-bold text-slate-700 dark:text-foreground">{t("lg.req.createTitle")}</p>
      <Input value={f.title} onChange={(e) => set({ title: e.target.value })} className="min-h-[40px]" aria-label={t("lg.req.compTitle")} placeholder={t("lg.req.compTitle")} data-testid="accept-title" />
      <Input value={f.fishing} onChange={(e) => set({ fishing: e.target.value })} className="min-h-[40px]" aria-label={t("lg.req.fishingType")} placeholder={t("lg.req.fishingType")} data-testid="accept-fishing" />
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.compDate")}</label>
          <DatePicker withTime required value={f.date} onChange={(v) => set({ date: v })} className="min-h-[40px]" testId="accept-date" />
        </div>
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.maxP")}</label>
          <Input type="number" min="1" max={counts.boxes || undefined} value={f.max} onChange={(e) => set({ max: e.target.value })} className="min-h-[40px]" data-testid="accept-max" />
        </div>
      </div>
      <RaceTimesFields value={times} onChange={setTimes} />
      <RoundSetup chosen={sectors} scoring={scoring} onScoring={setScoring} groups={groups} onGroups={setGroups} />
      <ApprovalFields mode={appr.mode} text={appr.text} onMode={(mode) => setAppr((x) => ({ ...x, mode }))} onText={(text) => setAppr((x) => ({ ...x, text }))} />
      <div className="flex gap-2">
        <Button size="sm" onClick={accept} disabled={busy || !ready} className="bg-emerald-600 hover:bg-emerald-700 min-h-[36px]" data-testid="accept-create">
          {busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {t("lg.req.create")}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} className="min-h-[36px]" data-testid="accept-cancel">{t("lg.req.cancel")}</Button>
      </div>
    </div>
  );
}
