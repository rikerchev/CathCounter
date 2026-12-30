import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/lib/i18n";
import { splitDuration, joinDuration } from "@/lib/catchTackle";

// v7.055 — the fight time in minutes and seconds. The value (outside) stays TOTAL SECONDS as a string,
// as before; seconds above 59 are carried into the minutes.
export default function FightDuration({ value, onChange }) {
  const { t } = useLanguage();
  const [parts, setParts] = useState(() => splitDuration(value)); // initial value only; typing is local
  const set = (min, sec) => {
    let m = min; let s = sec;
    const sn = parseInt(s, 10);
    if (Number.isFinite(sn) && sn > 59) {
      m = String((parseInt(m, 10) || 0) + Math.floor(sn / 60));
      s = String(sn % 60);
    }
    setParts({ min: m, sec: s });
    onChange(joinDuration(m, s));
  };
  return (
    <div className="space-y-1.5" data-testid="fight-duration">
      <Label className="text-sm">{t("tk.fightTime")}</Label>
      <div className="flex items-center gap-1.5">
        <Input type="number" min="0" inputMode="numeric" value={parts.min} onChange={(e) => set(e.target.value, parts.sec)} placeholder="0" className="h-9 text-sm min-h-[40px]" aria-label={t("tk.min")} data-testid="fight-min" />
        <span className="text-xs text-slate-400">{t("tk.min")}</span>
        <Input type="number" min="0" inputMode="numeric" value={parts.sec} onChange={(e) => set(parts.min, e.target.value)} placeholder="0" className="h-9 text-sm min-h-[40px]" aria-label={t("tk.sec")} data-testid="fight-sec" />
        <span className="text-xs text-slate-400">{t("tk.sec")}</span>
      </div>
    </div>
  );
}
