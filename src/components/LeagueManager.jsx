import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2, Loader2, ArrowUp, ArrowDown, Copy, Lock, UserPlus, X, Archive, ArchiveRestore, Mail } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import LeagueBoard from "@/components/LeagueBoard";
import ComposeMessageDialog from "@/components/ComposeMessageDialog";
import LeagueHistory from "@/components/LeagueHistory";
import LeagueDivisions from "@/components/LeagueDivisions";
import LeagueFinance, { FinanceForm } from "@/components/LeagueFinance";
import { RoundRequestForm, RoundSummary, AcceptOffer } from "@/components/LeagueRoundRequest";
import { hasRole } from "@/lib/roles";
import {
  LEAGUE_SYSTEMS, LEAGUE_STANDINGS, MAX_LEAGUE_ROUNDS, TIEBREAK_KEYS, leagueLocked, sameRules, parseLeagueConfig, stringifyLeagueConfig, parsePointsText, pointsText,
  leagueCompsFor, leagueWarnings,
} from "@/lib/league";

// v6.049 — the organizer of a league (a water body owner, a venue owner, an advertiser, the administrator): the settings of the
// league and its rounds. A round is either a competition of the organizer himself (added at once), or an INVITATION to a
// registered water body: its owner confirms it from his own page with one of his competitions (see Leagues.jsx).
// v6.094 — a visible outline on every field (in the dark theme the usual border was almost the same as the background, the fields looked like plain text)
const FIELD_CLS = "border-slate-300 bg-white dark:bg-slate-900 dark:border-slate-500 focus-visible:ring-cyan-500";
const SELECT_CLS = "h-10 w-full rounded-md border border-slate-300 bg-white px-2 text-sm shadow-sm dark:bg-slate-900 dark:border-slate-500";

const formOf = (l) => {
  const cfg = parseLeagueConfig(l ? l.config : null);
  return {
    id: l ? l.id : null, name: l ? l.name || "" : "", rounds_count: String(l ? l.rounds_count || 1 : 6), standing: cfg.standing, system: cfg.system, pointsText: pointsText(cfg.points), counting: cfg.counting, best: String(cfg.best),
    tbOrder: [...cfg.tiebreak, ...TIEBREAK_KEYS.filter((k) => !cfg.tiebreak.includes(k))], tbOn: cfg.tiebreak.slice(),
    registration: cfg.registration, lateJoin: cfg.lateJoin !== false,
    awards: cfg.awards.map((a) => ({ ...a })),
    finance: { fee: String(cfg.finance.fee || ""), teamFee: String(cfg.finance.teamFee || ""), currency: cfg.finance.currency, prizePct: String(cfg.finance.prizePct), prizesText: cfg.finance.prizes.join(", "), sponsors: cfg.finance.sponsors.map((x) => ({ name: x.name, amount: String(x.amount) })) },
    series: cfg.series, season: cfg.season, level: String(cfg.level), promote: String(cfg.promote), relegate: String(cfg.relegate),
  };
};

