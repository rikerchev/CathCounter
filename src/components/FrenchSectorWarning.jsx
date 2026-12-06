import React from "react";
import { AlertTriangle } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { frenchSectorIssues } from "@/lib/frenchScoring";

// v6.039 — for the organizer of a competition scored with the French system: a message when the sectors do not give
// equal conditions to everybody (a different number of boxes / participants in the sectors, boxes left empty, a sector
// with fewer than five places). Nothing is changed by itself - the organizer takes the measures that his regulation
// allows. `sectors` = parseSectorsConfig(...); `regs` = the registrations of the competition (the drawn ones count).
export function frenchWarningLines(sectors, regs, t) {
  if (!sectors || sectors.length === 0) return [t("sc.warn.needSectors")];
  return frenchSectorIssues(sectors, regs).map((i) => t(`sc.warn.${i.code}`).replace("{list}", i.items.map((x) => `${x.sector}: ${x.value}`).join(", ")));
}

export default function FrenchSectorWarning({ comp, sectors, regs, className = "" }) {
  const { t } = useLanguage();
  if (!comp || comp.scoring_system !== "french") return null;
  const lines = frenchWarningLines(sectors, regs, t);
  if (lines.length === 0) return null;
  return (
    <div className={`rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/10 dark:border-amber-800/60 p-3 space-y-1 ${className}`} role="alert" data-testid="french-warning">
      <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> {t("sc.warn.title")}
      </p>
      <ul className="list-disc pl-5 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      <p className="text-[11px] text-amber-700 dark:text-amber-400">{t("sc.warn.hint")}</p>
    </div>
  );
}
