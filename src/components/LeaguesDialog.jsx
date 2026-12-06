import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Trophy, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import LeagueBoard from "@/components/LeagueBoard";
import {
  LEAGUE_SYSTEMS, LEAGUE_STANDINGS, MAX_LEAGUE_ROUNDS, parseLeagueConfig, stringifyLeagueConfig, parsePointsText, pointsText,
  leagueRoundsOf, nextLeagueRound, leagueWarnings,
} from "@/lib/league";

// v6.048 — CatchCount League for the organizer: create / change a league (name, number of rounds, kind of the general
// standing, the system of points, counting of the results), link his competitions to it as rounds and see the standing.
const SELECT_CLS = "h-10 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-border";

const blank = () => ({ id: null, name: "", rounds_count: "6", ...formOf(parseLeagueConfig(null)) });
function formOf(cfg) {
  return { standing: cfg.standing, system: cfg.system, pointsText: pointsText(cfg.points), counting: cfg.counting, best: String(cfg.best) };
}
const toForm = (l) => ({ id: l.id, name: l.name || "", rounds_count: String(l.rounds_count || 1), ...formOf(parseLeagueConfig(l.config)) });

export default function LeaguesDialog({ open, onClose, comps, user, isAdmin, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [leagues, setLeagues] = useState([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pick, setPick] = useState("");
  const [tick, setTick] = useState(0);

  const loadLeagues = useCallback(async () => {
    setLoading(true);
    try {
      const all = await base44.entities.League.list("-created_date", 200);
      setLeagues((all || []).filter((l) => isAdmin || l.created_by_id === user?.id));
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (open) { loadLeagues(); setForm(null); } }, [open, loadLeagues]);

  const selected = form && form.id ? leagues.find((l) => l.id === form.id) || null : null;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const leagueIds = new Set(leagues.map((l) => l.id));
  const linked = selected ? leagueRoundsOf(selected, comps) : [];
  const free = (comps || []).filter((c) => c.status !== "cancelled" && (!c.league_id || !leagueIds.has(c.league_id)));
  const planned = selected ? Number(selected.rounds_count) || 0 : 0;

  async function save() {
    if (!form.name.trim()) { toast({ title: t("lg.nameRequired"), variant: "destructive" }); return; }
    const payload = {
      name: form.name.trim(),
      rounds_count: Math.min(MAX_LEAGUE_ROUNDS, Math.max(1, Math.round(Number(form.rounds_count)) || 1)),
      config: stringifyLeagueConfig({
        standing: form.standing, system: form.system, points: parsePointsText(form.pointsText), counting: form.counting, best: Number(form.best),
      }),
    };
    setSaving(true);
    try {
      const saved = form.id ? await base44.entities.League.update(form.id, payload) : await base44.entities.League.create(payload);
      toast({ title: t("lg.saved") });
      await loadLeagues();
      setForm(toForm({ ...payload, id: form.id || saved?.id }));
      setTick((x) => x + 1);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!selected || !window.confirm(t("lg.deleteConfirm"))) return;
    try {
      for (const c of linked) await base44.entities.Competition.update(c.id, { league_id: "", league_round: "" });
      await base44.entities.League.delete(selected.id);
      setForm(null);
      await loadLeagues();
      if (onChanged) await onChanged();
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  async function link() {
    if (!selected || !pick) return;
    try {
      await base44.entities.Competition.update(pick, { league_id: selected.id, league_round: String(nextLeagueRound(selected, comps)) });
      setPick("");
      if (onChanged) await onChanged();
      setTick((x) => x + 1);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  async function unlink(c) {
    try {
      await base44.entities.Competition.update(c.id, { league_id: "", league_round: "" });
      if (onChanged) await onChanged();
      setTick((x) => x + 1);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  async function renumber(c, value) {
    const n = Math.max(1, Math.min(MAX_LEAGUE_ROUNDS, Math.round(Number(value)) || 1));
    if (String(n) === String(c.league_round)) return;
    try {
      await base44.entities.Competition.update(c.id, { league_round: String(n) });
      if (onChanged) await onChanged();
      setTick((x) => x + 1);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  const warnings = selected ? leagueWarnings(selected, comps) : [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-500" /> {t("lg.manage")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4" data-testid="leagues-dialog">
          <div className="flex flex-wrap gap-2 items-center">
            {loading && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
            {leagues.map((l) => (
              <Button key={l.id} size="sm" variant={form && form.id === l.id ? "default" : "outline"} onClick={() => { setForm(toForm(l)); setPick(""); }} className="min-h-[36px] text-xs" data-testid="league-chip">
                {l.name}
              </Button>
            ))}
            <Button size="sm" variant="outline" onClick={() => setForm(blank())} className="min-h-[36px] text-xs" data-testid="league-new">
              <Plus className="w-3.5 h-3.5 mr-1" /> {t("lg.new")}
            </Button>
          </div>
          {!loading && leagues.length === 0 && !form && <p className="text-xs text-slate-400">{t("lg.none")}</p>}

          {form && (
            <div className="space-y-3 rounded-xl bg-slate-50 dark:bg-accent p-3" data-testid="league-form">
              <div className="grid grid-cols-[1fr_7rem] gap-2">
                <div>
                  <label className="text-xs text-slate-500">{t("lg.name")}</label>
                  <Input value={form.name} onChange={(e) => set({ name: e.target.value })} className="min-h-[44px]" data-testid="league-name" />
                </div>
                <div>
                  <label className="text-xs text-slate-500">{t("lg.roundsCount")}</label>
                  <Input type="number" min="1" max={MAX_LEAGUE_ROUNDS} value={form.rounds_count} onChange={(e) => set({ rounds_count: e.target.value })} className="min-h-[44px]" data-testid="league-rounds" />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500">{t("lg.standing")}</label>
                <select className={SELECT_CLS} value={form.standing} onChange={(e) => set({ standing: e.target.value })} data-testid="league-standing">
                  {LEAGUE_STANDINGS.map((k) => <option key={k} value={k}>{t(`lg.st.${k}`)}</option>)}
                </select>
                {form.standing !== "individual" && <p className="text-[11px] text-slate-400 mt-1">{t("lg.teamNote")}</p>}
              </div>
              <div>
                <label className="text-xs text-slate-500">{t("lg.system")}</label>
                <select className={SELECT_CLS} value={form.system} onChange={(e) => set({ system: e.target.value })} data-testid="league-system">
                  {LEAGUE_SYSTEMS.map((k) => <option key={k} value={k}>{t(`lg.sys.${k}`)}</option>)}
                </select>
              </div>
              {form.system === "points" && (
                <div>
                  <label className="text-xs text-slate-500">{t("lg.points")}</label>
                  <Input value={form.pointsText} onChange={(e) => set({ pointsText: e.target.value })} className="min-h-[44px]" data-testid="league-points" />
                  <p className="text-[11px] text-slate-400 mt-1">{t("lg.pointsHint")}</p>
                </div>
              )}
              <div>
                <label className="text-xs text-slate-500">{t("lg.counting")}</label>
                <div className="flex flex-wrap items-center gap-2">
                  <select className={`${SELECT_CLS} max-w-[16rem]`} value={form.counting} onChange={(e) => set({ counting: e.target.value })} data-testid="league-counting">
                    <option value="all">{t("lg.countAll")}</option>
                    <option value="best">{t("lg.countBest")}</option>
                  </select>
                  {form.counting === "best" && (
                    <label className="flex items-center gap-1.5 text-xs text-slate-500">
                      {t("lg.countBestN")}
                      <Input type="number" min="1" max={MAX_LEAGUE_ROUNDS} value={form.best} onChange={(e) => set({ best: e.target.value })} className="min-h-[40px] w-20" data-testid="league-best" />
                    </label>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-slate-400">{t("lg.missedHint")}</p>
              <div className="flex gap-2">
                <Button onClick={save} disabled={saving} className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px]" data-testid="league-save">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t("lg.save")}
                </Button>
                {selected && (
                  <Button variant="outline" onClick={remove} className="min-h-[44px] text-red-600" data-testid="league-delete">
                    <Trash2 className="w-4 h-4 mr-1" /> {t("lg.delete")}
                  </Button>
                )}
              </div>
            </div>
          )}

          {form && !selected && <p className="text-xs text-slate-400">{t("lg.saveFirst")}</p>}

          {selected && (
            <div className="space-y-2" data-testid="league-rounds-box">
              <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.rounds")} ({linked.length}/{planned})</p>
              {linked.length === 0 && <p className="text-xs text-slate-400">{t("lg.noLinked")}</p>}
              {linked.map((c) => (
                <div key={c.id} className="flex items-center gap-2 rounded-lg bg-slate-50 dark:bg-accent p-2" data-testid="league-linked">
                  <label className="text-xs text-slate-500 shrink-0">{t("lg.roundNo")}</label>
                  <Input type="number" min="1" max={MAX_LEAGUE_ROUNDS} defaultValue={c.league_round || ""} onBlur={(e) => renumber(c, e.target.value)} className="min-h-[36px] w-16 text-sm" data-testid="league-round-no" />
                  <span className="flex-1 min-w-0 truncate text-sm text-slate-700 dark:text-foreground">{c.title}</span>
                  <Button size="sm" variant="ghost" onClick={() => unlink(c)} className="shrink-0" aria-label={t("lg.unlink")} title={t("lg.unlink")} data-testid="league-unlink"><Trash2 className="w-4 h-4" /></Button>
                </div>
              ))}
              {linked.length < planned ? (
                <div className="flex gap-2">
                  <select className={SELECT_CLS} value={pick} onChange={(e) => setPick(e.target.value)} data-testid="league-pick">
                    <option value="">{t("lg.pickComp")}</option>
                    {free.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                  <Button onClick={link} disabled={!pick} variant="outline" className="min-h-[40px] shrink-0" data-testid="league-link"><Plus className="w-4 h-4" /></Button>
                </div>
              ) : <p className="text-xs text-slate-400">{t("lg.full")}</p>}
              {warnings.map((w) => <p key={w} className="text-xs text-amber-700 dark:text-amber-400" data-testid="league-warning">{t(`lg.w.${w}`)}</p>)}
            </div>
          )}

          {selected && (
            <div className="rounded-xl border border-slate-100 dark:border-border p-3">
              <LeagueBoard league={selected} comps={comps} reloadKey={tick} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="min-h-[44px]">{t("comp.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
