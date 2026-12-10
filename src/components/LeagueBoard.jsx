import React, { useEffect, useMemo, useState } from "react";
import { Trophy, Fingerprint } from "lucide-react";
import { Button } from "@/components/ui/button";
import LeagueIdentities from "@/components/LeagueIdentities";
import { base44 } from "@/api/base44Client";
import { useLanguage } from "@/lib/i18n";
import { leagueStandings, leagueProgress, leagueTitleCalc, leagueAwards, parseLeagueConfig, leagueCompsFor, activeMembers } from "@/lib/league";
import LeagueChart from "@/components/LeagueChart";
import LeagueTitle from "@/components/LeagueTitle";
import LeagueAwards from "@/components/LeagueAwards";

// v6.048 — the general standing(s) of a league: individual and/or team. The rounds (accepted LeagueRound records), their
// competitions and registrations are loaded here, so the standing is always computed from the current results.
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

// the accepted rounds of the league, their competitions and the registrations of them
export function useLeagueData(league, reloadKey) {
  const [data, setData] = useState({ comps: [], regs: [], loaded: false });
  const id = league ? league.id : "";
  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    (async () => {
      let records = [];
      let members = [];
      try { records = (await base44.entities.LeagueRound.filter({ league_id: id })) || []; } catch { records = []; }
      try { members = activeMembers((await base44.entities.LeagueMember.filter({ league_id: id })) || []); } catch { members = []; } // v6.102 - a waiting registration is not in the standing
      const comps = [];
      const regs = [];
      for (const r of records.filter((x) => x.status === "accepted" && x.competition_id)) {
        try {
          const c = await base44.entities.Competition.get(r.competition_id);
          if (!c) continue;
          comps.push(c);
          regs.push(...((await base44.entities.CompetitionRegistration.filter({ competition_id: c.id })) || []).filter((r) => r.approval !== "pending"));
        } catch { /* a round that cannot be read simply has no results yet */ }
      }
      if (alive) setData({ records, members, comps, regs, loaded: true });
    })();
    return () => { alive = false; };
  }, [id, reloadKey]);
  return data;
}

function Table({ b, kind }) {
  const { t } = useLanguage();
  if (!b) return null;
  return (
    <div className="space-y-1.5" data-testid={`league-${kind}`}>
      <div className="flex items-center gap-2 pb-1 border-b border-slate-100 dark:border-border">
        <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
        <p className="text-sm font-bold text-slate-800 dark:text-foreground">{kind === "team" ? t("lg.teamTitle") : t("lg.indTitle")}</p>
      </div>
      {b.doneCount === 0 && b.rows.length === 0 ? (
        <p className="text-xs text-slate-400" data-testid={`league-${kind}-none`}>{t("lg.noRounds")}</p>
      ) : (
        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-400 text-left">
                <th className="py-1 pr-2 font-medium">#</th>
                <th className="py-1 pr-2 font-medium">{kind === "team" ? t("team.teamWord") : t("lg.player")}</th>
                {b.rounds.map((r, i) => (
                  <th key={r.comp.id} className="py-1 px-1.5 font-medium text-center whitespace-nowrap" title={r.comp.title}>{t("lg.roundShort")}{Number(r.comp.league_round) || i + 1}</th>
                ))}
                <th className="py-1 pl-2 font-bold text-right">{t("comp.pointsUnit")}</th>
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row) => (
                <tr key={row.key} className="border-t border-slate-100 dark:border-border" data-testid={`league-${kind}-row`}>
                  <td className="py-1.5 pr-2 font-bold text-slate-600 dark:text-muted-foreground" data-testid="league-rank">{row.rank ?? "–"}</td>
                  <td className="py-1.5 pr-2 font-medium text-slate-800 dark:text-foreground max-w-[9rem] truncate">{row.name}</td>
                  {row.cells.map((c, i) => (
                    <td key={i} className="py-1.5 px-1.5 text-center whitespace-nowrap">
                      {c.state === "pending" ? <span className="text-slate-300">·</span>
                        : c.state === "running" ? <span className="text-slate-400 italic" title={t("lg.runningNote")}>{c.played ? "…" : "·"}</span>
                        : (
                          <span className={c.counted ? "text-slate-700 dark:text-foreground" : "text-slate-400 line-through"} data-testid={c.counted ? "cell-counted" : "cell-dropped"}>
                            {fmt(c.value)}
                            {c.played ? <span className="block text-[9px] text-slate-400 no-underline">#{c.place}</span> : <span className="block text-[9px] text-slate-400 no-underline">{t("lg.missed")}</span>}
                          </span>
                        )}
                    </td>
                  ))}
                  <td className="py-1.5 pl-2 text-right font-bold text-indigo-700 dark:text-indigo-300" data-testid="league-total">{fmt(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function LeagueBoard({ league, reloadKey = 0, onSaveConfig = null }) {
  const { t } = useLanguage();
  const data = useLeagueData(league, reloadKey);
  const [idOpen, setIdOpen] = useState(false);
  if (!league) return null;
  const cfg = parseLeagueConfig(league.config);
  const rounds = leagueCompsFor(league, data.records || [], data.comps);
  const st = leagueStandings(league, rounds, data.regs, Date.now(), data.members || []);
  const pr = leagueProgress(league, rounds, data.regs, Date.now(), data.members || []);
  const aw = leagueAwards(league, rounds, data.regs, Date.now(), data.members || []);
  const tc = leagueTitleCalc(league, rounds, data.regs, Date.now(), data.members || []);
  const anyRunning = (st.individual || st.team) && (st.individual || st.team).rounds.some((r) => r.state === "running");
  return (
    <div className="space-y-4" data-testid="league-board">
      <p className="text-[11px] text-slate-400">
        {t(`lg.sys.${cfg.system}`)} · {cfg.counting === "best" ? `${t("lg.countBest")}: ${cfg.best}` : t("lg.countAll")}
      </p>
      <Table b={st.individual} kind="individual" />
      <Table b={st.team} kind="team" />
      {pr.individual && <LeagueChart progress={pr.individual} kind="individual" />}
      {pr.team && <LeagueChart progress={pr.team} kind="team" />}
      <LeagueTitle calc={tc.individual} kind="individual" />
      <LeagueTitle calc={tc.team} kind="team" />
      <LeagueAwards awards={aw} />
      {(st.individual || st.team) && (
        <div className="space-y-0.5 text-[10px] text-slate-400">
          <p>{t("lg.dropped")}</p>
          <p data-testid="league-tie">{cfg.tiebreak.length === 0 ? t("lg.tieNone") : `${t("lg.tieIntro")} ${cfg.tiebreak.map((k, i) => `${i + 1}) ${t(`lg.tb.${k}`)}`).join("; ")}; ${t("lg.tieEnd")}`}</p>
          {anyRunning && <p>{t("lg.runningNote")}</p>}
        </div>
      )}
      {onSaveConfig && data.loaded && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setIdOpen((x) => !x)} className="min-h-[36px] text-xs" data-testid="identities-btn">
            <Fingerprint className="w-3.5 h-3.5 mr-1" /> {t("lg.identities")}
          </Button>
          {idOpen && <LeagueIdentities cfg={cfg} comps={rounds} regs={data.regs} kinds={st.team ? ["player", "team"] : ["player"]} onSave={onSaveConfig} />}
        </div>
      )}
    </div>
  );
}
