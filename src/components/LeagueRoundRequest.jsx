import React, { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseSectorsConfig } from "@/lib/competitionSectors";
import { MAX_ROUND_PARTICIPANTS, countsOf, localStart, offerSectors, offerText, periodText, roundStart } from "@/lib/leagueRound";

// v6.081 — the organizer of a league asks the owner of a registered water body for a round (how many competitors, which days). The owner
// answers with the sectors and boxes he has (see LeagueRoundAnswer.jsx); the organizer accepts the offer here and the competition is created
// in HIS name on that water (the water is rented outside the platform, by agreement between the two).
const SELECT_CLS = "h-10 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-border";

export function RoundRequestForm({ league, waterBodies, nextNo, onSent }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [f, setF] = useState({ wb: "", n: "", from: "", to: "", note: "" });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const ready = !!f.wb && Number(f.n) >= 1 && !!f.from && (!f.to || f.to >= f.from);

  async function send() {
    const w = waterBodies.find((x) => x.id === f.wb);
    if (!w || !ready) { toast({ title: t("lg.req.needed"), variant: "destructive" }); return; }
    setBusy(true);
    try {
      await base44.entities.LeagueRound.create({
        league_id: league.id, round_no: nextNo, water_body_id: w.id, water_body_name: w.name || "", status: "invited",
        expected_participants: String(Math.min(MAX_ROUND_PARTICIPANTS, Math.round(Number(f.n)))), date_from: f.from, date_to: f.to || f.from, request_note: f.note.trim(),
      });
      toast({ title: t("lg.req.sent") });
      setF({ wb: "", n: "", from: "", to: "", note: "" });
      if (onSent) await onSent();
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-100 dark:border-border p-2.5" data-testid="round-request-form">
      <p className="text-xs font-bold text-slate-700 dark:text-foreground">{t("lg.req.title")}</p>
      <select className={SELECT_CLS} value={f.wb} onChange={(e) => set({ wb: e.target.value })} data-testid="league-pick-wb">
        <option value="">{t("lg.pickWb")}</option>
        {waterBodies.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.participants")}</label>
          <Input type="number" min="1" max={MAX_ROUND_PARTICIPANTS} value={f.n} onChange={(e) => set({ n: e.target.value })} className="min-h-[40px]" data-testid="request-n" />
        </div>
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.dateFrom")}</label>
          <Input type="date" value={f.from} onChange={(e) => set({ from: e.target.value, to: f.to && f.to < e.target.value ? e.target.value : f.to })} className="min-h-[40px] px-1.5" data-testid="request-from" />
        </div>
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.dateTo")}</label>
          <Input type="date" min={f.from || undefined} value={f.to} onChange={(e) => set({ to: e.target.value })} className="min-h-[40px] px-1.5" data-testid="request-to" />
        </div>
      </div>
      <Input value={f.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} placeholder={t("lg.req.note")} className="min-h-[40px]" data-testid="request-note" />
      <Button onClick={send} disabled={busy || !ready} variant="outline" className="min-h-[40px]" data-testid="league-invite">
        {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Send className="w-4 h-4 mr-1" />} {t("lg.req.send")}
      </Button>
      <p className="text-[11px] text-slate-400">{t("lg.req.hint")}</p>
    </div>
  );
}

// the summary of a round in the list of the organizer: what was asked, what the owner offered
export function RoundSummary({ r }) {
  const { t } = useLanguage();
  if (!r.expected_participants && !r.offer_sectors) return null;
  const asked = periodText(r.date_from, r.date_to);
  const counts = countsOf(offerSectors(r.offer_sectors));
  const offerFrom = r.offer_date_from || r.date_from;
  const offerTo = r.offer_date_to || (r.offer_date_from ? r.offer_date_from : r.date_to);
  return (
    <div className="text-[11px] text-slate-500 space-y-0.5" data-testid="round-summary">
      {r.expected_participants && <p>{t("lg.req.asked").replace("{n}", String(r.expected_participants)).replace("{period}", asked)}</p>}
      {counts.boxes > 0 && <p className="text-emerald-700 dark:text-emerald-400">{t("lg.req.offer").replace("{boxes}", String(counts.boxes)).replace("{sectors}", String(counts.sectors)).replace("{period}", periodText(offerFrom, offerTo))}</p>}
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
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const ready = f.title.trim() && f.fishing.trim() && f.date && Number(f.max) >= 1;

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
        sectors_config: offerText(sectors),
        rounds_count: 1,
        visible_all: true,
        live_all: false,
        scoring_system: "classic",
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
          <Input type="datetime-local" value={f.date} onChange={(e) => set({ date: e.target.value })} className="min-h-[40px] px-1.5" data-testid="accept-date" />
        </div>
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.req.maxP")}</label>
          <Input type="number" min="1" max={counts.boxes || undefined} value={f.max} onChange={(e) => set({ max: e.target.value })} className="min-h-[40px]" data-testid="accept-max" />
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={accept} disabled={busy || !ready} className="bg-emerald-600 hover:bg-emerald-700 min-h-[36px]" data-testid="accept-create">
          {busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {t("lg.req.create")}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} className="min-h-[36px]" data-testid="accept-cancel">{t("lg.req.cancel")}</Button>
      </div>
    </div>
  );
}
