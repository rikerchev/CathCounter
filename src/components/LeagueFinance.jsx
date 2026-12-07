import React, { useCallback, useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLeagueData } from "@/components/LeagueBoard";
import { parseLeagueConfig, leagueCompsFor, leagueStandings, leagueFinance } from "@/lib/league";

// v6.055 — the finance of a league, for its organizer: fees owed, payments received (records only - no money is handled by the
// app), the prize fund (a part of the collected fees + sponsors) and its shares by place. Payments are readable only by the
// organizer who wrote them (see the server: LeaguePayment).
const fmt = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toFixed(2));
const fill = (s, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);
const SELECT_CLS = "h-10 flex-1 min-w-[9rem] rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-border";
const TONE = { paid: "text-emerald-700 dark:text-emerald-400", over: "text-emerald-700 dark:text-emerald-400", partial: "text-amber-700 dark:text-amber-400", unpaid: "text-red-600 dark:text-red-400", none: "text-slate-400" };

export default function LeagueFinance({ league, reloadKey = 0 }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const data = useLeagueData(league, reloadKey);
  const cfg = parseLeagueConfig(league.config);
  const [payments, setPayments] = useState([]);
  const [form, setForm] = useState({ who: "", amount: "", note: "" });

  const load = useCallback(async () => {
    try { setPayments((await base44.entities.LeaguePayment.filter({ league_id: league.id })) || []); } catch { setPayments([]); }
  }, [league.id]);
  useEffect(() => { load(); }, [load, reloadKey]);

  const rounds = leagueCompsFor(league, data.records || [], data.comps);
  const st = leagueStandings(league, rounds, data.regs, Date.now(), data.members || []);
  // who owes a fee: the registered ones (season registration), else everybody who is in the standing
  const fromBoard = (b, kind) => (b ? b.rows.map((r) => ({ kind, name: r.name })) : []);
  const payers = cfg.registration === "season" ? (data.members || []) : [...fromBoard(st.individual, "player"), ...fromBoard(st.team, "team")];
  const winners = st.individual ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => st.individual.rows.filter((r) => r.rank === p).map((r) => r.name)) : [];
  const fin = leagueFinance(league, payers, payments, winners);
  const cur = fin.currency;

  async function addPayment(kind, name, amount, note) {
    try {
      await base44.entities.LeaguePayment.create({ league_id: league.id, kind, member_name: name, amount: Number(String(amount).replace(",", ".")), note: note || "" });
      await load();
    } catch (e) { toast({ title: t("lg.error"), description: /amount/i.test(e.message || "") ? t("lg.fin.badAmount") : e.message, variant: "destructive" }); }
  }
  async function submit() {
    const row = fin.rows.find((r) => r.key === form.who);
    const name = row ? row.name : form.who.trim();
    if (!name || !form.amount) return;
    await addPayment(row ? row.kind : "player", name, form.amount, form.note);
    setForm({ who: "", amount: "", note: "" });
  }
  async function remove(p) {
    try { await base44.entities.LeaguePayment.delete(p.id); await load(); } catch (e) { toast({ title: t("lg.error"), description: e.message, variant: "destructive" }); }
  }

  return (
    <div className="rounded-xl border border-slate-100 dark:border-border p-3 space-y-3" data-testid="league-finance">
      <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.fin.title")}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-slate-600 dark:text-muted-foreground" data-testid="fin-summary">
        <span>{t("lg.fin.expected")}</span><b className="text-right" data-testid="fin-expected">{fmt(fin.expected)} {cur}</b>
        <span>{t("lg.fin.collected")}</span><b className="text-right" data-testid="fin-collected">{fmt(fin.collected)} {cur}</b>
        <span>{t("lg.fin.outstanding")}</span><b className="text-right">{fmt(fin.outstanding)} {cur}</b>
        <span>{t("lg.fin.sponsorsTotal")}</span><b className="text-right">{fmt(fin.sponsorsTotal)} {cur}</b>
        <span>{t("lg.fin.prizeFund")}</span><b className="text-right" data-testid="fin-fund">{fmt(fin.prizeFund)} {cur}</b>
        <span className="col-span-2 text-[11px] text-slate-400 text-right">{fill(t("lg.fin.prizeFundExpected"), { n: `${fmt(fin.prizeFundExpected)} ${cur}` })}</span>
        <span>{t("lg.fin.retained")}</span><b className="text-right">{fmt(fin.retained)} {cur}</b>
      </div>

      {fin.rows.length > 0 && (
        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-xs">
            <thead><tr className="text-slate-400 text-left"><th className="py-1 pr-2 font-medium">{t("lg.fin.payer")}</th><th className="py-1 px-1.5 font-medium text-right">{t("lg.fin.due")}</th><th className="py-1 px-1.5 font-medium text-right">{t("lg.fin.paid")}</th><th className="py-1 pl-2 font-medium" /></tr></thead>
            <tbody>
              {fin.rows.map((r) => (
                <tr key={r.key} className="border-t border-slate-100 dark:border-border" data-testid="fin-row" data-status={r.status}>
                  <td className="py-1 pr-2 max-w-[9rem] truncate text-slate-800 dark:text-foreground">{r.name}{r.kind === "team" ? ` (${t("team.teamWord")})` : ""}{!r.member ? <span className="text-slate-400"> · {t("lg.fin.stranger")}</span> : null}</td>
                  <td className="py-1 px-1.5 text-right">{fmt(r.due)}</td>
                  <td className={`py-1 px-1.5 text-right font-medium ${TONE[r.status]}`}>{fmt(r.paid)} · {t(`lg.fin.st.${r.status}`)}</td>
                  <td className="py-1 pl-2 text-right">{r.balance > 0 && <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => addPayment(r.kind, r.name, r.balance, "")} data-testid="fin-markpaid">{t("lg.fin.markPaid")}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{t("lg.fin.addPayment")}</p>
        <div className="flex flex-wrap gap-2">
          <select className={SELECT_CLS} value={form.who} onChange={(e) => setForm((f) => ({ ...f, who: e.target.value }))} data-testid="fin-who">
            <option value="">{t("lg.fin.pick")}</option>
            {fin.rows.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
          </select>
          <Input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} placeholder={t("lg.fin.amount")} className="min-h-[40px] w-28" data-testid="fin-amount" />
          <Input value={form.note} maxLength={120} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder={t("lg.fin.note2")} className="min-h-[40px] flex-1 min-w-[8rem]" />
          <Button size="sm" onClick={submit} disabled={!form.who || !form.amount} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]" data-testid="fin-add"><Plus className="w-4 h-4 mr-1" /> {t("lg.fin.addPayment")}</Button>
        </div>
      </div>

      <div className="space-y-1" data-testid="fin-payments">
        <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{t("lg.fin.payments")} ({payments.length})</p>
        {payments.length === 0 && <p className="text-xs text-slate-400">{t("lg.fin.noPayments")}</p>}
        {payments.map((p) => (
          <div key={p.id} className="flex items-center gap-2 text-xs" data-testid="fin-payment">
            <span className="flex-1 min-w-0 truncate text-slate-700 dark:text-foreground">{p.member_name}{p.note ? ` — ${p.note}` : ""}</span>
            <b>{fmt(Number(p.amount) || 0)} {cur}</b>
            <Button size="sm" variant="ghost" onClick={() => remove(p)} aria-label={t("lg.memberRemove")}><X className="w-3.5 h-3.5" /></Button>
          </div>
        ))}
      </div>

      {fin.payouts.length > 0 && (
        <div className="space-y-1" data-testid="fin-payouts">
          <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{t("lg.fin.payouts")}</p>
          <table className="w-full text-xs">
            <thead><tr className="text-slate-400 text-left"><th className="py-1 pr-2 font-medium">{t("lg.fin.place")}</th><th className="py-1 px-1.5 font-medium">{t("lg.fin.winner")}</th><th className="py-1 px-1.5 font-medium text-right">{t("lg.fin.share")}</th><th className="py-1 pl-2 font-medium text-right">{cur}</th></tr></thead>
            <tbody>
              {fin.payouts.map((p) => (
                <tr key={p.place} className="border-t border-slate-100 dark:border-border" data-testid="fin-payout">
                  <td className="py-1 pr-2">{p.place}</td>
                  <td className="py-1 px-1.5 text-slate-700 dark:text-foreground">{p.names.join(", ") || "—"}</td>
                  <td className="py-1 px-1.5 text-right">{fmt(p.pct)}%</td>
                  <td className="py-1 pl-2 text-right font-medium">{fmt(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {fin.pctSum > 100 && <p className="text-[11px] text-amber-700 dark:text-amber-400">{t("lg.fin.pctOver")}</p>}
        </div>
      )}
      <p className="text-[11px] text-slate-400">{t("lg.fin.hint")}</p>
    </div>
  );
}

export function FinanceForm({ form, set, rulesDisabled }) {
  const { t } = useLanguage();
  const fin = form.finance;
  const upd = (patch) => set({ finance: { ...fin, ...patch } });
  return (
    <div className="space-y-2" data-testid="league-finance-form">
      <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{t("lg.fin.formTitle")}</p>
      <div className="grid grid-cols-2 gap-2">
        <div><label className="text-xs text-slate-500">{t("lg.fin.fee")}</label><Input type="number" min="0" step="0.01" value={fin.fee} onChange={(e) => upd({ fee: e.target.value })} className="min-h-[40px]" data-testid="fin-fee" /></div>
        <div><label className="text-xs text-slate-500">{t("lg.fin.teamFee")}</label><Input type="number" min="0" step="0.01" value={fin.teamFee} onChange={(e) => upd({ teamFee: e.target.value })} className="min-h-[40px]" data-testid="fin-teamfee" /></div>
        <div><label className="text-xs text-slate-500">{t("lg.fin.currency")}</label><Input value={fin.currency} maxLength={6} onChange={(e) => upd({ currency: e.target.value })} className="min-h-[40px]" /></div>
        <div><label className="text-xs text-slate-500">{t("lg.fin.prizePct")}</label><Input type="number" min="0" max="100" value={fin.prizePct} onChange={(e) => upd({ prizePct: e.target.value })} className="min-h-[40px]" data-testid="fin-pct" /></div>
        <div className="col-span-2"><label className="text-xs text-slate-500">{t("lg.fin.prizes")}</label><Input value={fin.prizesText} onChange={(e) => upd({ prizesText: e.target.value })} placeholder="50, 30, 20" className="min-h-[40px]" data-testid="fin-prizes" /></div>
      </div>
      <p className="text-xs text-slate-500">{t("lg.fin.sponsors")}</p>
      {fin.sponsors.map((s, i) => (
        <div key={i} className="flex gap-2">
          <Input value={s.name} maxLength={60} onChange={(e) => upd({ sponsors: fin.sponsors.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder={t("lg.fin.sponsorName")} className="min-h-[40px]" data-testid="fin-sponsor-name" />
          <Input type="number" min="0" step="0.01" value={s.amount} onChange={(e) => upd({ sponsors: fin.sponsors.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)) })} placeholder={t("lg.fin.amount")} className="min-h-[40px] w-28" data-testid="fin-sponsor-amount" />
          <Button type="button" size="sm" variant="ghost" onClick={() => upd({ sponsors: fin.sponsors.filter((_, j) => j !== i) })} aria-label={t("lg.memberRemove")}><X className="w-4 h-4" /></Button>
        </div>
      ))}
      {fin.sponsors.length < 20 && <Button type="button" size="sm" variant="outline" onClick={() => upd({ sponsors: [...fin.sponsors, { name: "", amount: "" }] })} className="min-h-[36px] text-xs" data-testid="fin-sponsor-add"><Plus className="w-3.5 h-3.5 mr-1" /> {t("lg.fin.addSponsor")}</Button>}
    </div>
  );
}
