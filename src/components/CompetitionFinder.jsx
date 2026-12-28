import React, { useState, useMemo } from "react";
import { DayPicker } from "react-day-picker";
import { isSameDay } from "date-fns";
import "react-day-picker/dist/style.css";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { getDateFnsLocale, getBcp47Locale } from "@/lib/dateLocales";
import { ALL_COUNTRIES } from "@/lib/countries";
import { Trophy, Calendar, Users, Medal, CheckCircle2, Clock, Radio, Filter, EyeOff, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import DialogSaveBar from "@/components/DialogSaveBar";
import { matchRegistrations } from "@/lib/competitionLink";
import { canSee, canFollow, isVisibleAll } from "@/lib/competitionLive";
import { needsApproval } from "@/lib/roundApproval";
import { competitionFinished } from "@/lib/competitionOver";
import { CalendarLegend, markProps, MARK_CSS } from "@/components/CompDayMarker";
import SponsorBanners from "@/components/SponsorBanners";
import { checkPhoneText, serverPhoneText, prefillPhone, prefillName, looksLikePhoneOnly } from "@/lib/phoneText";

// v6.038 — "Състезание в реално време": the competitions are opened by the date in the calendar and the filters by
// country and region. After a date is picked and the filters are applied, the available competitions appear with their
// information and two buttons: "Регистрация" (for every user) and "Състезание в реално време" (the organizer, the
// administrator, the participants of the competition, and everybody when the organizer switched "live for all" on).
// A participant can unregister himself; the place is taken by the first reserve (the server does it, see
// server/lib/competitionRebalance.ts), then by the next one, and when there is no reserve left the place stays free.

const SELECT_CLS = "flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 dark:bg-card dark:border-input";

const slotOf = (r) => (r.slot_type === "reserve" ? "reserve" : "main");

function counts(regs, compId) {
  const list = (regs || []).filter((r) => r.competition_id === compId && r.status !== "cancelled" && r.approval !== "pending");
  return { main: list.filter((r) => slotOf(r) === "main").length, reserve: list.filter((r) => slotOf(r) === "reserve").length };
}

export default function CompetitionFinder({ competitions, registrations, waterBodies, user, isAdmin, onOpen, onReload }) {
  const { toast } = useToast();
  const { t, lang } = useLanguage();
  const locale = getBcp47Locale(lang);
  const today = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }, []);
  const [date, setDate] = useState(today);
  const [country, setCountry] = useState("");
  const [region, setRegion] = useState("");
  // what is shown now: the date applies itself when it is picked, the country / region only with the "Приложи" button
  // (the first view is today without filters)
  const [applied, setApplied] = useState({ date: today, country: "", region: "" });
  const [registerFor, setRegisterFor] = useState(null);
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const wbOf = (c) => waterBodies.find((w) => w.id === c.water_body_id);
  // the competitions this user is allowed to see at all
  const visible = useMemo(
    () => competitions.filter((c) => canSee(c, wbOf(c), registrations, user, isAdmin)),
    [competitions, registrations, waterBodies, user, isAdmin], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const passLocation = (c, cc, rr) => {
    if (!cc && !rr) return true;
    const wb = wbOf(c);
    if (!wb) return false;
    if (cc && wb.country !== cc) return false;
    if (rr && wb.region !== rr) return false;
    return true;
  };

  // countries / regions that really have a competition
  const { countries, regions } = useMemo(() => {
    const ids = new Set(visible.map((c) => c.water_body_id));
    const cs = {};
    const rs = {};
    waterBodies.forEach((w) => {
      if (!ids.has(w.id) || !w.country) return;
      cs[w.country] = true;
      if (w.region) { (rs[w.country] = rs[w.country] || {})[w.region] = true; }
    });
    return { countries: ALL_COUNTRIES.filter((c) => cs[c.code]), regions: rs };
  }, [visible, waterBodies]);
  const regionList = country && regions[country] ? Object.keys(regions[country]).sort() : [];

  // days of the calendar that have a competition (under the filters chosen now)
  const eventDays = useMemo(
    () => visible.filter((c) => c.date && passLocation(c, country, region)).map((c) => new Date(c.date)),
    [visible, country, region, waterBodies], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const found = useMemo(
    () => visible
      .filter((c) => (!applied.date || (c.date && isSameDay(new Date(c.date), applied.date))) && passLocation(c, applied.country, applied.region))
      .sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0)),
    [visible, applied, waterBodies], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const apply = () => setApplied({ date, country, region });

  const openRegister = (c) => {
    const mine = matchRegistrations(registrations, c.id, user);
    setRegisterFor(c);
    setRegName(mine.length > 0 ? "" : prefillName(user?.full_name));
    setRegPhone(mine.length > 0 ? "" : prefillPhone(user?.phone));
  };

  async function handleRegister() {
    if (!registerFor) return;
    if (!regName.trim() || looksLikePhoneOnly(regName)) { toast({ title: t("comp.enterName"), variant: "destructive" }); return; }
    if (!regPhone.trim()) { toast({ title: t("comp.enterPhone"), variant: "destructive" }); return; }
    // v6.083 — the phone must look like a real one (the server checks it again)
    const phoneCheck = checkPhoneText(regPhone, t);
    if (!phoneCheck.ok) { toast({ title: phoneCheck.message, description: `${t("comp.phone")}: „${regPhone.trim()}“`, variant: "destructive" }); return; }
    setSubmitting(true);
    try {
      // the places are counted on the freshest list (somebody may have registered a moment ago)
      let fresh = registrations;
      try { fresh = (await base44.entities.CompetitionRegistration.list("-created_at", 1000)) || registrations; } catch { /* the list we have */ }
      const n = counts(fresh, registerFor.id);
      const mainFull = n.main >= registerFor.max_participants;
      const reserveFull = n.reserve >= (registerFor.max_reserves || 0);
      // v6.091 — with the approval of every registration the organizer decides about the places: the registration is received even when the lists look full
      const waitsForApproval = needsApproval(registerFor); // v6.110
      if (mainFull && reserveFull && !waitsForApproval) {
        toast({ title: t("comp.noFreeSlots"), variant: "destructive" });
        return;
      }
      const slotType = mainFull ? "reserve" : "main";
      await base44.entities.CompetitionRegistration.create({
        competition_id: registerFor.id,
        participant_name: regName,
        participant_phone: phoneCheck.e164,
        slot_type: slotType,
        registered_by_email: user?.email || null,
        payment_status: "pending",
        status: "active",
      });
      toast({
        title: waitsForApproval ? t("ap.received") : slotType === "main" ? t("comp.registeredAsMainToast") : t("comp.registeredAsReserveToast"),
        description: `${t("comp.registerFor")} „${registerFor.title}“`,
      });
      setRegisterFor(null);
      setRegPhone("");
      await onReload();
    } catch (e) {
      toast({ title: t("comp.errorRegistering"), description: serverPhoneText(e, t) || e.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  }

  // the participant unregisters himself; the server gives the place to the first reserve
  async function unregister(reg) {
    if (!window.confirm(`${reg.participant_name}: ${t("cf.confirmUnregister")}`)) return;
    try {
      await base44.entities.CompetitionRegistration.update(reg.id, { status: "cancelled" });
      toast({ title: t("comp.unregistered") });
      await onReload();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    }
  }

  const fmtDateTime = (d) => (d ? new Date(d).toLocaleString(locale, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

  return (
    <div className="space-y-3" data-testid="comp-finder">
      <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-3 shadow-sm space-y-3">
        <style>{`
          .cf-cal .rdp { margin: 0 auto; }
          .cf-cal .rdp-day_hasEvent { font-weight: 700; }
          .dark .cf-cal .rdp { color: hsl(var(--foreground)); }
          .dark .cf-cal .rdp-day_outside { opacity: 0.4; }
          ${MARK_CSS}
        `}</style>
        <div className="cf-cal">
          <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground mb-1 flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> {t("cf.pickDate")}</p>
          <DayPicker
            mode="single"
            selected={date}
            onSelect={(d) => {
              // v6.088 — picking a day loads its competitions at once, under the filter that is APPLIED now (at first: no
              // filter). A country / region chosen in the lists below is used only after "Приложи" is pressed.
              setDate(d || null);
              setApplied((cur) => ({ ...cur, date: d || null }));
            }}
            {...markProps(eventDays)}
            locale={getDateFnsLocale(lang)}
            weekStartsOn={1}
            className="rdp"
          />
          <CalendarLegend />
        </div>
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-muted-foreground">
            <Filter className="w-3.5 h-3.5" /> {t("comp.filterByLocation")}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select value={country} onChange={(e) => { setCountry(e.target.value); setRegion(""); }} className={SELECT_CLS} aria-label={t("comp.allCountries")}>
              <option value="">{t("comp.allCountries")}</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
            <select value={region} onChange={(e) => setRegion(e.target.value)} disabled={!country} className={SELECT_CLS} aria-label={t("comp.allRegions")}>
              <option value="">{t("comp.allRegions")}</option>
              {regionList.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={apply} className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px] flex-1" data-testid="cf-apply">{t("cf.apply")}</Button>
            {(country || region) && (
              <button type="button" onClick={() => { setCountry(""); setRegion(""); }} className="text-xs text-cyan-600 hover:underline dark:text-cyan-400">{t("comp.clearFilter")}</button>
            )}
          </div>
        </div>
      </div>

      {applied.date && (
        <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground capitalize">
          {applied.date.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        </p>
      )}

      {found.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <Trophy className="w-12 h-12 text-slate-200 mb-3" />
          <p className="text-slate-400 text-sm" data-testid="cf-none">{t("cf.none")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {found.map((c) => {
            const wb = wbOf(c);
            const n = counts(registrations, c.id);
            const mainFull = n.main >= c.max_participants;
            const allFull = !needsApproval(c) && mainFull && n.reserve >= (c.max_reserves || 0);
            const mine = matchRegistrations(registrations, c.id, user);
            const finished = competitionFinished(c);
            const live = canFollow(c, wb, registrations, user, isAdmin);
            return (
              <div key={c.id} className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm space-y-3" data-testid="cf-card">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-bold text-slate-800 dark:text-foreground">{c.title}</h2>
                    <p className="text-xs text-slate-400 mt-0.5">{c.water_body_name || wb?.name || t("comp.waterBody")}{wb && (wb.region || wb.country) ? ` · ${[wb.region, wb.country].filter(Boolean).join(", ")}` : ""}</p>
                  </div>
                  {!isVisibleAll(c) && (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-full bg-slate-100 text-slate-600 dark:bg-accent dark:text-muted-foreground whitespace-nowrap" data-testid="cf-hidden"><EyeOff className="w-3 h-3" /> {t("cf.hidden")}</span>
                  )}
                </div>
                <SponsorBanners value={c.sponsor_banners} />
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-500 dark:text-muted-foreground">
                  <div className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> {fmtDateTime(c.date)}</div>
                  <div className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> {t("comp.participants")}: {n.main}/{c.max_participants}</div>
                  <div className="flex items-center gap-1.5"><Medal className="w-3.5 h-3.5" /> {t("comp.reserves")}: {n.reserve}/{c.max_reserves ?? 0}</div>
                  {c.prize_fund && <div className="flex items-center gap-1.5"><Trophy className="w-3.5 h-3.5" /> {t("comp.prizeFund")}: {c.prize_fund}</div>}
                  {c.fee > 0 && <div className="text-emerald-600 dark:text-emerald-400 font-medium">{t("comp.fee")}: {c.fee}</div>}
                </div>
                {c.conditions && <p className="text-xs text-slate-500 dark:text-muted-foreground whitespace-pre-line line-clamp-4">{c.conditions}</p>}

                {mine.length > 0 && (
                  <div className="space-y-1.5">
                    {mine.map((r) => (
                      <div key={r.id} className="flex items-start justify-between gap-2">
                        <span className={`text-xs px-2 py-1 rounded-full font-medium flex items-center gap-1 min-w-0 ${slotOf(r) === "main" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" : "bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400"}`}>
                          {slotOf(r) === "main" && r.approval !== "pending" ? <CheckCircle2 className="w-3 h-3 shrink-0" /> : <Clock className="w-3 h-3 shrink-0" />}
                          <span className="truncate">{r.participant_name} — {r.approval === "pending" ? t("ap.waiting") : slotOf(r) === "main" ? t("comp.registeredAsMain") : t("comp.registeredAsReserve")}</span>
                        </span>
                        {!finished && <Button variant="outline" size="sm" onClick={() => unregister(r)} className="min-h-[40px] text-xs shrink-0">{t("comp.unregister")}</Button>}
                      </div>
                    ))}
                    {finished ? <p className="text-[11px] text-slate-400" data-testid="cf-finished">{t("comp.finishedNoUnregister")}</p> : mine.some((r) => slotOf(r) === "reserve") && <p className="text-[11px] text-slate-400">{t("cf.reserveInfo")}</p>}
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  {c.status !== "open" ? (
                    <span className="text-xs text-slate-400 self-center">{t("comp.registrationClosedLabel")}</span>
                  ) : allFull ? (
                    <span className="text-xs text-slate-400 self-center">{mine.length === 0 ? t("comp.allFull") : t("comp.allFullCantAddMore")}</span>
                  ) : (
                    <Button onClick={() => openRegister(c)} className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px] w-full" data-testid="cf-register">
                      {mine.length > 0 ? t("comp.registerAnother") : t("comp.register")} {mainFull ? t("comp.asReserve") : ""}
                    </Button>
                  )}
                  {live ? (
                    <Button onClick={() => onOpen(c.id)} variant="outline" className="min-h-[44px] w-full border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-900/10" data-testid="cf-live">
                      <Radio className="w-4 h-4 mr-1.5" /> {t("cf.live")}
                    </Button>
                  ) : (
                    <span className="text-[11px] text-slate-400 inline-flex items-center gap-1 self-center" data-testid="cf-live-locked"><Lock className="w-3 h-3 shrink-0" /> {t("cf.liveLocked")}</span>
                  )}
                </div>
                {mine.length === 0 && c.status === "open" && !allFull && <p className="text-[11px] text-slate-400">{t("cf.reserveInfo")}</p>}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!registerFor} onOpenChange={(o) => !o && setRegisterFor(null)}>
        <DialogContent>
          <DialogSaveBar
            title={<>{t("comp.registerFor")} „{registerFor?.title}“</>}
            onSave={handleRegister}
            onCancel={() => setRegisterFor(null)}
            saving={submitting}
            saveLabel={t("comp.register")}
          />
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("comp.fullName")} *</Label>
              <Input value={regName} onChange={(e) => setRegName(e.target.value)} name="participant_name" autoComplete="name" className="min-h-[44px]" />
            </div>
            <div className="space-y-1.5">
              <Label>{t("comp.phone")} *</Label>
              <Input value={regPhone} onChange={(e) => setRegPhone(e.target.value)} type="tel" inputMode="tel" name="participant_phone" autoComplete="tel" placeholder="+49 171 4826059" className="min-h-[44px]" />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
