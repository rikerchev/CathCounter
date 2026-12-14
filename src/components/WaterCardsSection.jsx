import { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import DialogSaveBar from "@/components/DialogSaveBar";
import { fmtDay, seasonYears, schedulePeriodsIn } from "@/lib/cards";

// v6.125 — the user's side of the subscription cards of a water: the kinds the owner offers (ask for one), and the user's own cards with their
// state. The card is paid to the owner directly (terms, section 16) and works after the owner has approved it: Monday to Friday, no limit in
// the working hours; a box is reserved with it free of charge (the reservation dialog offers it).
export default function WaterCardsSection({ wb, types, myCards, user, onChanged, periods = [] }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [askFor, setAskFor] = useState(null);
  const [holder, setHolder] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [year, setYear] = useState(seasonYears()[0]);
  const today = new Date().toISOString().slice(0, 10);
  const kinds = (types || []).filter((ty) => String(ty.water_body_id) === String(wb.id) && (ty.status || "active") === "active");
  const mine = (myCards || []).filter((c) => String(c.water_body_id) === String(wb.id));
  if (kinds.length === 0 && mine.length === 0) return null;
  // a season card is asked for a year: it is "had" only for the years that are taken; a card of days while it is valid
  const has = (ty) => (ty.season
    ? seasonYears().every((y) => yearTaken(ty, y))
    : mine.some((c) => c.card_type_id === ty.id && (c.status === "requested" || (c.status === "active" && String(c.valid_to) >= today))));
  const yearTaken = (ty, y) => mine.some((c) => c.card_type_id === ty.id && Number(c.season_year) === y && (c.status === "requested" || c.status === "active"));

  function open(ty) {
    setAskFor(ty);
    setYear(seasonYears().find((y) => !yearTaken(ty, y)) ?? seasonYears()[0]);
    setHolder(String(user?.full_name || ""));
    setNote("");
  }

  async function send() {
    if (!askFor) return;
    if (!holder.trim()) {
      toast({ title: t("cd.error"), description: t("cd.holderRequired"), variant: "destructive" });
      return;
    }
    setSending(true);
    try {
      await base44.entities.ReservationCard.create({ card_type_id: askFor.id, holder_name: holder.trim(), note: note.trim(), ...(askFor.season ? { season_year: year } : {}) });
      toast({ title: t("cd.sent") });
      setAskFor(null);
      if (onChanged) await onChanged();
    } catch (e) {
      const code = e?.data?.error || e?.message || "";
      const text = code === "cards_not_ready" ? t("cd.notReady") : /already have/i.test(code) ? t("cd.dup") : String(code);
      toast({ title: t("cd.error"), description: text, variant: "destructive" });
    } finally {
      setSending(false);
    }
  }

  async function withdraw(c) {
    try {
      await base44.entities.ReservationCard.update(c.id, { status: "cancelled" });
      if (onChanged) await onChanged();
    } catch (e) {
      toast({ title: t("cd.error"), description: String(e?.message || ""), variant: "destructive" });
    }
  }

  return (
    <div className="rounded-xl border border-cyan-200 dark:border-cyan-800 bg-cyan-50/60 dark:bg-cyan-900/10 p-3 space-y-2" data-testid={`cards-section-${wb.id}`}>
      <p className="text-sm font-semibold text-cyan-800 dark:text-cyan-300">{t("cd.title")}</p>
      {kinds.length > 0 && <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("cd.askInfo")}</p>}
      {kinds.map((ty) => (
        <div key={ty.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid={`offer-${ty.id}`}>
          <div className="min-w-0">
            <p className="font-medium break-words">{ty.name} <span className="font-normal text-slate-500">· {Number(ty.price)} € · {ty.season ? t("cd.termSeason") : t("cd.days").replace("{n}", String(ty.valid_days))}</span></p>
            {ty.description && <p className="text-xs text-slate-500 break-words">{ty.description}</p>}
          </div>
          {user && (
            <Button type="button" size="sm" variant="outline" disabled={has(ty)} onClick={() => open(ty)} data-testid={`ask-${ty.id}`}>{t("cd.buy")}</Button>
          )}
        </div>
      ))}
      {mine.length > 0 && (
        <div className="pt-1 space-y-1" data-testid="my-cards">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{t("cd.myCards")}</p>
          {mine.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="break-words">
                {c.card_type_name}{c.season_year ? ` ${c.season_year}` : ""} · <span className={c.status === "active" ? "text-emerald-700 font-medium" : c.status === "requested" ? "text-amber-700 font-medium" : "text-slate-500"}>{t("cd.status." + c.status)}</span>
                {c.status === "active" && ` · ${fmtDay(c.valid_from)} – ${fmtDay(c.valid_to)}`}
              </span>
              {c.status === "requested" && <button type="button" onClick={() => withdraw(c)} className="text-red-600 underline">{t("cd.withdraw")}</button>}
            </div>
          ))}
        </div>
      )}
      <Dialog open={!!askFor} onOpenChange={(o) => !o && setAskFor(null)}>
        <DialogContent>
          <DialogSaveBar title={<>{t("cd.buy")} — {askFor?.name}</>} onSave={send} onCancel={() => setAskFor(null)} saving={sending} saveLabel={t("cd.send")} />
          {askFor && (
            <div className="space-y-3">
              <p className="text-sm">{askFor.name} · {Number(askFor.price)} € · {askFor.season ? t("cd.termSeason") : t("cd.days").replace("{n}", String(askFor.valid_days))}</p>
              <p className="text-xs text-slate-500">{t("cd.askInfo")}</p>
              {/* v6.126 - a season card: the calendar year, and whether the water has published its schedule for that year */}
              {askFor.season && (
                <div className="space-y-1.5" data-testid="season-pick">
                  <Label>{t("cd.pickYear")}</Label>
                  <div className="flex gap-1.5">
                    {seasonYears().map((y) => (
                      <button key={y} type="button" disabled={yearTaken(askFor, y)} onClick={() => setYear(y)} data-testid={`year-${y}`} className={`px-3 py-1 rounded-full border text-sm disabled:opacity-40 ${year === y ? "bg-cyan-600 text-white border-cyan-600" : "border-slate-300"}`}>{y}</button>
                    ))}
                  </div>
                  <p className={`text-xs ${schedulePeriodsIn(periods, year) > 0 ? "text-emerald-700" : "text-amber-700"}`} data-testid="season-schedule">
                    {schedulePeriodsIn(periods, year) > 0 ? t("cd.scheduleOk").replace("{year}", String(year)).replace("{n}", String(schedulePeriodsIn(periods, year))) : t("cd.scheduleNone").replace("{year}", String(year))}
                  </p>
                </div>
              )}
              <p className="text-xs text-slate-500">{t("cd.scheduleRule")}</p>
              {wb.iban && <p className="text-xs break-all">{t("pp.iban")}: <span className="font-mono">{wb.iban}</span></p>}
              <div className="space-y-1">
                <Label>{t("cd.holderName")} *</Label>
                <Input value={holder} onChange={(e) => setHolder(e.target.value)} maxLength={120} data-testid="card-holder" />
              </div>
              <div className="space-y-1">
                <Label>{t("cd.note")}</Label>
                <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} data-testid="card-note" />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
