import React, { useState, useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Pencil, Lock } from "lucide-react";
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

// v4.019 — typed time (no round clock): digits only, HH:MM with the hours 00–23 and the
// minutes 00–59. A digit that would make the hour impossible is not accepted; a first
// digit 3–9 means the hour 03–09, a minutes digit 6–9 means 06–09. The value is saved when the time is complete (or when
// the field loses focus: "14" → 14:00, "143" → 14:30) and cleared when emptied.
export function cleanTimeDigits(raw) {
  let out = "";
  for (const ch of String(raw || "").replace(/\D/g, "")) {
    const d = Number(ch);
    if (out.length === 0 && d > 2) out = "0" + ch; // 9 -> 09
    else if (out.length === 1) {
      if (Number(out + ch) <= 23) out += ch;
    } else if (out.length === 2) {
      out += d <= 5 ? ch : "0" + ch; // minutes tens 0–5; 7 -> 07
    } else if (out.length === 3) out += ch;
    else if (out.length === 0) out = ch;
    if (out.length >= 4) break;
  }
  return out;
}
// v4.020 — the ":" is there from the first digit: 1 -> "1_:__", 14 -> "14:__"
export const showTime = (digits) => {
  if (!digits) return "";
  const p = (i) => digits[i] || "_";
  return `${p(0)}${p(1)}:${p(2)}${p(3)}`;
};
// the new digits after an edit; erasing a "_" or the ":" of the mask removes the last digit
export function nextDigits(raw, prevShown, draft) {
  const digits = cleanTimeDigits(String(raw || "").replace(/_/g, ""));
  if (raw.length < prevShown.length && digits === draft) return draft.slice(0, -1);
  return digits;
}
export function completeTime(digits) {
  if (!digits) return "";
  const hh = digits.slice(0, 2).padStart(2, "0");
  const mm = (digits.slice(2) + "00").slice(0, 2);
  return `${hh}:${mm}`;
}

export function TimeField({ value, onCommit, label, className = "h-12 text-xl px-3 tabular-nums" }) {
  const [draft, setDraft] = useState(String(value || "").replace(":", ""));
  useEffect(() => {
    setDraft(String(value || "").replace(":", ""));
  }, [value]);
  const ref = useRef(null);
  const shown = showTime(draft);
  // the caret stays at the end, so typing and erasing always work on the last digit
  const toEnd = () => {
    const el = ref.current;
    if (el && document.activeElement === el) {
      const n = el.value.length;
      if (el.selectionStart !== n || el.selectionEnd !== n) el.setSelectionRange(n, n);
    }
  };
  useEffect(toEnd);
  const finish = () => {
    const full = completeTime(draft);
    setDraft(full.replace(":", ""));
    if (full !== (value || "")) onCommit(full);
  };
  return (
    <Input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      ref={ref}
      placeholder="__:__"
      aria-label={label}
      value={shown}
      onChange={(e) => {
        const digits = nextDigits(e.target.value, shown, draft);
        setDraft(digits);
        if (digits.length === 4) onCommit(completeTime(digits));
        else if (digits.length === 0) onCommit("");
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish();
      }}
      onFocus={() => setTimeout(toEnd, 0)}
      onSelect={toEnd}
      onClick={toEnd}
      className={className}
    />
  );
}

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

  // v6.005 — the times come from the organizer of the competition the session is linked to: nothing to type
  const fixed = !!(competition.link && competition.link.timers);

  return (
    <div
      className="flex min-w-0 flex-1 items-center rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border shadow-sm pl-2.5 pr-0.5 py-0.5"
      title={fixed ? t("ct.fromOrganizer") : undefined}
    >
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
      {fixed ? (
        <span className="flex-shrink-0 p-1.5 text-slate-400" aria-label={t("ct.fromOrganizer")} data-testid="timers-fixed">
          <Lock className="w-4 h-4" />
        </span>
      ) : (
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
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("spot.editTimes")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {COMP_KEYS.map((k) => (
              <div key={k} className="space-y-1">
                <Label className="text-sm text-slate-600 dark:text-muted-foreground">{t(INPUT_LABEL[k])}</Label>
                <TimeField
                  value={competition.hm[k] || ""}
                  onCommit={(v) => sessionStore.setCompetitionTime(k, v)}
                  label={t(INPUT_LABEL[k])}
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
