import React, { useState, useMemo } from "react";
import { DayPicker } from "react-day-picker";
import "react-day-picker/dist/style.css";
import { Calendar as CalendarIcon, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { getDateFnsLocale, getBcp47Locale } from "@/lib/dateLocales";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// v6.042 — every date of the app is picked from a calendar (nothing is typed). `value` / `onChange` use the same
// strings the <input type="date"> / <input type="datetime-local"> used before: "YYYY-MM-DD" and (withTime)
// "YYYY-MM-DDTHH:mm" in LOCAL time, so the code around it did not change. `min` / `max` are "YYYY-MM-DD" (or longer,
// only the date part counts). A date-only picker closes by itself when a day is touched; the one with a time waits for
// "OK" after the hour and the minutes are set.

const pad = (n) => String(n).padStart(2, "0");

export function parseDateValue(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(v || ""));
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(date.getTime())) return null;
  return { date, hh: m[4] != null ? Number(m[4]) : null, mm: m[5] != null ? Number(m[5]) : null };
}

export function formatDateValue(date, withTime, hh, mm) {
  const d = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${d}T${pad(hh)}:${pad(mm)}` : d;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const SEL = "h-11 rounded-md border border-input bg-transparent px-3 text-base tabular-nums shadow-sm dark:bg-card dark:border-border";

export default function DatePicker({ value, onChange, withTime = false, min, max, required = false, clearable, className = "", disabled = false, placeholder, label, testId }) {
  const { t, lang } = useLanguage();
  const locale = getBcp47Locale(lang);
  const parsed = parseDateValue(value);
  const canClear = clearable != null ? clearable : !required;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null); // { date, hh, mm }

  const minD = useMemo(() => parseDateValue(min)?.date || null, [min]);
  const maxD = useMemo(() => parseDateValue(max)?.date || null, [max]);
  const disabledDays = [];
  if (minD) disabledDays.push({ before: minD });
  if (maxD) disabledDays.push({ after: maxD });

  const shown = parsed
    ? parsed.date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric" }) +
      (withTime ? ` ${pad(parsed.hh ?? 0)}:${pad(parsed.mm ?? 0)}` : "")
    : "";

  function openIt() {
    if (disabled) return;
    setDraft(parsed ? { date: parsed.date, hh: parsed.hh ?? 8, mm: parsed.mm ?? 0 } : { date: null, hh: 8, mm: 0 });
    setOpen(true);
  }

  function pickDay(d) {
    if (!d) return;
    if (!withTime) {
      onChange(formatDateValue(d, false));
      setOpen(false);
    } else {
      setDraft((x) => ({ ...(x || { hh: 8, mm: 0 }), date: d }));
    }
  }

  function commit() {
    if (draft && draft.date) onChange(formatDateValue(draft.date, true, draft.hh, draft.mm));
    setOpen(false);
  }

  const heading = label || (withTime ? t("dp.pickDateTime") : t("dp.pickDate"));

  return (
    <>
      <div className="relative">
        <button
          type="button"
          onClick={openIt}
          disabled={disabled}
          data-testid={testId}
          aria-haspopup="dialog"
          className={`flex w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 dark:bg-card dark:border-border dark:hover:bg-accent min-h-[44px] ${className}`}
        >
          <span className={shown ? "text-slate-800 dark:text-foreground tabular-nums truncate" : "text-slate-400 truncate"}>{shown || placeholder || t("dp.pick")}</span>
          <CalendarIcon className="w-4 h-4 shrink-0 text-slate-400" />
        </button>
        {/* a required date: the form's own check stops the submit and points at the field */}
        {required && (
          <input tabIndex={-1} aria-hidden="true" required value={value || ""} onChange={() => {}} className="absolute left-0 bottom-0 w-full h-px opacity-0 pointer-events-none" />
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm p-4">
          <DialogHeader>
            <DialogTitle className="text-base">{heading}</DialogTitle>
          </DialogHeader>
          <style>{`
            .dp-cal .rdp { margin: 0 auto; }
            .dp-cal .rdp-day_selected { background-color: rgb(6 182 212) !important; color: white !important; border-color: rgb(6 182 212) !important; }
            .dark .dp-cal .rdp { color: hsl(var(--foreground)); }
            .dark .dp-cal .rdp-day_outside { opacity: 0.4; }
          `}</style>
          <div className="dp-cal">
            <DayPicker
              mode="single"
              selected={(withTime ? draft?.date : parsed?.date) || undefined}
              defaultMonth={(withTime ? draft?.date : parsed?.date) || minD || undefined}
              onSelect={pickDay}
              disabled={disabledDays.length ? disabledDays : undefined}
              locale={getDateFnsLocale(lang)}
              weekStartsOn={1}
              className="rdp"
            />
          </div>
          {withTime && draft && (
            <div className="flex items-center justify-center gap-2" data-testid="dp-time">
              <select aria-label={t("dp.hour")} value={draft.hh} onChange={(e) => setDraft((x) => ({ ...x, hh: Number(e.target.value) }))} className={SEL}>
                {HOURS.map((h) => <option key={h} value={h}>{pad(h)}</option>)}
              </select>
              <span className="text-lg font-semibold">:</span>
              <select aria-label={t("dp.minute")} value={draft.mm} onChange={(e) => setDraft((x) => ({ ...x, mm: Number(e.target.value) }))} className={SEL}>
                {MINUTES.map((m) => <option key={m} value={m}>{pad(m)}</option>)}
              </select>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            {canClear && parsed ? (
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => { onChange(""); setOpen(false); }}>
                <X className="w-4 h-4 mr-1" /> {t("dp.clear")}
              </Button>
            ) : <span />}
            {withTime && (
              <Button type="button" className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px] px-6" disabled={!draft?.date} onClick={commit} data-testid="dp-ok">
                {t("dp.ok")}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
