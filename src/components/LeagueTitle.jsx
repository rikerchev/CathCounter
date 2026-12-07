import React, { useState } from "react";
import { Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";

// v6.052 — the championship calculator: who can still win the title with the rounds that are left (see leagueTitleCalc).
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const fill = (s, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);
const TONE = { clinched: "text-emerald-700 dark:text-emerald-400 font-bold", alive: "text-slate-700 dark:text-foreground", out: "text-slate-400 line-through" };

export default function LeagueTitle({ calc, kind }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  if (!calc) return null;
  let summary;
  if (!calc.supported) summary = t("lg.title.unsupported");
  else if (calc.remaining === 0) summary = fill(t("lg.title.final"), { names: calc.champions.join(", ") });
  else if (calc.decided) summary = fill(t("lg.title.decided"), { names: calc.champions.join(", "), n: calc.remaining });
  else summary = fill(t("lg.title.open"), { n: calc.contenders, left: calc.remaining, p: calc.per });
  return (
    <div className="space-y-1.5" data-testid={`league-title-${kind}`}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen((x) => !x)} className="min-h-[36px] text-xs" data-testid={`title-toggle-${kind}`}>
        <Crown className="w-3.5 h-3.5 mr-1" /> {t("lg.title.heading")} · {kind === "team" ? t("lg.teamTitle") : t("lg.indTitle")}
      </Button>
      {open && (
        <div className="space-y-1.5">
          <p className="text-xs text-slate-600 dark:text-muted-foreground" data-testid="title-summary">{summary}</p>
          {calc.supported && (
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-400 text-left">
                    <th className="py-1 pr-2 font-medium">{kind === "team" ? t("team.teamWord") : t("lg.player")}</th>
                    <th className="py-1 px-1.5 font-medium text-right">{t("comp.pointsUnit")}</th>
                    <th className="py-1 px-1.5 font-medium text-right">{t("lg.title.max")}</th>
                    <th className="py-1 px-1.5 font-medium text-right">{t("lg.title.behind")}</th>
                    <th className="py-1 pl-2 font-medium">{t("lg.title.state")}</th>
                  </tr>
                </thead>
                <tbody>
                  {calc.rows.map((r) => (
                    <tr key={r.key} className="border-t border-slate-100 dark:border-border" data-testid="title-row" data-status={r.status}>
                      <td className={`py-1 pr-2 max-w-[9rem] truncate ${TONE[r.status]}`}>{r.name}</td>
                      <td className="py-1 px-1.5 text-right">{fmt(r.total)}</td>
                      <td className="py-1 px-1.5 text-right">{fmt(r.max)}</td>
                      <td className="py-1 px-1.5 text-right">{r.behind > 0 ? `−${fmt(r.behind)}` : "–"}</td>
                      <td className={`py-1 pl-2 ${TONE[r.status]}`}>{t(`lg.title.st.${r.status}`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {calc.supported && <p className="text-[10px] text-slate-400">{t("lg.title.hint")}</p>}
        </div>
      )}
    </div>
  );
}
