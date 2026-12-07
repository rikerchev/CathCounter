import React from "react";
import { Trophy } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useLeagueData } from "@/components/LeagueBoard";
import { leagueCompsFor, leagueAwards } from "@/lib/league";

// v6.056 — the champion(s) of a season in the archive: the 1st place of the general standing (individual and / or team)
export default function LeagueChampions({ league }) {
  const { t } = useLanguage();
  const data = useLeagueData(league, 0);
  if (!data.loaded) return null;
  const aw = leagueAwards(league, leagueCompsFor(league, data.records || [], data.comps), data.regs, Date.now(), data.members || []);
  const champ = (x) => (x && x.podium[0] ? x.podium[0].names.join(", ") : null);
  const ind = champ(aw.individual);
  const team = champ(aw.team);
  return (
    <div className="mt-1 space-y-0.5" data-testid="league-champions">
      {ind && <p className="text-sm text-slate-700 dark:text-foreground flex items-center gap-1"><Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" /> {t("lg.aw.champion")}: <b>{ind}</b></p>}
      {team && <p className="text-sm text-slate-700 dark:text-foreground flex items-center gap-1"><Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" /> {t("lg.aw.champion")} ({t("team.teamWord")}): <b>{team}</b></p>}
      {!ind && !team && <p className="text-xs text-slate-400">{t("lg.arch.noResults")}</p>}
    </div>
  );
}
