import React, { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import DatePicker from "@/components/DatePicker";
import { timesLine } from "@/components/RaceTimesFields";
import { MAX_ROUND_SECTORS, countsOf, defaultOfferSectors, offerError, offerSectors, offerText, periodText, resizeBoxes } from "@/lib/leagueRound";

// v6.081 — the owner of a water body answers the request of a league: the sectors and boxes he has for the round, another date if the asked
// one does not suit (the organizer decides), a note; or he declines. The organizer is told in the app (+ push) and by e-mail.
function FreeAnswer({ rec, league, comps, onDone }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [sectors, setSectors] = useState(() => defaultOfferSectors(comps, rec.water_body_id));
  const [from, setFrom] = useState(rec.date_from || "");
  const [to, setTo] = useState(rec.date_to || rec.date_from || "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const counts = countsOf(sectors);
  const expected = Number(rec.expected_participants) || 0;

  const patchSector = (i, patch) => setSectors((list) => list.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const removeSector = (i) => setSectors((list) => list.filter((_s, k) => k !== i));
  const addSector = () => setSectors((list) => (list.length >= MAX_ROUND_SECTORS ? list : [...list, { name: String.fromCharCode(65 + (list.length % 26)) + (list.length >= 26 ? String(Math.floor(list.length / 26)) : ""), boxes: resizeBoxes([], 10) }]));

  async function send(confirm) {
    if (confirm) {
      const err = offerError(sectors);
      if (err) { toast({ title: t(err), variant: "destructive" }); return; }
      if (!from || (to && to < from)) { toast({ title: t("lg.ans.datesBad"), variant: "destructive" }); return; }
    }
    setBusy(true);
    try {
      if (confirm) {
        await base44.entities.LeagueRound.update(rec.id, { status: "offered", offer_sectors: offerText(sectors), offer_date_from: from, offer_date_to: to || from, owner_note: note.trim() });
      } else {
        await base44.entities.LeagueRound.update(rec.id, { status: "declined", owner_note: note.trim() });
      }
      toast({ title: t("lg.ans.sent") });
      if (onDone) await onDone();
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2" data-testid="round-answer-form">
      <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="round-asked">
        {t("lg.req.asked").replace("{n}", String(expected)).replace("{period}", periodText(rec.date_from, rec.date_to))}
        {rec.request_note ? ` · “${rec.request_note}”` : ""}
      </p>
      <p className="text-[11px] font-bold text-slate-500">{t("lg.ans.sectors")}</p>
      {sectors.map((s, i) => (
        <div key={i} className="flex items-center gap-2" data-testid="answer-sector">
          <Input value={s.name} maxLength={40} onChange={(e) => patchSector(i, { name: e.target.value })} placeholder={t("lg.ans.sectorName")} className="min-h-[38px] flex-1 min-w-0" data-testid="answer-sector-name" />
          <label className="flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
            {t("lg.ans.boxes")}
            <Input type="number" min="0" max="600" value={s.boxes.length} onChange={(e) => patchSector(i, { boxes: resizeBoxes(s.boxes, e.target.value) })} className="min-h-[38px] w-20" data-testid="answer-sector-boxes" />
          </label>
          <Button size="sm" variant="ghost" onClick={() => removeSector(i)} className="shrink-0" aria-label={t("lg.req.cancel")} data-testid="answer-sector-remove"><X className="w-4 h-4" /></Button>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="outline" onClick={addSector} className="min-h-[34px] text-xs" data-testid="answer-sector-add"><Plus className="w-3.5 h-3.5 mr-1" /> {t("lg.ans.addSector")}</Button>
        <p className="text-[11px] text-slate-500" data-testid="answer-total">{t("lg.ans.total").replace("{boxes}", String(counts.boxes)).replace("{sectors}", String(counts.sectors))}</p>
      </div>
      {expected > 0 && counts.boxes < expected && <p className="text-[11px] text-amber-700 dark:text-amber-400" data-testid="answer-few">{t("lg.ans.few")}</p>}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.ans.dateFrom")}</label>
          <DatePicker value={from} onChange={(v) => { setFrom(v); if (to && to < v) setTo(v); }} className="min-h-[38px]" testId="answer-from" />
        </div>
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.ans.dateTo")}</label>
          <DatePicker min={from || undefined} value={to} onChange={(v) => setTo(v)} className="min-h-[38px]" testId="answer-to" />
        </div>
      </div>
      <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t("lg.ans.note")} className="min-h-[38px]" data-testid="answer-note" />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => send(true)} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 min-h-[36px]" data-testid="answer-confirm">
          {busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {t("lg.ans.confirm")}
        </Button>
        <Button size="sm" variant="outline" onClick={() => send(false)} disabled={busy} className="min-h-[36px]" data-testid="answer-decline">{t("lg.inv.decline")}</Button>
      </div>
    </div>
  );
}

// v6.084 — a request in which the organizer HOLDS boxes (he chose them from the scheme of the water, they are taken as reservations at once): the owner only
// confirms the places and the date, suggests another date (the boxes move there if they are free) or declines. He does not write the boxes.
function HeldAnswer({ rec, onDone }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const sectors = offerSectors(rec.request_sectors);
  const counts = countsOf(sectors);
  const [from, setFrom] = useState(rec.date_from || "");
  const [to, setTo] = useState(rec.date_to || rec.date_from || "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(confirm) {
    if (confirm && (!from || (to && to < from))) { toast({ title: t("lg.ans.datesBad"), variant: "destructive" }); return; }
    setBusy(true);
    try {
      if (confirm) await base44.entities.LeagueRound.update(rec.id, { status: "offered", offer_date_from: from, offer_date_to: to || from, owner_note: note.trim() });
      else await base44.entities.LeagueRound.update(rec.id, { status: "declined", owner_note: note.trim() });
      toast({ title: t("lg.ans.sent") });
      if (onDone) await onDone();
    } catch (e) {
      toast({ title: t("lg.error"), description: /already reserved/i.test(e.message || "") ? t("lg.req.boxTaken") : e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2" data-testid="round-answer-held">
      <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="round-asked">
        {t("lg.req.boxesAsked").replace("{boxes}", String(counts.boxes)).replace("{sectors}", String(counts.sectors)).replace("{period}", periodText(rec.date_from, rec.date_to))}
        {rec.request_note ? ` · “${rec.request_note}”` : ""}
      </p>
      {rec.comp_times && timesLine(rec.comp_times, t) && (
        <p className="text-xs text-slate-700 dark:text-foreground" data-testid="held-times"><span className="font-semibold">{t("ct.title")}:</span> {timesLine(rec.comp_times, t)}</p>
      )}
      <p className="text-[11px] font-bold text-slate-500">{t("lg.ans.boxesHeld")}</p>
      <div className="space-y-1" data-testid="held-boxes">
        {sectors.map((s) => (
          <p key={s.name} className="text-xs text-slate-700 dark:text-foreground" data-testid="held-sector"><span className="font-semibold">{s.name}:</span> {s.boxes.join(", ")}</p>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">{t("lg.ans.confirmHint")}</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.ans.dateFrom")}</label>
          <DatePicker value={from} onChange={(v) => { setFrom(v); if (to && to < v) setTo(v); }} className="min-h-[38px]" testId="answer-from" />
        </div>
        <div>
          <label className="text-[11px] text-slate-500">{t("lg.ans.dateTo")}</label>
          <DatePicker min={from || undefined} value={to} onChange={(v) => setTo(v)} className="min-h-[38px]" testId="answer-to" />
        </div>
      </div>
      <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t("lg.ans.note")} className="min-h-[38px]" data-testid="answer-note" />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => send(true)} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 min-h-[36px]" data-testid="answer-confirm">
          {busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {t("lg.ans.confirm")}
        </Button>
        <Button size="sm" variant="outline" onClick={() => send(false)} disabled={busy} className="min-h-[36px]" data-testid="answer-decline">{t("lg.inv.decline")}</Button>
      </div>
    </div>
  );
}

export default function LeagueRoundAnswer(props) {
  return props.rec.request_sectors ? <HeldAnswer rec={props.rec} onDone={props.onDone} /> : <FreeAnswer {...props} />;
}
