import React, { useState, useEffect, useMemo, useCallback } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { Receipt, CreditCard, Loader2, Download, RefreshCw, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import DatePicker from "@/components/DatePicker";

// v6.132 - admin only (a part of "Настройка"): the data of the owner of a water body (VAT status and VAT rate decide the base of the commission),
// the monthly report of the commission of CatchCount (6% by default, an own percent per water body since v6.133; of the price without VAT, every reservation rounded on its own) and the sandbox test
// of Paypercut. End users cannot pay online yet: they only see that it is in development and test (SectorReservations.jsx).
// Static Bulgarian text on purpose (admin-only, like the rest of AdminSetup.jsx).

const EMPTY = {
  legal_name: "", eik: "", address: "", country: "", contact_name: "", billing_email: "", phone: "",
  vat_registered: null, vat_no: "", vat_rate: "", contract_no: "", contract_signed_at: "",
  online_pay_allowed: false, paypercut_account_id: "", notes: "", commission_percent: "6",
};

const FIELD_CLS = "w-full min-h-[40px] rounded-md border border-input bg-background px-3 py-2 text-sm";

function money(cents) {
  if (cents === null || cents === undefined) return "-";
  return (cents / 100).toFixed(2).replace(".", ",") + " €";
}

// the month of the report ("YYYY-MM") moved by n months
function shiftMonth(month, n) {
  const m = /^(\d{4})-(\d{2})$/.exec(month || "");
  if (!m) return month;
  const d = new Date(Number(m[1]), Number(m[2]) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function csvCell(v) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function fromServer(row) {
  if (!row) return { ...EMPTY };
  return {
    legal_name: row.legal_name || "", eik: row.eik || "", address: row.address || "", country: row.country || row.wb_country || "",
    contact_name: row.contact_name || "", billing_email: row.billing_email || "", phone: row.phone || "",
    vat_registered: row.vat_registered === true ? true : row.vat_registered === false ? false : null,
    vat_no: row.vat_no || "", vat_rate: row.vat_rate === null || row.vat_rate === undefined ? "" : String(row.vat_rate),
    contract_no: row.contract_no || "", contract_signed_at: row.contract_signed_at || "",
    online_pay_allowed: row.online_pay_allowed === true, paypercut_account_id: row.paypercut_account_id || "", notes: row.notes || "",
    commission_percent: row.commission_percent === null || row.commission_percent === undefined ? "6" : String(row.commission_percent),
  };
}

export default function AdminBilling() {
  const { toast } = useToast();
  const [waterBodies, setWaterBodies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [needMigration, setNeedMigration] = useState(false);
  const [wbId, setWbId] = useState("");
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);

  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [report, setReport] = useState(null);
  const [overview, setOverview] = useState(null);
  const [busy, setBusy] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");

  const [pp, setPp] = useState(null);
  const [events, setEvents] = useState(null);
  const [amount, setAmount] = useState("1.00");
  const [description, setDescription] = useState("");
  const [useAccount, setUseAccount] = useState(true);
  const [rawBody, setRawBody] = useState("");
  const [testResult, setTestResult] = useState(null);
  const [checkoutId, setCheckoutId] = useState("");
  const [statusResult, setStatusResult] = useState(null);

  const fail = useCallback((title, e) => toast({ title, description: e?.message || "", variant: "destructive" }), [toast]);

  const loadWaterBodies = useCallback(async () => {
    setLoading(true);
    try {
      const data = await base44.billing.waterBodies();
      setNeedMigration(false);
      setWaterBodies(data.water_bodies || []);
    } catch (e) {
      if (e?.status === 409) setNeedMigration(true);
      else fail("Грешка при зареждане на водоемите", e);
    } finally {
      setLoading(false);
    }
  }, [fail]);

  useEffect(() => { loadWaterBodies(); }, [loadWaterBodies]);

  const selected = useMemo(() => waterBodies.find((w) => w.id === wbId) || null, [waterBodies, wbId]);
  useEffect(() => { setForm(fromServer(selected)); setReport(null); setStatusResult(null); setTestResult(null); }, [wbId]); // eslint-disable-line react-hooks/exhaustive-deps

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function save() {
    if (!wbId) return;
    setSaving(true);
    try {
      await base44.billing.saveWaterBody(wbId, { ...form, commission_percent: String(form.commission_percent).trim(), vat_rate: form.vat_registered ? Number(String(form.vat_rate).replace(",", ".")) : null });
      toast({ title: "Данните са запазени" });
      await loadWaterBodies();
    } catch (e) {
      fail("Данните не са запазени", e);
    } finally {
      setSaving(false);
    }
  }

  async function showReport() {
    if (!wbId) return;
    setBusy("report");
    try {
      const data = await base44.billing.report(wbId, month);
      setReport(data.report);
      setInvoiceNo(data.report.invoice_no || "");
    } catch (e) {
      fail("Отчетът не е зареден", e);
    } finally {
      setBusy("");
    }
  }

  async function showOverview() {
    setBusy("overview");
    try {
      setOverview(await base44.billing.overview(month));
    } catch (e) {
      fail("Прегледът не е зареден", e);
    } finally {
      setBusy("");
    }
  }

  async function closeMonth() {
    if (!report) return;
    if (!window.confirm(`Да се затвори ${month} за „${report.water_body_name}“? Сумите се фиксират и не се променят при по-късна промяна на резервациите.`)) return;
    setBusy("close");
    try {
      await base44.billing.closeMonth({ water_body_id: wbId, month, invoice_no: invoiceNo });
      toast({ title: "Месецът е затворен" });
      await showReport();
    } catch (e) {
      fail("Месецът не е затворен", e);
    } finally {
      setBusy("");
    }
  }

  async function reopenMonth() {
    if (!report) return;
    if (!window.confirm("Да се отвори месецът отново? Фиксираните суми се изтриват и отчетът се смята наново.")) return;
    setBusy("reopen");
    try {
      await base44.billing.reopenMonth({ water_body_id: wbId, month });
      await showReport();
    } catch (e) {
      fail("Месецът не е отворен", e);
    } finally {
      setBusy("");
    }
  }

  function downloadCsv() {
    if (!report) return;
    const head = ["Дата", "Сектор/бокс", "Име", "Цена (EUR)", "Комисионна (EUR)", "Бележка"];
    const rows = report.lines.map((l) => [l.date, l.sector, l.name, (l.fee_cents / 100).toFixed(2), l.commission_cents === null ? "" : (l.commission_cents / 100).toFixed(2), l.note ? "липсва ДДС настройка" : ""]);
    rows.push(["", "", "Общо", (report.fee_cents / 100).toFixed(2), (report.commission_cents / 100).toFixed(2), ""]);
    const text = "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `komisionna-${month}-${(report.water_body_name || "vodoem").replace(/[^\p{L}\p{N}]+/gu, "-")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function loadPaypercut() {
    try {
      setPp(await base44.billing.paypercutStatus());
      const ev = await base44.billing.paypercutEvents();
      setEvents(ev.events || []);
    } catch (e) {
      if (e?.status !== 409) fail("Paypercut: грешка при зареждане", e);
    }
  }
  useEffect(() => { if (!needMigration) loadPaypercut(); }, [needMigration]); // eslint-disable-line react-hooks/exhaustive-deps

  async function testCheckout() {
    let body;
    if (rawBody.trim()) {
      try { body = JSON.parse(rawBody); } catch { toast({ title: "Тялото на заявката не е валиден JSON", variant: "destructive" }); return; }
    }
    const cents = Math.round(Number(String(amount).replace(",", ".")) * 100);
    setBusy("checkout");
    setTestResult(null);
    try {
      const r = await base44.billing.paypercutTestCheckout({ water_body_id: wbId, amount_cents: cents, description, use_account: useAccount, body });
      setTestResult(r);
      if (r?.response && typeof r.response === "object" && typeof r.response.id === "string") setCheckoutId(r.response.id);
      loadPaypercut();
    } catch (e) {
      fail("Тестовото плащане не е създадено", e);
    } finally {
      setBusy("");
    }
  }

  async function checkStatus() {
    setBusy("status");
    setStatusResult(null);
    try {
      setStatusResult(await base44.billing.paypercutCheckoutStatus({ id: checkoutId, water_body_id: wbId, use_account: useAccount }));
    } catch (e) {
      fail("Проверката не е успешна", e);
    } finally {
      setBusy("");
    }
  }

  const wbSelect = (
    <select className={FIELD_CLS} value={wbId} onChange={(e) => setWbId(e.target.value)} data-testid="billing-wb">
      <option value="">- изберете водоем -</option>
      {waterBodies.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name || w.id}{w.vat_registered === null || w.vat_registered === undefined ? "  (няма ДДС настройка)" : ""}
        </option>
      ))}
    </select>
  );

  if (loading) {
    return <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>;
  }
  if (needMigration) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Receipt className="w-4 h-4 text-cyan-600" /> Комисиони и Paypercut</CardTitle>
          <CardDescription>Първо приложете обновлението „v6.132 — Комисиони и Paypercut“ в частта „База данни“ по-горе, после презаредете страницата.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-4" data-testid="admin-billing">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Receipt className="w-4 h-4 text-cyan-600" /> Собственици на водоеми и комисиона</CardTitle>
          <CardDescription>
            Плащанията отиват директно при собственика на водоема. CatchCount получава комисиона от цената БЕЗ ДДС (по подразбиране 6%, за всеки водоем може да се зададе друг процент), фактурирана веднъж месечно.
            Ако собственикът е регистриран по ДДС, цената се дели на (1 + ставката на ДДС в държавата му). Ако не е регистриран, в цената няма ДДС и
            комисионата е процентът от цялата цена. Ставка не се предполага: без ДДС настройка резервациите не се начисляват. Всяка резервация се закръгля до цент поотделно.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5"><Label>Водоем</Label>{wbSelect}</div>
          {wbId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Наименование на собственика</Label><Input value={form.legal_name} onChange={(e) => set("legal_name", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>ЕИК / ЕГН</Label><Input value={form.eik} onChange={(e) => set("eik", e.target.value)} /></div>
              <div className="space-y-1.5 sm:col-span-2"><Label>Седалище и адрес</Label><Input value={form.address} onChange={(e) => set("address", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Държава на регистрация</Label><Input value={form.country} onChange={(e) => set("country", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Лице за контакт</Label><Input value={form.contact_name} onChange={(e) => set("contact_name", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Имейл за отчети и фактури</Label><Input type="email" value={form.billing_email} onChange={(e) => set("billing_email", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Телефон</Label><Input value={form.phone} onChange={(e) => set("phone", e.target.value)} /></div>
              <div className="space-y-1.5">
                <Label>Регистриран по ДДС</Label>
                <select
                  className={FIELD_CLS}
                  value={form.vat_registered === true ? "yes" : form.vat_registered === false ? "no" : ""}
                  onChange={(e) => set("vat_registered", e.target.value === "yes" ? true : e.target.value === "no" ? false : null)}
                  data-testid="billing-vat-registered"
                >
                  <option value="">- не е избрано -</option>
                  <option value="yes">Да</option>
                  <option value="no">Не</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Ставка на ДДС в държавата му (%)</Label>
                <Input inputMode="decimal" disabled={form.vat_registered !== true} placeholder="напр. 20, 21, 27, 19" value={form.vat_registered === true ? form.vat_rate : ""} onChange={(e) => set("vat_rate", e.target.value)} data-testid="billing-vat-rate" />
              </div>
              <div className="space-y-1.5"><Label>ДДС номер</Label><Input value={form.vat_no} onChange={(e) => set("vat_no", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Номер на договор</Label><Input value={form.contract_no} onChange={(e) => set("contract_no", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Дата на договора</Label><DatePicker value={form.contract_signed_at} onChange={(v) => set("contract_signed_at", v)} testId="billing-contract-date" /></div>
              <div className="space-y-1.5">
                <Label>Комисиона на CatchCount (% от цената без ДДС)</Label>
                <Input inputMode="decimal" placeholder="6" value={form.commission_percent} onChange={(e) => set("commission_percent", e.target.value)} data-testid="billing-commission-percent" />
                <p className="text-xs text-slate-500">От 0 до 50. Празно поле = 6%. Влиза в сила за отчетите, които още не са затворени; затворените месеци не се променят.</p>
              </div>
              <div className="space-y-1.5"><Label>Paypercut акаунт (ID, попълва се след регистрация)</Label><Input value={form.paypercut_account_id} onChange={(e) => set("paypercut_account_id", e.target.value)} placeholder="напр. acct_..." /></div>
              <div className="flex items-center gap-3 sm:col-span-2">
                <Switch checked={form.online_pay_allowed} onCheckedChange={(v) => set("online_pay_allowed", v)} />
                <span className="text-sm">Собственикът разрешава онлайн плащане. За потребителите то остава недостъпно (в разработка и тест) и те виждат само съобщение за това.</span>
              </div>
              <div className="space-y-1.5 sm:col-span-2"><Label>Бележки</Label><textarea className={FIELD_CLS} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} /></div>
              {form.vat_registered === null && (
                <p className="sm:col-span-2 flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400"><AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /> Без избрана ДДС настройка комисионата не се начислява и месецът не може да се затвори.</p>
              )}
              <div className="sm:col-span-2"><Button onClick={save} disabled={saving} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]">{saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Запази</Button></div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Receipt className="w-4 h-4 text-cyan-600" /> Месечен отчет за комисионата</CardTitle>
          <CardDescription>Месецът е по датата на посещението. Отменените и върнатите резервации и тези без цена не се начисляват. Затвореният месец се фиксира (за фактурата).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label>Месец (избира се ден от месеца)</Label>
              <div className="flex items-center gap-1">
                <Button type="button" variant="outline" size="icon" className="min-h-[44px] min-w-[44px]" aria-label="Предходен месец" onClick={() => setMonth((m) => shiftMonth(m, -1))}><ChevronLeft className="w-4 h-4" /></Button>
                <div className="w-44"><DatePicker value={`${month}-01`} onChange={(v) => v && setMonth(v.slice(0, 7))} required testId="billing-month" /></div>
                <Button type="button" variant="outline" size="icon" className="min-h-[44px] min-w-[44px]" aria-label="Следващ месец" onClick={() => setMonth((m) => shiftMonth(m, 1))}><ChevronRight className="w-4 h-4" /></Button>
              </div>
              <p className="text-xs text-slate-500">Отчетът е за целия месец: <strong data-testid="billing-month-label">{month}</strong></p>
            </div>
            <Button onClick={showReport} disabled={!wbId || !month || busy !== ""} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]">{busy === "report" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Отчет за избрания водоем</Button>
            <Button variant="outline" onClick={showOverview} disabled={!month || busy !== ""} className="min-h-[40px]">{busy === "overview" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Всички водоеми за месеца</Button>
          </div>

          {overview && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="billing-overview">
                <thead><tr className="text-left text-slate-500"><th className="py-1 pr-3">Водоем</th><th className="pr-3">Резервации</th><th className="pr-3">Оборот</th><th className="pr-3">%</th><th className="pr-3">Комисиона</th><th>Състояние</th></tr></thead>
                <tbody>
                  {overview.water_bodies.map((o) => (
                    <tr key={o.water_body_id} className="border-t cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40" onClick={() => setWbId(o.water_body_id)}>
                      <td className="py-1 pr-3">{o.water_body_name || o.water_body_id}</td>
                      <td className="pr-3">{o.counted}</td>
                      <td className="pr-3">{money(o.fee_cents)}</td>
                      <td className="pr-3">{o.commission_percent}%</td>
                      <td className="pr-3 font-medium">{money(o.commission_cents)}</td>
                      <td>{o.status === "closed" ? <Badge variant="secondary">затворен{o.invoice_no ? ` (${o.invoice_no})` : ""}</Badge> : !o.vat_ok ? <Badge variant="destructive">няма ДДС настройка</Badge> : <Badge variant="outline">отворен</Badge>}</td>
                    </tr>
                  ))}
                  {overview.water_bodies.length === 0 && <tr><td colSpan={6} className="py-2 text-slate-500">Няма резервации за този месец.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {report && (
            <div className="space-y-2" data-testid="billing-report">
              <p className="text-sm">
                <strong>{report.water_body_name}</strong>, {report.month} - {report.status === "closed" ? <Badge variant="secondary">затворен</Badge> : <Badge variant="outline">отворен</Badge>}{" "}
                комисиона {report.commission_percent}%, {report.vat_registered === true ? `ДДС ${report.vat_rate}%` : report.vat_registered === false ? "не е регистриран по ДДС (база = цялата цена)" : "няма ДДС настройка"}
              </p>
              {!report.vat_ok && <p className="text-sm text-amber-700 dark:text-amber-400 flex items-start gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /> Попълнете ДДС настройката на водоема по-горе, за да се начислят резервациите.</p>}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-slate-500"><th className="py-1 pr-3">Дата</th><th className="pr-3">Бокс</th><th className="pr-3">Име</th><th className="pr-3 text-right">Цена</th><th className="text-right">Комисиона</th></tr></thead>
                  <tbody>
                    {report.lines.map((l) => (
                      <tr key={l.id} className="border-t">
                        <td className="py-1 pr-3">{l.date}</td><td className="pr-3">{l.sector}</td><td className="pr-3">{l.name}</td>
                        <td className="pr-3 text-right">{money(l.fee_cents)}</td>
                        <td className="text-right">{l.commission_cents === null ? <span className="text-amber-700">няма ДДС настройка</span> : money(l.commission_cents)}</td>
                      </tr>
                    ))}
                    <tr className="border-t font-semibold"><td className="py-1" colSpan={3}>Общо ({report.counted} начислени)</td><td className="pr-3 text-right">{money(report.fee_cents)}</td><td className="text-right">{money(report.commission_cents)}</td></tr>
                  </tbody>
                </table>
              </div>
              {report.status === "open" && (report.not_charged.cancelled + report.not_charged.refunded + report.not_charged.free > 0) && (
                <p className="text-xs text-slate-500">Без начисление: отменени {report.not_charged.cancelled}, върнати {report.not_charged.refunded}, без цена {report.not_charged.free}.</p>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <Button variant="outline" onClick={downloadCsv} className="min-h-[40px]"><Download className="w-4 h-4 mr-1" />Свали CSV</Button>
                {report.status === "open" ? (
                  <>
                    <div className="space-y-1.5"><Label>Номер на фактура (по избор)</Label><Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className="w-44" /></div>
                    <Button onClick={closeMonth} disabled={busy !== "" || !report.vat_ok} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]">{busy === "close" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Затвори месеца</Button>
                  </>
                ) : (
                  <Button variant="outline" onClick={reopenMonth} disabled={busy !== ""} className="min-h-[40px]">Отвори месеца отново{report.invoice_no ? ` (фактура ${report.invoice_no})` : ""}</Button>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><CreditCard className="w-4 h-4 text-cyan-600" /> Paypercut - тест (Sandbox)</CardTitle>
          <CardDescription>
            Само за администратора. Въведете SANDBOX ключ в „Paypercut“ по-долу (ключът не се показва повторно). Потребителите не могат да плащат онлайн - за тях функцията е „в разработка и тест“.
            Документацията на Paypercut не описва докрай заявката за плащане, затова можете да редактирате тялото ѝ (JSON) и виждате точния отговор.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={pp?.api_key ? "secondary" : "outline"}>API ключ: {pp?.api_key ? "зададен" : "не е зададен"}</Badge>
            <Badge variant={pp?.webhook_secret ? "secondary" : "outline"}>Webhook секрет: {pp?.webhook_secret ? "зададен" : "не е зададен"}</Badge>
            <Button variant="ghost" size="sm" onClick={loadPaypercut}><RefreshCw className="w-3.5 h-3.5 mr-1" />Опресни</Button>
          </div>
          {pp?.webhook_url && <p className="text-sm break-all">Webhook адрес за таблото на Paypercut (Developers → Webhooks): <code>{pp.webhook_url}</code></p>}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Водоем (за Paypercut акаунта му)</Label>{wbSelect}</div>
            <div className="space-y-1.5"><Label>Сума (EUR)</Label><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="space-y-1.5 sm:col-span-2"><Label>Описание</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="CatchCount - тестово плащане" /></div>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Switch checked={useAccount} onCheckedChange={setUseAccount} />
              <span className="text-sm">Изпрати от името на Paypercut акаунта на водоема (заглавка Paypercut-Account), ако е въведен</span>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Тяло на заявката (JSON, по избор - празно = примерно тяло)</Label>
              <textarea className={FIELD_CLS + " font-mono text-xs"} rows={5} value={rawBody} onChange={(e) => setRawBody(e.target.value)} placeholder='{"mode":"payment","ui_mode":"hosted","currency":"EUR","amount":100, ...}' />
            </div>
          </div>
          <Button onClick={testCheckout} disabled={busy !== "" || !pp?.api_key} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]">{busy === "checkout" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Създай тестово плащане</Button>

          {testResult && (
            <div className="space-y-2 text-sm" data-testid="pp-result">
              {testResult.livemode && <p className="font-semibold text-red-600 flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> ВНИМАНИЕ: отговорът е от реален (live) режим. Използвайте Sandbox ключ.</p>}
              <p>Отговор на Paypercut: <Badge variant={testResult.ok ? "secondary" : "destructive"}>{testResult.upstream_status}</Badge>{testResult.account_used ? ` (акаунт ${testResult.account_used})` : ""}</p>
              {testResult.response && typeof testResult.response === "object" && typeof testResult.response.url === "string" && /^https:\/\//.test(testResult.response.url) && (
                <p><a href={testResult.response.url} target="_blank" rel="noopener noreferrer" className="text-cyan-700 underline break-all">Отвори страницата за плащане</a></p>
              )}
              <pre className="rounded-md bg-slate-100 dark:bg-slate-800 p-2 text-xs overflow-x-auto max-h-72">{JSON.stringify(testResult.response, null, 2)}</pre>
            </div>
          )}

          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5"><Label>Идентификатор на плащане</Label><Input value={checkoutId} onChange={(e) => setCheckoutId(e.target.value)} className="w-64" placeholder="chk_..." /></div>
            <Button variant="outline" onClick={checkStatus} disabled={busy !== "" || !checkoutId || !pp?.api_key} className="min-h-[40px]">{busy === "status" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}Провери състоянието</Button>
          </div>
          {statusResult && <pre className="rounded-md bg-slate-100 dark:bg-slate-800 p-2 text-xs overflow-x-auto max-h-72">{JSON.stringify(statusResult.response, null, 2)}</pre>}

          <div>
            <p className="text-sm font-medium mb-1">Получени събития (webhook, последните 50)</p>
            {events && events.length === 0 && <p className="text-sm text-slate-500">Още няма получени събития. Задайте Webhook секрета и адреса по-горе в таблото на Paypercut.</p>}
            {events && events.map((ev) => (
              <details key={ev.id} className="text-xs border-t py-1">
                <summary className="cursor-pointer">{new Date(ev.received_at).toLocaleString("bg-BG")} - {ev.type || "?"}{ev.account ? ` - ${ev.account}` : ""}{ev.livemode ? " - LIVE" : ""}</summary>
                <pre className="rounded-md bg-slate-100 dark:bg-slate-800 p-2 overflow-x-auto max-h-60">{JSON.stringify(ev.payload, null, 2)}</pre>
              </details>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
