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
// v4.001 — compact: the times only, in a small font; the time left is shown for
// the CURRENT period only (settling in / heavy groundbait / race). A pencil opens
// a large dialog to change the four times.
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

  const segs = info.segs.filter((s) => s.from != null && s.to != null);
  const entered = COMP_KEYS.filter((k) => competition.hm[k]);

  return (
    <div className="rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm px-2.5 py-1.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          {segs.length > 0 ? (
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              {segs.map((s) => {
                const isActive = info.active && info.active.key === s.key;
                const done = now >= s.to;
                return (
                  <span
                    key={s.key}
                    className={`text-[10px] leading-tight tabular-nums ${
                      isActive
                        ? "font-bold text-cyan-700 dark:text-cyan-400"
                        : done
                          ? "text-slate-400 line-through"
                          : "text-slate-500 dark:text-muted-foreground"
                    }`}
                  >
                    {t(STAGE_LABEL[s.key])} {formatClock(s.from)}–{formatClock(s.to)}
                  </span>
                );
              })}
            </div>
          ) : entered.length > 0 ? (
            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
              {entered.map((k) => (
                <span key={k} className="text-[10px] leading-tight tabular-nums text-slate-500 dark:text-muted-foreground">
                  {t(INPUT_LABEL[k])} {competition.hm[k]}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("sesscomp.enterTimes")}</p>
          )}

          {/* time left: only for the period that is running now */}
          {info.active && (
            <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-foreground leading-tight">
              {t(STAGE_LABEL[info.active.key])}: <span className="text-cyan-700 dark:text-cyan-400">{formatCountdown(info.active.to - now)}</span>{" "}
              <span className="text-[11px] font-normal text-slate-500 dark:text-muted-foreground">{t("sesscomp.stageLeft")}</span>
            </p>
          )}
          {!info.active && info.finished && (
            <p className="text-xs font-semibold text-slate-700 dark:text-foreground">{t("sesscomp.finished")}</p>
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
      </div>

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
