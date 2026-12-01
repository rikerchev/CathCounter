import React, { useState, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Pencil } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import * as sessionStore from "@/lib/sessionStore";
import { COMP_KEYS, resolveTimes, getStageInfo, formatClock, formatCountdown } from "@/lib/competition";

const STAGE_LABEL = {
  settle: "sesscomp.stageSettle",
  heavy: "sesscomp.stageHeavy",
  race: "sesscomp.stageRace",
};
const INPUT_LABEL = {
  settle: "sesscomp.inputSettle",
  heavy: "sesscomp.inputHeavy",
  start: "sesscomp.inputStart",
  end: "sesscomp.inputEnd",
};

// v3.158 — the times of the competition and the countdown of the current stage.
// v4.001 — compact: the time left is shown for the CURRENT period only (settling in /
// heavy groundbait / race). A pencil opens a large dialog to change the four times.
// v4.004 — a small chip that shares ONE row with the competition switch and the
// advice button (see ActiveSession): no "from - to" times any more, only the name
// of the running period and the time left in it (before the first period: when it
// starts). It is the pencil that opens the times.
export default function CompetitionPanel({ competition }) {
  const { t } = useLanguage();
  const [now, setNow] = useState(Date.now());
  const [editOpen, setEditOpen] = useState(false);

  const times = resolveTimes(competition);
  const info = getStageInfo(times, now);

  // the clock only has to run while there is a stage ahead or going on
  const ticking = info.anyTimes && !info.finished;
  useEffect(() => {
    setNow(Date.now());
    if (!ticking) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  const entered = COMP_KEYS.filter((k) => competition.hm[k]);
  const next = !info.active && !info.finished ? info.upcoming : null;

  let label = null;
  let value = null;
  if (info.active) {
    label = t(STAGE_LABEL[info.active.key]);
    value = formatCountdown(info.active.to - now);
  } else if (info.finished) {
    label = t("sesscomp.finished");
  } else if (next) {
    label = t(STAGE_LABEL[next.key]);
    value = formatClock(next.from);
  } else if (entered.length === 0) {
    label = t("sesscomp.enterTimes");
  }

  return (
    <div className="flex min-w-0 flex-1 items-center rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm pl-2.5 pr-0.5 py-0.5">
      <div className="min-w-0 flex-1 leading-none">
        {label && (
          <p
            className={`truncate text-[10px] leading-tight ${
              info.active ? "font-semibold text-cyan-700 dark:text-cyan-400" : "text-slate-500 dark:text-muted-foreground"
            }`}
          >
            {label}
          </p>
        )}
        {value && (
          <p className="text-lg font-bold tabular-nums text-slate-800 dark:text-foreground leading-tight">{value}</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => setEditOpen(true)}
        aria-label={t("spot.editTimes")}
        title={t("spot.editTimes")}
        className={`flex-shrink-0 p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-accent ${
          !info.anyTimes && entered.length === 0 ? "ring-2 ring-amber-400" : ""
        }`}
      >
        <Pencil className="w-4 h-4" />
      </button>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("spot.editTimes")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {COMP_KEYS.map((k) => (
              <div key={k} className="space-y-1">
                <Label className="text-sm text-slate-600 dark:text-muted-foreground">{t(INPUT_LABEL[k])}</Label>
                <Input
                  type="time"
                  value={competition.hm[k] || ""}
                  onChange={(e) => sessionStore.setCompetitionTime(k, e.target.value)}
                  className="h-12 text-xl px-3"
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={() => setEditOpen(false)} className="w-full h-11 bg-cyan-600 hover:bg-cyan-700">
              {t("spot.done")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
