import React from "react";
import { useLanguage } from "@/lib/i18n";
import { comparePlanToCatches } from "@/lib/planCheck";

// v7.071 - "plan against catches" of a saved plan: for every period of the day what the plan said (percent and weather) and what was
// caught in it (own catches of that day within 10 km of the place of the plan).
const hh = (n) => String(n % 24).padStart(2, "0");
const fmtDay = (ts) => { const d = new Date(ts); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(); };

export default function PlanCheck({ saved, catches }) {
  const { t } = useLanguage();
  const res = comparePlanToCatches(saved, catches);
  if (!res) return <p className="px-3 pb-2 text-xs text-amber-700 dark:text-amber-300" data-testid="plan-check-none">{t("plan.noSnapshot")}</p>;
  const name = (id) => t("plan.p." + id);
  return (
    <div className="px-3 pb-3 space-y-2" data-testid="plan-check">
      <p className="text-xs font-semibold text-slate-700 dark:text-foreground">{t("plan.checkTitle")}</p>
      <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("plan.checkSaved").replace("{date}", fmtDay(saved.snapshot.at))}</p>
      <div className="rounded-lg border border-slate-200 dark:border-border overflow-hidden text-xs">
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-2 py-1 bg-slate-50 dark:bg-muted/40 text-[11px] text-slate-500">
          <span />
          <span>{t("plan.checkColPlan")}</span>
          <span>{t("plan.checkColCatches")}</span>
        </div>
        {res.rows.map((r) => {
          const isBest = res.bestPlan.includes(r.id);
          const isMost = res.mostCatches === r.id;
          return (
            <div key={r.id} data-testid="plan-check-row" className={`grid grid-cols-[1fr_auto_auto] gap-x-3 px-2 py-1.5 border-t border-slate-100 dark:border-border ${isBest ? "bg-emerald-50 dark:bg-emerald-900/20" : ""}`}>
              <div className="min-w-0">
                <p className="font-medium text-slate-800 dark:text-foreground">{name(r.id)} <span className="font-normal text-slate-500">{hh(r.from)}–{hh(r.to)}</span></p>
                <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
                  {r.air != null ? `${Math.round(r.air)}°` : ""}{r.press != null ? ` · ${Math.round(r.press)} hPa` : ""}{r.wind != null ? ` · ${r.wind} m/s` : ""}
                </p>
              </div>
              <span className="font-semibold text-slate-800 dark:text-foreground tabular-nums">{r.score}%</span>
              <span className={`tabular-nums ${isMost ? "font-bold text-cyan-700 dark:text-cyan-300" : "text-slate-700 dark:text-foreground"}`}>
                {r.n > 0 ? `${r.n} · ${r.kg} kg` : "0"}
              </span>
            </div>
          );
        })}
      </div>
      {res.total === 0 ? (
        <p className="text-xs text-slate-600 dark:text-muted-foreground" data-testid="plan-check-verdict">{t("plan.checkNoCatches")}</p>
      ) : (
        <div className="text-xs text-slate-700 dark:text-foreground space-y-0.5" data-testid="plan-check-verdict">
          <p>{t("plan.checkBestPlan").replace("{p}", res.bestPlan.map(name).join(", "))}</p>
          <p>{t("plan.checkMostCatches").replace("{p}", name(res.mostCatches))}</p>
          <p className={res.agree ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}>{res.agree ? t("plan.checkMatch") : t("plan.checkNoMatch")}</p>
        </div>
      )}
      {(res.outside > 0 || res.noCoords > 0) && (
        <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("plan.checkOutside").replace("{n}", String(res.outside + res.noCoords))}</p>
      )}
    </div>
  );
}
