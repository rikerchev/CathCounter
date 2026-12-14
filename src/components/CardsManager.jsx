import { useState, useEffect, useCallback } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CARD_DAYS_MAX, CARD_DAYS_QUICK, fmtDay } from "@/lib/cards";

// v6.125 — the owner of a water: the kinds of subscription cards (name, price, days of validity) and the cards that users asked for.
// The platform takes no money (terms, section 16): the holder pays the owner directly; the owner approves (and marks "paid") here.
const STATUS_ORDER = { requested: 0, active: 1, rejected: 2, cancelled: 3 };

export default function CardsManager({ wb, onClose }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [types, setTypes] = useState([]);
  const [cards, setCards] = useState([]);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", price: "", days: "30", description: "", season: false });

  const load = useCallback(async () => {
    if (!wb) return;
    try {
      const [ty, cs] = await Promise.all([
        base44.entities.ReservationCardType.filter({ water_body_id: wb.id }),
        base44.entities.ReservationCard.filter({ water_body_id: wb.id }),
      ]);
      setTypes(ty || []);
      setCards(cs || []);
      setReady(true);
    } catch (e) {
      console.error("cards could not be loaded:", e);
      setReady(false);
    }
  }, [wb]);

  useEffect(() => {
    setForm({ name: "", price: "", days: "30", description: "", season: false });
    load();
  }, [load]);

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      const code = e?.data?.error || e?.message || "";
      toast({ title: t("cd.error"), description: code === "cards_not_ready" ? t("cd.notReady") : String(code), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  async function addKind(e) {
    e.preventDefault();
    const price = Number(String(form.price).replace(",", "."));
    const days = Math.floor(Number(form.days));
    if (!form.name.trim() || !Number.isFinite(price) || price < 0 || (!form.season && (!Number.isFinite(days) || days < 1 || days > CARD_DAYS_MAX))) {
      toast({ title: t("cd.error"), description: t("cd.fillKind"), variant: "destructive" });
      return;
    }
    await run(async () => {
      await base44.entities.ReservationCardType.create({ water_body_id: wb.id, name: form.name.trim(), price, valid_days: form.season ? 365 : days, season: form.season, description: form.description.trim(), status: "active" });
      setForm({ name: "", price: "", days: "30", description: "", season: false });
      toast({ title: t("cd.saved") });
    });
  }

  const setKind = (ty, patch) => run(() => base44.entities.ReservationCardType.update(ty.id, patch));
  const removeKind = (ty) => {
    if (!window.confirm(t("cd.confirmDelete"))) return;
    run(() => base44.entities.ReservationCardType.delete(ty.id));
  };
  const decide = (c, patch) => run(async () => { await base44.entities.ReservationCard.update(c.id, patch); toast({ title: t("cd.saved") }); });

  const sorted = [...cards].sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || String(b.created_at || "").localeCompare(String(a.created_at || "")));

  return (
    <Dialog open={!!wb} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="break-words">{t("cd.title")} — {wb?.name}</DialogTitle>
        </DialogHeader>
        {!ready ? (
          <p className="text-sm text-red-600 dark:text-red-400" data-testid="cards-not-ready">{t("cd.notReady")}</p>
        ) : (
          <div className="space-y-5">
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("cd.rule")}</p>
            <p className="text-xs text-slate-500 dark:text-muted-foreground" data-testid="schedule-rule">{t("cd.scheduleRule")}</p>

            <section className="space-y-2" data-testid="card-kinds">
              <h3 className="font-semibold text-sm">{t("cd.kinds")}</h3>
              {types.length === 0 && <p className="text-xs text-slate-400">{t("cd.noKinds")}</p>}
              {types.map((ty) => (
                <div key={ty.id} className="rounded-lg border border-slate-200 dark:border-border p-2.5 text-sm flex flex-wrap items-center gap-2" data-testid={`kind-${ty.id}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{ty.name} <span className="text-slate-500 font-normal">· {Number(ty.price)} € · {ty.season ? t("cd.termSeason") : t("cd.days").replace("{n}", String(ty.valid_days))}</span></p>
                    {ty.description && <p className="text-xs text-slate-500 break-words">{ty.description}</p>}
                    {ty.status === "archived" && <p className="text-xs text-amber-700">{t("cd.archived")}</p>}
                  </div>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setKind(ty, { status: ty.status === "archived" ? "active" : "archived" })}>
                    {ty.status === "archived" ? t("cd.activate") : t("cd.archive")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => removeKind(ty)} className="text-red-600">{t("common.delete")}</Button>
                </div>
              ))}
              <form onSubmit={addKind} className="rounded-lg bg-slate-50 dark:bg-accent p-3 space-y-2" data-testid="kind-form">
                <div className="space-y-1">
                  <Label>{t("cd.kindName")}</Label>
                  <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} data-testid="kind-name" />
                </div>
                <div className="space-y-1">
                  <Label>{t("cd.kindPrice")}</Label>
                  <Input value={form.price} inputMode="decimal" onChange={(e) => setForm({ ...form, price: e.target.value })} data-testid="kind-price" />
                </div>
                {/* v6.126 - the term of the card: a number of days, or a season (the calendar year) */}
                <div className="space-y-1">
                  <Label>{t("cd.kindTerm")}</Label>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setForm({ ...form, season: false })} className={`px-3 py-1 rounded-full border text-xs ${!form.season ? "bg-cyan-600 text-white border-cyan-600" : "border-slate-300"}`} data-testid="term-days">{t("cd.termDays")}</button>
                    <button type="button" onClick={() => setForm({ ...form, season: true })} className={`px-3 py-1 rounded-full border text-xs ${form.season ? "bg-cyan-600 text-white border-cyan-600" : "border-slate-300"}`} data-testid="term-season">{t("cd.termSeason")}</button>
                  </div>
                </div>
                {form.season ? (
                  <p className="text-xs text-slate-500" data-testid="season-info">{t("cd.seasonInfo")}</p>
                ) : (
                  <>
                    <div className="space-y-1">
                      <Label>{t("cd.kindDays")}</Label>
                      <Input value={form.days} inputMode="numeric" onChange={(e) => setForm({ ...form, days: e.target.value.replace(/\D/g, "").slice(0, 3) })} data-testid="kind-days" />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {CARD_DAYS_QUICK.map((n) => (
                        <button key={n} type="button" onClick={() => setForm({ ...form, days: String(n) })} className={`px-2 py-0.5 rounded-full border text-xs ${String(form.days) === String(n) ? "bg-cyan-600 text-white border-cyan-600" : "border-slate-300"}`}>{n}</button>
                      ))}
                    </div>
                  </>
                )}
                <div className="space-y-1">
                  <Label>{t("cd.kindDesc")}</Label>
                  <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={300} />
                </div>
                <Button type="submit" disabled={busy} className="bg-cyan-600 hover:bg-cyan-700" data-testid="kind-add">{t("cd.addKind")}</Button>
              </form>
            </section>

            <section className="space-y-2" data-testid="card-requests">
              <h3 className="font-semibold text-sm">{t("cd.requests")}</h3>
              {sorted.length === 0 && <p className="text-xs text-slate-400">{t("cd.noRequests")}</p>}
              {sorted.map((c) => (
                <div key={c.id} className="rounded-lg border border-slate-200 dark:border-border p-2.5 text-sm space-y-1.5" data-testid={`card-${c.id}`}>
                  <p className="font-medium break-words">{c.holder_name} <span className="text-slate-500 font-normal">· {c.card_type_name}{c.season_year ? ` · ${t("cd.seasonName").replace("{year}", String(c.season_year))}` : ""} · {Number(c.price)} €</span></p>
                  {c.note && <p className="text-xs text-slate-500 break-words">{c.note}</p>}
                  <p className="text-xs">
                    <span className={c.status === "active" ? "text-emerald-700 font-medium" : c.status === "requested" ? "text-amber-700 font-medium" : "text-slate-500"}>{t("cd.status." + c.status)}</span>
                    {c.status === "active" && <span className="text-slate-500"> · {fmtDay(c.valid_from)} – {fmtDay(c.valid_to)} · {c.payment_status === "paid" ? t("cd.paid") : t("cd.unpaid")}</span>}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {c.status === "requested" && (
                      <>
                        <Button type="button" size="sm" disabled={busy} className="bg-emerald-600 hover:bg-emerald-700" onClick={() => decide(c, { status: "active", payment_status: "paid" })} data-testid={`approve-paid-${c.id}`}>{t("cd.approvePaid")}</Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => decide(c, { status: "active" })} data-testid={`approve-${c.id}`}>{t("cd.approve")}</Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy} className="text-red-600" onClick={() => decide(c, { status: "rejected" })} data-testid={`reject-${c.id}`}>{t("cd.reject")}</Button>
                      </>
                    )}
                    {c.status === "active" && (
                      <>
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => decide(c, { payment_status: c.payment_status === "paid" ? "pending" : "paid" })} data-testid={`toggle-paid-${c.id}`}>
                          {c.payment_status === "paid" ? t("cd.markUnpaid") : t("cd.markPaid")}
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={busy} className="text-red-600" onClick={() => decide(c, { status: "cancelled" })} data-testid={`end-${c.id}`}>{t("cd.cancelCard")}</Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
