import React from "react";
import { useLanguage } from "@/lib/i18n";
import { Label } from "@/components/ui/label";
import { TimeField } from "@/components/CompetitionPanel";
import { COMP_KEYS } from "@/lib/competition";
import { parseRaceTimes } from "@/lib/competitionLink";

// v6.099 — the times of the race (settling, heavy feeding, start, end): the same fields as in the normal creation of a competition
// (WaterBodyManagement). Every participant gets them as his timers. `value` = { settle, heavy, start, end } of "HH:MM" or "".
export const EMPTY_TIMES = { settle: "", heavy: "", start: "", end: "" };

export default function RaceTimesFields({ value, onChange }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 dark:border-border p-2.5" data-testid="race-times">
      <div>
        <Label>{t("ct.title")}</Label>
        <p className="text-[11px] text-slate-500 dark:text-muted-foreground mt-0.5">{t("ct.hint")}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {COMP_KEYS.map((k) => {
          const label = t({ settle: "sesscomp.inputSettle", heavy: "sesscomp.inputHeavy", start: "sesscomp.inputStart", end: "sesscomp.inputEnd" }[k]);
          return (
            <div key={k} className="space-y-1">
              <Label className="text-xs text-slate-600 dark:text-muted-foreground">{label}</Label>
              <TimeField value={(value && value[k]) || ""} label={label} className="h-11 text-lg px-3 tabular-nums" onCommit={(v) => onChange({ ...(value || EMPTY_TIMES), [k]: v })} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

const LABEL_KEY = { settle: "sesscomp.inputSettle", heavy: "sesscomp.inputHeavy", start: "sesscomp.inputStart", end: "sesscomp.inputEnd" };
/** The times of a round as one line ("Настаняване 06:30 · Начало 08:00 · Край 13:00"), "" when there are none. */
export function timesLine(raw, t) {
  const o = parseRaceTimes(raw);
  if (!o) return "";
  return COMP_KEYS.filter((k) => o[k]).map((k) => `${t(LABEL_KEY[k])} ${o[k]}`).join(" · ");
}
