import React from "react";
import { Trophy } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { teamStandings } from "@/lib/competitionTeams";

// v6.045 — the team standings of a team competition (the points of the members of a team in their sectors, summed)
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export default function TeamStandings({ comp, regs, plain = false }) {
  const { t } = useLanguage();
  const st = teamStandings(comp, regs);
  if (!st || st.rows.length === 0) return null;
  // plain: inside the white standings card (it is white in the dark theme too), so no dark variants
  const dk = (x) => (plain ? "" : x);
  return (
    <div className="space-y-2" data-testid="team-standings">
      <div className={`flex items-center gap-2 pb-1 border-b border-slate-100 ${dk("dark:border-border")}`}>
        <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
        <p className={`text-sm font-bold text-slate-800 ${dk("dark:text-foreground")}`}>{t("team.standings")}</p>
      </div>
      <p className="text-[11px] text-slate-400">{st.french ? t("team.hintFrench") : t("team.hintClassic")}</p>
      {st.countedRounds.length === 0 && <p className="text-xs text-slate-400" data-testid="team-none">{t("team.noRound")}</p>}
      <div className="space-y-1.5">
        {st.rows.map((row) => (
          <div key={row.team.id} className={`rounded-xl bg-slate-50 ${dk("dark:bg-accent")} p-2.5`} data-testid="team-row">
            <div className="flex items-center gap-2">
              <span className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold bg-slate-200 text-slate-600" data-testid="team-rank">{row.rank ?? "–"}</span>
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: row.team.color }} />
              <span className={`flex-1 min-w-0 truncate text-sm font-medium text-slate-800 ${dk("dark:text-foreground")}`}>{row.team.name}</span>
              <span className="text-right shrink-0">
                <span className={`block text-xs font-bold text-indigo-700 ${dk("dark:text-indigo-300")}`}>{fmt(row.total)} {t("comp.pointsUnit")}</span>
                <span className={`block text-[10px] text-amber-700 ${dk("dark:text-amber-400")}`}>{fmt(row.weight)} {t("wb.kg")}</span>
              </span>
            </div>
            {st.roundsCount > 1 && (
              <div className={`flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-500 ${dk("dark:text-muted-foreground")}`}>
                {row.rounds.map((x, i) => (
                  <span key={i} className={x.counted ? "" : "opacity-60"}>
                    {t("team.roundShort")}{i + 1}: {x.complete || x.points > 0 ? fmt(x.points) : "—"}{x.complete ? "" : x.points > 0 ? "*" : ""}
                  </span>
                ))}
              </div>
            )}
            <p className="text-[10px] text-slate-400 mt-0.5 truncate">{row.members.map((m) => m.participant_name).join(", ")}</p>
          </div>
        ))}
      </div>
      {st.rows.some((row) => row.rounds.some((x) => !x.complete && x.points > 0)) && <p className="text-[10px] text-slate-400 italic">{t("team.incompleteHint")}</p>}
    </div>
  );
}
