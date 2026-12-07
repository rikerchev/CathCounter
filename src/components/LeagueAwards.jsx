import React from "react";
import { Award } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

// v6.054 — the seasonal awards: the podium and the awards computed from the results, and the ones the organizer gave by hand.
const fill = (s, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);
const VALUE_KEY = { mostWins: "lg.aw.wins", mostWeight: "lg.aw.kg", steady: "lg.aw.avg", bigFish: "lg.aw.kg", climber: "lg.aw.up" };
const PODIUM_KEY = { 1: "lg.aw.champion", 2: "lg.aw.second", 3: "lg.aw.third" };

function Block({ data, kind }) {
  const { t } = useLanguage();
  if (!data) return null;
  return (
    <div className="space-y-1" data-testid={`awards-${kind}`}>
      <p className="text-[11px] font-bold text-slate-500">{kind === "team" ? t("lg.teamTitle") : t("lg.indTitle")} {data.final ? t("lg.aw.final") : t("lg.aw.provisional")}</p>
      <div className="space-y-0.5">
        {data.podium.map((p) => (
          <p key={p.place} className="text-sm text-slate-700 dark:text-foreground" data-testid="award-row"><span className="text-slate-400">{t(PODIUM_KEY[p.place])}:</span> <b>{p.names.join(", ")}</b></p>
        ))}
        {data.awards.map((a) => (
          <p key={a.key} className="text-sm text-slate-700 dark:text-foreground" data-testid="award-row"><span className="text-slate-400">{t(`lg.aw.${a.key}`)}:</span> <b>{a.names.join(", ")}</b> <span className="text-xs text-slate-500">({fill(t(VALUE_KEY[a.key]), { n: Number.isInteger(a.value) ? a.value : Math.round(a.value * 100) / 100 })})</span></p>
        ))}
      </div>
    </div>
  );
}

export default function LeagueAwards({ awards }) {
  const { t } = useLanguage();
  if (!awards || (!awards.individual && !awards.team && awards.custom.length === 0)) return null;
  return (
    <div className="space-y-2" data-testid="league-awards">
      <div className="flex items-center gap-2 pb-1 border-b border-slate-100 dark:border-border">
        <Award className="w-4 h-4 text-amber-500 shrink-0" />
        <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.aw.title")}</p>
      </div>
      <Block data={awards.individual} kind="individual" />
      <Block data={awards.team} kind="team" />
      {awards.custom.length > 0 && (
        <div className="space-y-0.5" data-testid="awards-custom">
          <p className="text-[11px] font-bold text-slate-500">{t("lg.aw.custom")}</p>
          {awards.custom.map((a, i) => <p key={i} className="text-sm text-slate-700 dark:text-foreground" data-testid="award-custom-row"><span className="text-slate-400">{a.title}:</span> <b>{a.winner || "—"}</b></p>)}
        </div>
      )}
    </div>
  );
}
