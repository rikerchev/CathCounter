import React from "react";
import { useLanguage } from "@/lib/i18n";
import { isTeamComp, teamOf, parseRoundDraw } from "@/lib/competitionRounds";

// v6.045 — in a team competition: the team of the participant and his place in every round (the first round is shown by
// the lines around this one as before)
export default function TeamPlaces({ reg, comp }) {
  const { t } = useLanguage();
  if (!reg || !isTeamComp(comp)) return null;
  const team = teamOf(comp, reg);
  const draw = parseRoundDraw(reg.round_draw);
  const rounds = Math.max(1, comp.rounds_count || 1);
  const later = [];
  for (let i = 1; i < rounds; i++) if (draw[i]) later.push(`${t("team.roundShort")}${i + 1}: ${draw[i].sector}/${draw[i].box}`);
  if (!team && later.length === 0) return null;
  return (
    <p className="text-[10px] text-slate-500 dark:text-muted-foreground flex flex-wrap items-center gap-x-2" data-testid="team-places">
      {team && <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: team.color }} />{team.name}</span>}
      {later.map((x) => <span key={x}>{x}</span>)}
    </p>
  );
}
