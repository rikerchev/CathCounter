import React, { useEffect, useMemo, useState } from "react";
import { Trophy } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useLanguage } from "@/lib/i18n";
import { leagueStandings, parseLeagueConfig } from "@/lib/league";

// v6.048 — the general standing(s) of a league: individual and/or team. The registrations of the rounds are loaded here
// (one request per round), so the standing is always computed from the current results of the rounds.
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

function useRoundRegs(comps, reloadKey) {
  const [regs, setRegs] = useState([]);
  const ids = (comps || []).map((c) => c.id).sort().join("|");
  useEffect(() => {
    let alive = true;
    (async () => {
      const list = [];
      for (const id of ids ? ids.split("|") : []) {
        try {
          const rows = await base44.entities.CompetitionRegistration.filter({ competition_id: id });
          list.push(...(rows || []));
        } catch { /* a round that cannot be read simply has no results yet */ }
      }
      if (alive) setRegs(list);
    })();
    return () => { alive = false; };
  }, [ids, reloadKey]);
  return regs;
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
      {b.doneCount === 0 ? (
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
                  <td className="py-1.5 pr-2 font-bold text-slate-600 dark:text-muted-foreground" data-testid="league-rank">{row.rank}</td>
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

export default function LeagueBoard({ league, comps, reloadKey = 0 }) {
  const { t } = useLanguage();
  const regs = useRoundRegs(useMemo(() => (comps || []).filter((c) => c.league_id === (league && league.id) && c.status !== "cancelled"), [comps, league]), reloadKey);
  if (!league) return null;
  const st = leagueStandings(league, comps, regs);
  const cfg = parseLeagueConfig(league.config);
  const anyRunning = (st.individual || st.team) && (st.individual || st.team).rounds.some((r) => r.state === "running");
  return (
    <div className="space-y-4" data-testid="league-board">
      <p className="text-[11px] text-slate-400">
        {t(`lg.sys.${cfg.system}`)} · {cfg.counting === "best" ? `${t("lg.countBest")}: ${cfg.best}` : t("lg.countAll")}
      </p>
      <Table b={st.individual} kind="individual" />
      <Table b={st.team} kind="team" />
      {(st.individual || st.team) && (
        <div className="space-y-0.5 text-[10px] text-slate-400">
          <p>{t("lg.dropped")}</p>
          <p>{t("lg.tie")}</p>
          {anyRunning && <p>{t("lg.runningNote")}</p>}
        </div>
      )}
    </div>
  );
}
