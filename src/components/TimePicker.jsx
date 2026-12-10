import React, { useState } from "react";
import { Clock, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// v6.100 — a time ("HH:MM") is picked the same way as in the date picker (src/components/DatePicker.jsx): a dialog with the hour and the
// minutes chosen from lists, nothing is typed. `value` = "HH:MM" or "", `onCommit(value)` gets "HH:MM" or "" (cleared).
const pad = (n) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const QUICK = [0, 15, 30, 45];
const SEL = "h-11 rounded-md border border-input bg-transparent px-3 text-base tabular-nums shadow-sm dark:bg-card dark:border-border";

export function parseHm(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || "").trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return { hh: Number(m[1]), mm: Number(m[2]) };
}

export default function TimePicker({ value, onCommit, label, className = "h-12 text-xl px-3 tabular-nums", disabled = false, testId }) {
  const { t } = useLanguage();
  const parsed = parseHm(value);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ hh: 8, mm: 0 });
  const shown = parsed ? `${pad(parsed.hh)}:${pad(parsed.mm)}` : "";
  const openIt = () => { if (disabled) return; setDraft(parsed || { hh: 8, mm: 0 }); setOpen(true); };
  const commit = () => { onCommit(`${pad(draft.hh)}:${pad(draft.mm)}`); setOpen(false); };
  return (
    <>
      <button type="button" onClick={openIt} disabled={disabled} aria-haspopup="dialog" aria-label={label} data-testid={testId || (label ? `time-${label}` : undefined)}
        className={`flex w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent text-left shadow-sm transition-colors hover:bg-slate-50 dark:hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 ${className}`}>
        <span className={shown ? "text-slate-800 dark:text-foreground tabular-nums" : "text-slate-400 tabular-nums"}>{shown || "__:__"}</span>
        <Clock className="w-4 h-4 shrink-0 text-slate-400" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xs p-4">
          <DialogHeader><DialogTitle className="text-base">{label || t("dp.pickTime")}</DialogTitle></DialogHeader>
          <div className="flex items-center justify-center gap-2" data-testid="tp-time">
            <select aria-label={t("dp.hour")} value={draft.hh} onChange={(e) => setDraft((x) => ({ ...x, hh: Number(e.target.value) }))} className={SEL} data-testid="tp-hour">
              {HOURS.map((h) => <option key={h} value={h}>{pad(h)}</option>)}
            </select>
            <span className="text-lg font-semibold">:</span>
            <select aria-label={t("dp.minute")} value={draft.mm} onChange={(e) => setDraft((x) => ({ ...x, mm: Number(e.target.value) }))} className={SEL} data-testid="tp-minute">
              {MINUTES.map((m) => <option key={m} value={m}>{pad(m)}</option>)}
            </select>
          </div>
          <div className="flex justify-center gap-2">
            {QUICK.map((m) => (
              <button key={m} type="button" onClick={() => setDraft((x) => ({ ...x, mm: m }))} className={`h-9 min-w-[3rem] rounded-md border text-sm tabular-nums ${draft.mm === m ? "border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-900/20 dark:text-cyan-300" : "border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground"}`} data-testid={`tp-quick-${m}`}>:{pad(m)}</button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            {parsed ? (
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => { onCommit(""); setOpen(false); }} data-testid="tp-clear"><X className="w-4 h-4 mr-1" /> {t("dp.clear")}</Button>
            ) : <span />}
            <Button type="button" className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px] px-6" onClick={commit} data-testid="tp-ok">{t("dp.ok")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
