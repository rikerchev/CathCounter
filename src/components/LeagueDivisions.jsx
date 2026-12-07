import React, { useState } from "react";
import { ArrowUpCircle, ArrowDownCircle } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { useLeagueData } from "@/components/LeagueBoard";
import { parseLeagueConfig, leagueCompsFor, divisionMoves, seriesLeagues } from "@/lib/league";

// v6.053 — divisions: the leagues of one series (seasons and divisions of one tournament) and the move of the best / the worst
// participants (teams) between the divisions: the organizer registers them in the league of the next season he chooses.
const SELECT_CLS = "h-9 flex-1 min-w-[10rem] rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-border";
const fill = (s, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);

function Moves({ title, icon, rows, kind, targets, onWrite, tag }) {
  const { t } = useLanguage();
  const [target, setTarget] = useState("");
  return (
    <div className="space-y-1" data-testid={`div-${tag}`}>
      <p className="text-xs font-bold text-slate-700 dark:text-foreground flex items-center gap-1">{icon} {title} ({rows.length})</p>
      {rows.length === 0 ? <p className="text-xs text-slate-400">{t("lg.div.none")}</p> : (
        <p className="text-sm text-slate-700 dark:text-foreground" data-testid={`div-${tag}-names`}>{rows.map((r) => `${r.rank}. ${r.name}`).join(", ")}</p>
      )}
      {rows.length > 0 && (
        targets.length === 0 ? <p className="text-[11px] text-slate-400">{t("lg.div.noTargets")}</p> : (
          <div className="flex flex-wrap gap-2 items-center">
            <select className={SELECT_CLS} value={target} onChange={(e) => setTarget(e.target.value)} data-testid={`div-${tag}-target`}>
              <option value="">{t("lg.div.pick")}</option>
              {targets.map((x) => <option key={x.league.id} value={x.league.id}>{x.cfg.season || "—"} · {fill(t("lg.div.levelRow"), { level: x.cfg.level || "—" })} · {x.league.name}</option>)}
            </select>
            <Button size="sm" variant="outline" disabled={!target} onClick={() => onWrite(kind, rows, target)} className="min-h-[36px] text-xs" data-testid={`div-${tag}-write`}>{t("lg.div.write")}</Button>
          </div>
        )
      )}
    </div>
  );
}

export default function LeagueDivisions({ league, allLeagues, user, reloadKey = 0 }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const data = useLeagueData(league, reloadKey);
  const cfg = parseLeagueConfig(league.config);
  const [msg, setMsg] = useState("");
  const series = seriesLeagues(league, allLeagues);
  if (!cfg.series) return null;
  const rounds = leagueCompsFor(league, data.records || [], data.comps);
  const mv = divisionMoves(league, rounds, data.regs, Date.now(), data.members || []);
  const admin = user && (user.role === "admin" || (user.roles || []).includes("admin"));
  // the leagues of the series the user can register people in (his own, or any for the administrator), not this one
  const targets = series.filter((x) => x.league.id !== league.id && (admin || x.league.created_by_id === user?.id));
  const complete = [mv.individual, mv.team].filter(Boolean).every((m) => m.complete);

  async function write(kind, rows, targetId) {
    let ok = 0;
    let skip = 0;
    for (const r of rows) {
      try { await base44.entities.LeagueMember.create({ league_id: targetId, kind, name: r.name }); ok += 1; } catch { skip += 1; }
    }
    const text = fill(t("lg.div.written"), { ok, skip });
    setMsg(text);
    toast({ title: text });
  }
  const sections = [mv.individual, mv.team].filter(Boolean);
  const targetOpen = targets.some((x) => x.cfg.registration !== "season");
  return (
    <div className="rounded-xl border border-slate-100 dark:border-border p-3 space-y-3" data-testid="league-divisions">
      <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.div.moves")}</p>
      <div data-testid="div-series" className="text-[11px] text-slate-500 space-y-0.5">
        <p className="font-medium">{t("lg.div.seriesList")}: {cfg.series}</p>
        {series.map((x) => <p key={x.league.id}>{x.cfg.season || "—"} · {fill(t("lg.div.levelRow"), { level: x.cfg.level || "—" })} · {x.league.name}{x.league.id === league.id ? " ◀" : ""}</p>)}
      </div>
      {!complete && <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="div-provisional">{t("lg.div.provisional")}</p>}
      {sections.map((m) => (
        <div key={m.kind} className="space-y-2">
          {sections.length > 1 && <p className="text-[11px] font-bold text-slate-500">{m.kind === "team" ? t("lg.teamTitle") : t("lg.indTitle")}</p>}
          {cfg.level > 1 && <Moves tag={`${m.kind}-up`} title={t("lg.div.up")} icon={<ArrowUpCircle className="w-3.5 h-3.5 text-emerald-600" />} rows={m.up} kind={m.kind} targets={targets} onWrite={write} />}
          {cfg.relegate > 0 && <Moves tag={`${m.kind}-down`} title={t("lg.div.down")} icon={<ArrowDownCircle className="w-3.5 h-3.5 text-red-500" />} rows={m.down} kind={m.kind} targets={targets} onWrite={write} />}
          {m.tie && <p className="text-[11px] text-amber-700 dark:text-amber-400">{t("lg.div.tie")}</p>}
        </div>
      ))}
      {targetOpen && <p className="text-[11px] text-slate-400">{t("lg.div.targetOpen")}</p>}
      {msg && <p className="text-xs text-slate-600" data-testid="div-written">{msg}</p>}
    </div>
  );
}