export default function LeagueManager({ league, user, onSaved, onDeleted, onCopied, allLeagues = [] }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [form, setForm] = useState(() => formOf(league));
  const [saving, setSaving] = useState(false);
  const [records, setRecords] = useState([]);
  const [comps, setComps] = useState([]);
  const [waterBodies, setWaterBodies] = useState([]);
  const [pickOwn, setPickOwn] = useState("");
  const [accepting, setAccepting] = useState(null); // v6.081 — the round whose offer is being accepted
  const [tick, setTick] = useState(0);
  const [members, setMembers] = useState([]);
  const [newMember, setNewMember] = useState({ kind: "player", name: "" });
  const [composing, setComposing] = useState(false); // v6.061 — a message to the participants of the league

  useEffect(() => { setForm(formOf(league)); }, [league && league.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useCallback(async () => {
    if (!league) return;
    try {
      const [recs, cs, wbs] = await Promise.all([
        base44.entities.LeagueRound.filter({ league_id: league.id }),
        base44.entities.Competition.list("-date", 200),
        base44.entities.WaterBody.list(),
      ]);
      setRecords((recs || []).sort((a, b) => (a.round_no || 0) - (b.round_no || 0)));
      setComps(cs || []);
      setWaterBodies((wbs || []).filter((w) => w.status === "approved"));
      try { setMembers((await base44.entities.LeagueMember.filter({ league_id: league.id })) || []); } catch { setMembers([]); }
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }, [league && league.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const planned = league ? Number(league.rounds_count) || 0 : 0;
  const live = records.filter((r) => r.status !== "declined");
  const nextNo = Math.max(0, ...records.map((r) => r.round_no || 0)) + 1;
  const inLeague = new Set(records.filter((r) => r.competition_id).map((r) => r.competition_id));
  const mine = comps.filter((c) => c.created_by_id === user?.id && c.status !== "cancelled" && !inLeague.has(c.id));
  const titleOf = (id) => (comps.find((c) => c.id === id) || {}).title || "";
  const warnings = league ? leagueWarnings(league, leagueCompsFor(league, records, comps)) : [];
  // v6.050 — the regulation is locked from the start of the season (the administrator can still change it)
  const admin = hasRole(user, "admin");
  const cfgNow = parseLeagueConfig(league ? league.config : null);
  const locked = !!league && leagueLocked(leagueCompsFor(league, records, comps));
  const rulesDisabled = locked && !admin;
  const moveTb = (k, dir) => setForm((f) => {
    const i = f.tbOrder.indexOf(k);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= f.tbOrder.length) return f;
    const next = f.tbOrder.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return { ...f, tbOrder: next };
  });
  const toggleTb = (k) => setForm((f) => ({ ...f, tbOn: f.tbOn.includes(k) ? f.tbOn.filter((x) => x !== k) : [...f.tbOn, k] }));

  async function save() {
    if (!form.name.trim()) { toast({ title: t("lg.nameRequired"), variant: "destructive" }); return; }
    const cfg = parseLeagueConfig(league ? league.config : null); // the identifiers of the participants / teams stay
    const payload = {
      name: form.name.trim(),
      rounds_count: Math.min(MAX_LEAGUE_ROUNDS, Math.max(1, Math.round(Number(form.rounds_count)) || 1)),
      config: stringifyLeagueConfig({ ...cfg, standing: form.standing, system: form.system, points: parsePointsText(form.pointsText), counting: form.counting, best: Number(form.best), tiebreak: form.tbOrder.filter((k) => form.tbOn.includes(k)), registration: form.registration, lateJoin: form.lateJoin, awards: form.awards.filter((a) => a.title.trim()), finance: { fee: form.finance.fee, teamFee: form.finance.teamFee, currency: form.finance.currency, prizePct: form.finance.prizePct, sponsors: form.finance.sponsors, prizes: parsePointsText(form.finance.prizesText) }, series: form.series, season: form.season, level: Number(form.level), promote: Number(form.promote), relegate: Number(form.relegate) }),
    };
    setSaving(true);
    try {
      const saved = form.id ? await base44.entities.League.update(form.id, payload) : await base44.entities.League.create(payload);
      toast({ title: t("lg.saved") });
      if (onSaved) await onSaved(saved || { ...payload, id: form.id });
      setTick((x) => x + 1);
    } catch (e) {
      toast({ title: t("lg.error"), description: /locked/i.test(e.message || "") ? t("lg.lockedError") : e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  // v6.050 — a new league with the same configuration (the rules; not the rounds and not the registry of participants / teams)
  async function copy() {
    if (!league) return;
    try {
      const rules = parseLeagueConfig(league.config);
      const created = await base44.entities.League.create({
        name: `${league.name} (${t("lg.copySuffix")})`,
        rounds_count: league.rounds_count,
        config: stringifyLeagueConfig({ ...rules, players: [], teams: [], version: 1, archived: false, awards: [], season: "" }), // v6.056: the series, the division and the fees are kept for the next season
      });
      toast({ title: t("lg.copied") });
      if (onCopied) await onCopied(created);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  async function saveConfig(cfg) {
    try {
      const saved = await base44.entities.League.update(league.id, { config: stringifyLeagueConfig(cfg) });
      if (onSaved) await onSaved(saved || { ...league, config: stringifyLeagueConfig(cfg) });
      setTick((x) => x + 1);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  async function remove() {
    if (!league || !window.confirm(t("lg.deleteConfirm"))) return;
    try {
      for (const r of records) {
        try { await base44.entities.LeagueRound.delete(r.id); } catch { /* not allowed for this record: the league is gone anyway */ }
      }
      await base44.entities.League.delete(league.id);
      if (onDeleted) await onDeleted(league);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  async function guard(fn) {
    try { await fn(); await reload(); setTick((x) => x + 1); } catch (e) { toast({ title: t("lg.error"), description: /archived/i.test(e.message || "") ? t("lg.arch.closedError") : e.message, variant: "destructive" }); }
  }

  const addMember = () => guard(async () => {
    if (!newMember.name.trim()) return;
    await base44.entities.LeagueMember.create({ league_id: league.id, kind: newMember.kind, name: newMember.name });
    setNewMember((m) => ({ ...m, name: "" }));
  });
  const removeMember = (m) => guard(async () => { await base44.entities.LeagueMember.delete(m.id); });

  const addOwn = () => guard(async () => {
    const c = comps.find((x) => x.id === pickOwn);
    if (!c) return;
    await base44.entities.LeagueRound.create({ league_id: league.id, round_no: nextNo, water_body_id: c.water_body_id, water_body_name: c.water_body_name || "", competition_id: c.id, status: "accepted" });
    await base44.entities.Competition.update(c.id, { league_id: league.id, league_round: String(nextNo) });
    setPickOwn("");
  });

  const renumber = (r, value) => guard(async () => {
    const n = Math.max(1, Math.min(MAX_LEAGUE_ROUNDS, Math.round(Number(value)) || 1));
    if (n === r.round_no) return;
    await base44.entities.LeagueRound.update(r.id, { round_no: n });
    if (r.competition_id && r.status === "accepted") { try { await base44.entities.Competition.update(r.competition_id, { league_round: String(n) }); } catch { /* the owner of the competition updates the hint himself */ } }
  });

  const removeRound = (r) => guard(async () => {
    await base44.entities.LeagueRound.delete(r.id);
    if (r.competition_id) { try { await base44.entities.Competition.update(r.competition_id, { league_id: "", league_round: "" }); } catch { /* somebody else's competition */ } }
  });

  const statusLabel = (r) => t(`lg.rs.${r.status}`);

  return (
    <div className="space-y-4" data-testid="league-manager">
      {league && <ComposeMessageDialog open={composing} onOpenChange={setComposing} scope="league" scopeId={league.id} scopeTitle={league.name} />}
      <div className="space-y-3 rounded-xl bg-slate-50 dark:bg-accent p-3" data-testid="league-form">
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <div>
            <label className="text-xs text-slate-500">{t("lg.name")}</label>
            <Input value={form.name} onChange={(e) => set({ name: e.target.value })} className={`${FIELD_CLS} min-h-[44px]`} data-testid="league-name" />
          </div>
          <div>
            <label className="text-xs text-slate-500">{t("lg.roundsCount")}</label>
            <Input type="number" min="1" max={MAX_LEAGUE_ROUNDS} value={form.rounds_count} onChange={(e) => set({ rounds_count: e.target.value })} className={`${FIELD_CLS} min-h-[44px]`} data-testid="league-rounds" />
          </div>
        </div>
        <div>
          <label className="text-xs text-slate-500">{t("lg.standing")}</label>
          <select className={SELECT_CLS} value={form.standing} onChange={(e) => set({ standing: e.target.value })} disabled={rulesDisabled} data-testid="league-standing">
            {LEAGUE_STANDINGS.map((k) => <option key={k} value={k}>{t(`lg.st.${k}`)}</option>)}
          </select>
          {form.standing !== "individual" && <p className="text-[11px] text-slate-400 mt-1">{t("lg.teamNote")}</p>}
        </div>
        <div>
          <label className="text-xs text-slate-500">{t("lg.system")}</label>
          <select className={SELECT_CLS} value={form.system} onChange={(e) => set({ system: e.target.value })} disabled={rulesDisabled} data-testid="league-system">
            {LEAGUE_SYSTEMS.map((k) => <option key={k} value={k}>{t(`lg.sys.${k}`)}</option>)}
          </select>
        </div>
        {form.system === "points" && (
          <div>
            <label className="text-xs text-slate-500">{t("lg.points")}</label>
            <Input value={form.pointsText} onChange={(e) => set({ pointsText: e.target.value })} disabled={rulesDisabled} className={`${FIELD_CLS} min-h-[44px]`} data-testid="league-points" />
            <p className="text-[11px] text-slate-400 mt-1">{t("lg.pointsHint")}</p>
          </div>
        )}
        <div>
          <label className="text-xs text-slate-500">{t("lg.counting")}</label>
          <div className="flex flex-wrap items-center gap-2">
            <select className={`${SELECT_CLS} max-w-[16rem]`} value={form.counting} onChange={(e) => set({ counting: e.target.value })} disabled={rulesDisabled} data-testid="league-counting">
              <option value="all">{t("lg.countAll")}</option>
              <option value="best">{t("lg.countBest")}</option>
            </select>
            {form.counting === "best" && (
              <label className="flex items-center gap-1.5 text-xs text-slate-500">
                {t("lg.countBestN")}
                <Input type="number" min="1" max={MAX_LEAGUE_ROUNDS} value={form.best} onChange={(e) => set({ best: e.target.value })} disabled={rulesDisabled} className={`${FIELD_CLS} min-h-[40px] w-20`} data-testid="league-best" />
              </label>
            )}
          </div>
        </div>
        <div data-testid="league-tiebreak">
          <label className="text-xs text-slate-500">{t("lg.tiebreak")}</label>
          <div className="space-y-1 mt-1">
            {form.tbOrder.map((k, i) => (
              <div key={k} className="flex items-center gap-2 rounded-lg bg-white dark:bg-card px-2 py-1" data-testid="tb-row">
                <input type="checkbox" checked={form.tbOn.includes(k)} onChange={() => toggleTb(k)} disabled={rulesDisabled} className="h-4 w-4 accent-cyan-600" data-testid={`tb-on-${k}`} />
                <span className={`flex-1 text-sm ${form.tbOn.includes(k) ? "text-slate-700 dark:text-foreground" : "text-slate-400 line-through"}`}>{i + 1}. {t(`lg.tb.${k}`)}</span>
                <Button type="button" size="sm" variant="ghost" disabled={rulesDisabled || i === 0} onClick={() => moveTb(k, -1)} aria-label={t("lg.moveUp")} data-testid={`tb-up-${k}`}><ArrowUp className="w-4 h-4" /></Button>
                <Button type="button" size="sm" variant="ghost" disabled={rulesDisabled || i === form.tbOrder.length - 1} onClick={() => moveTb(k, 1)} aria-label={t("lg.moveDown")} data-testid={`tb-down-${k}`}><ArrowDown className="w-4 h-4" /></Button>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">{t("lg.tieEnd")}</p>
        </div>
        <div>
          <label className="text-xs text-slate-500">{t("lg.registration")}</label>
          <select className={SELECT_CLS} value={form.registration} onChange={(e) => set({ registration: e.target.value })} disabled={rulesDisabled} data-testid="league-registration">
            <option value="open">{t("lg.reg.open")}</option>
            <option value="season">{t("lg.reg.season")}</option>
          </select>
          {form.registration === "season" && (
            <label className="flex items-center gap-2 text-sm mt-2 text-slate-700 dark:text-foreground">
              <input type="checkbox" checked={form.lateJoin} onChange={(e) => set({ lateJoin: e.target.checked })} disabled={rulesDisabled} className="h-4 w-4 accent-cyan-600" data-testid="league-latejoin" />
              {t("lg.lateJoin")}
            </label>
          )}
          <p className="text-[11px] text-slate-400 mt-1">{form.registration === "season" ? t("lg.reg.seasonHint") : t("lg.reg.openHint")}</p>
        </div>
        <FinanceForm form={form} set={set} />
        <div className="space-y-2" data-testid="league-awards-form">
          <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{t("lg.aw.edit")}</p>
          {form.awards.map((a, i) => (
            <div key={i} className="flex gap-2" data-testid="award-edit-row">
              <Input value={a.title} onChange={(e) => set({ awards: form.awards.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} maxLength={60} placeholder={t("lg.aw.titlePh")} className={`${FIELD_CLS} min-h-[40px]`} data-testid="award-title" />
              <Input value={a.winner} onChange={(e) => set({ awards: form.awards.map((x, j) => (j === i ? { ...x, winner: e.target.value } : x)) })} maxLength={80} placeholder={t("lg.aw.winnerPh")} className={`${FIELD_CLS} min-h-[40px]`} data-testid="award-winner" />
              <Button type="button" size="sm" variant="ghost" onClick={() => set({ awards: form.awards.filter((_, j) => j !== i) })} aria-label={t("lg.memberRemove")}><X className="w-4 h-4" /></Button>
            </div>
          ))}
          {form.awards.length < 20 && <Button type="button" size="sm" variant="outline" onClick={() => set({ awards: [...form.awards, { title: "", winner: "" }] })} className="min-h-[36px] text-xs" data-testid="award-add"><Plus className="w-3.5 h-3.5 mr-1" /> {t("lg.aw.addRow")}</Button>}
          <p className="text-[11px] text-slate-400">{t("lg.aw.hint")}</p>
        </div>
        <div className="space-y-2" data-testid="league-division-form">
          <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{t("lg.div.title")}</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label className="text-xs text-slate-500">{t("lg.div.series")}</label>
              <Input value={form.series} onChange={(e) => set({ series: e.target.value })} maxLength={60} className={`${FIELD_CLS} min-h-[40px]`} data-testid="league-series" />
            </div>
            <div>
              <label className="text-xs text-slate-500">{t("lg.div.season")}</label>
              <Input value={form.season} onChange={(e) => set({ season: e.target.value })} maxLength={30} className={`${FIELD_CLS} min-h-[40px]`} data-testid="league-season" />
            </div>
            <div>
              <label className="text-xs text-slate-500">{t("lg.div.level")}</label>
              <Input type="number" min="0" max="9" value={form.level} onChange={(e) => set({ level: e.target.value })} className={`${FIELD_CLS} min-h-[40px]`} data-testid="league-level" />
            </div>
            <div>
              <label className="text-xs text-slate-500">{t("lg.div.promote")}</label>
              <Input type="number" min="0" max="20" value={form.promote} onChange={(e) => set({ promote: e.target.value })} className={`${FIELD_CLS} min-h-[40px]`} data-testid="league-promote" />
            </div>
            <div>
              <label className="text-xs text-slate-500">{t("lg.div.relegate")}</label>
              <Input type="number" min="0" max="20" value={form.relegate} onChange={(e) => set({ relegate: e.target.value })} className={`${FIELD_CLS} min-h-[40px]`} data-testid="league-relegate" />
            </div>
          </div>
          <p className="text-[11px] text-slate-400">{t("lg.div.hint")}</p>
        </div>
        <p className="text-[11px] text-slate-400">{t("lg.missedHint")}</p>
        {league && <p className="text-[11px] text-slate-500" data-testid="league-version">{t("lg.version")}: {cfgNow.version}</p>}
        {cfgNow.archived && <p className="text-xs text-slate-600 dark:text-muted-foreground flex items-start gap-1" data-testid="league-archived-note"><Archive className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {t("lg.arch.note")}</p>}
        {!cfgNow.archived && league && <p className="text-[11px] text-slate-400">{t("lg.arch.hint")}</p>}
        {locked && (
          <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1" data-testid="league-locked"><Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {admin ? t("lg.lockedAdmin") : t("lg.locked")}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {league && (
            <Button type="button" variant="outline" onClick={() => saveConfig({ ...cfgNow, archived: !cfgNow.archived })} className="min-h-[44px]" data-testid="league-archive-btn">
              {cfgNow.archived ? <ArchiveRestore className="w-4 h-4 mr-1" /> : <Archive className="w-4 h-4 mr-1" />} {cfgNow.archived ? t("lg.arch.restore") : t("lg.arch.archive")}
            </Button>
          )}
          <Button onClick={save} disabled={saving} className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px]" data-testid="league-save">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t("lg.save")}
          </Button>
          {league && (
            <Button variant="outline" onClick={() => setComposing(true)} className="min-h-[44px]" data-testid="league-compose">
              <Mail className="w-4 h-4 mr-1" /> {t("inb.compose")}
            </Button>
          )}
          {league && (
            <Button variant="outline" onClick={copy} className="min-h-[44px]" data-testid="league-copy">
              <Copy className="w-4 h-4 mr-1" /> {t("lg.copy")}
            </Button>
          )}
          {league && (
            <Button variant="outline" onClick={remove} className="min-h-[44px] text-red-600" data-testid="league-delete">
              <Trash2 className="w-4 h-4 mr-1" /> {t("lg.delete")}
            </Button>
          )}
        </div>
      </div>

      {!league && <p className="text-xs text-slate-400">{t("lg.saveFirst")}</p>}

      {league && (
        <div className="space-y-2" data-testid="league-rounds-box">
          <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.rounds")} ({live.length}/{planned})</p>
          {records.length === 0 && <p className="text-xs text-slate-400">{t("lg.noLinked")}</p>}
          {records.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 dark:bg-accent p-2" data-testid="league-linked">
              <label className="text-xs text-slate-500 shrink-0">{t("lg.roundNo")}</label>
              <Input type="number" min="1" max={MAX_LEAGUE_ROUNDS} defaultValue={r.round_no || ""} onBlur={(e) => renumber(r, e.target.value)} className={`${FIELD_CLS} min-h-[36px] w-16 text-sm`} data-testid="league-round-no" />
              <div className="flex-1 min-w-0">
                <p className="truncate text-sm text-slate-700 dark:text-foreground">{r.water_body_name || t("lg.waterBody")}{r.competition_id ? ` · ${titleOf(r.competition_id) || "…"}` : ""}</p>
                <p className={`text-[11px] ${r.status === "accepted" ? "text-emerald-600" : r.status === "declined" ? "text-red-500" : "text-amber-600"}`} data-testid="league-round-status">{statusLabel(r)}</p>
                <RoundSummary r={r} />
              </div>
              {r.status === "offered" && accepting !== r.id && (
                <Button size="sm" onClick={() => setAccepting(r.id)} className="bg-emerald-600 hover:bg-emerald-700 min-h-[34px] text-xs shrink-0" data-testid="league-accept-offer">{t("lg.req.accept")}</Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => removeRound(r)} className="shrink-0" aria-label={t("lg.unlink")} title={t("lg.unlink")} data-testid="league-unlink"><Trash2 className="w-4 h-4" /></Button>
              {r.status === "offered" && accepting === r.id && (
                <AcceptOffer league={league} round={r} comps={comps} onCancel={() => setAccepting(null)} onDone={async () => { setAccepting(null); await reload(); setTick((x) => x + 1); }} />
              )}
            </div>
          ))}
          {live.length < planned ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <select className={SELECT_CLS} value={pickOwn} onChange={(e) => setPickOwn(e.target.value)} data-testid="league-pick">
                  <option value="">{t("lg.pickOwn")}</option>
                  {mine.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
                <Button onClick={addOwn} disabled={!pickOwn} variant="outline" className="min-h-[40px] shrink-0" data-testid="league-link"><Plus className="w-4 h-4" /></Button>
              </div>
              <p className="text-[11px] text-slate-400">{t("lg.pickOwnHint")} <Link to="/water-body-management" className="text-cyan-600 underline">{t("nav.traderWaterBodies")}</Link></p>
              <RoundRequestForm league={league} waterBodies={waterBodies} userId={user?.id} comps={comps} nextNo={nextNo} onSent={async () => { await reload(); setTick((x) => x + 1); }} />
            </div>
          ) : <p className="text-xs text-slate-400">{t("lg.full")}</p>}
          {warnings.map((w) => <p key={w} className="text-xs text-amber-700 dark:text-amber-400" data-testid="league-warning">{t(`lg.w.${w}`)}</p>)}
        </div>
      )}

      {league && <LeagueFinance league={league} reloadKey={tick} />}

      {league && cfgNow.series && <LeagueDivisions league={league} allLeagues={allLeagues} user={user} reloadKey={tick} />}

      {league && form.registration === "season" && (
        <div className="rounded-xl border border-slate-100 dark:border-border p-3 space-y-2" data-testid="league-members">
          <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.members")} ({members.length})</p>
          {members.length === 0 && <p className="text-xs text-slate-400">{t("lg.noMembers")}</p>}
          {members.map((m) => (
            <div key={m.id} className="flex items-center gap-2 text-sm" data-testid="member-row">
              <span className="text-[10px] uppercase rounded bg-slate-100 dark:bg-accent px-1.5 py-0.5 text-slate-500">{m.kind === "team" ? t("team.teamWord") : t("lg.player")}</span>
              <span className="flex-1 min-w-0 truncate text-slate-700 dark:text-foreground">{m.name}</span>
              <Button size="sm" variant="ghost" onClick={() => removeMember(m)} aria-label={t("lg.memberRemove")} data-testid="member-remove"><X className="w-4 h-4" /></Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {form.standing !== "individual" && (
              <select className={`${SELECT_CLS} w-28`} value={newMember.kind} onChange={(e) => setNewMember((m) => ({ ...m, kind: e.target.value }))} data-testid="member-kind">
                <option value="player">{t("lg.player")}</option>
                <option value="team">{t("team.teamWord")}</option>
              </select>
            )}
            <Input value={newMember.name} onChange={(e) => setNewMember((m) => ({ ...m, name: e.target.value }))} placeholder={t("lg.memberName")} className={`${FIELD_CLS} min-h-[40px] flex-1 min-w-[10rem]`} data-testid="member-name" />
            <Button size="sm" onClick={addMember} disabled={!newMember.name.trim()} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]" data-testid="member-add"><UserPlus className="w-4 h-4 mr-1" /> {t("lg.memberAdd")}</Button>
          </div>
        </div>
      )}

      {league && (
        <div className="rounded-xl border border-slate-100 dark:border-border p-3">
          <LeagueBoard league={league} reloadKey={tick} onSaveConfig={saveConfig} />
        </div>
      )}

      {league && (
        <div className="rounded-xl border border-slate-100 dark:border-border p-3">
          <LeagueHistory leagueId={league.id} reloadKey={tick} />
        </div>
      )}
    </div>
  );
}
