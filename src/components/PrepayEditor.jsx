import { X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import DatePicker from "@/components/DatePicker";
import { useLanguage } from "@/lib/i18n";
import { PREPAY_HOURS } from "@/lib/prepay";

// v6.124 — the rule of the prepayment of the reservations of one period ("Места"), set by the owner of the water: none (pay on the spot),
// always, or by a schedule (days of the week + single dates such as holidays / competitions). The platform does not take the money:
// the one who reserves pays the owner directly within the term, the owner marks the reservation "paid", and an unpaid one is cancelled.
// `value` = the object of lib/prepay.js (parsePrepay); `onChange(next)` gets the whole new object.
const MONDAY = Date.UTC(2024, 0, 1); // a Monday: the names of the days of the week come from the language of the app
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon ... Sun (0 = Sunday, like Date.getUTCDay)

export function weekdayShort(day, lang) {
  const d = new Date(MONDAY + ((day + 6) % 7) * 86400000);
  try {
    return d.toLocaleDateString(lang || "en", { weekday: "short", timeZone: "UTC" });
  } catch {
    return d.toLocaleDateString("en", { weekday: "short", timeZone: "UTC" });
  }
}

export default function PrepayEditor({ value, onChange, feeMissing = false }) {
  const { t, lang } = useLanguage();
  const set = (patch) => onChange({ ...value, ...patch });
  const toggleDay = (n) => set({ days: value.days.includes(n) ? value.days.filter((x) => x !== n) : [...value.days, n].sort() });
  const addDate = (d) => {
    if (!d || value.dates.includes(d)) return;
    set({ dates: [...value.dates, d].sort().slice(0, 60) });
  };
  const fmt = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(lang === "bg" ? "bg-BG" : lang || "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 dark:border-border p-3" data-testid="prepay-box">
      <Label>{t("pp.title")}</Label>
      <Select value={value.mode} onValueChange={(v) => set({ mode: v })}>
        <SelectTrigger className="min-h-[44px]" data-testid="prepay-mode"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{t("pp.mode.none")}</SelectItem>
          <SelectItem value="always">{t("pp.mode.always")}</SelectItem>
          <SelectItem value="days">{t("pp.mode.days")}</SelectItem>
        </SelectContent>
      </Select>
      {value.mode === "days" && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("pp.days")}</p>
          <div className="flex flex-wrap gap-1.5">
            {ORDER.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => toggleDay(n)}
                data-testid={`prepay-day-${n}`}
                aria-pressed={value.days.includes(n)}
                className={`min-w-[44px] min-h-[36px] px-2 rounded-lg border text-xs font-medium ${value.days.includes(n) ? "bg-cyan-600 border-cyan-600 text-white" : "border-slate-300 dark:border-border text-slate-700 dark:text-foreground"}`}
              >
                {weekdayShort(n, lang)}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("pp.dates")}</p>
          {value.dates.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {value.dates.map((d) => (
                <span key={d} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-300">
                  {fmt(d)}
                  <button type="button" onClick={() => set({ dates: value.dates.filter((x) => x !== d) })} aria-label={t("common.delete") || "x"} data-testid={`prepay-date-del-${d}`}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div data-testid="prepay-add-date">
            <DatePicker value="" onChange={addDate} placeholder={t("pp.addDate")} />
          </div>
        </div>
      )}
      {value.mode !== "none" && (
        <>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("pp.hours")}</Label>
            <Select value={String(value.hours)} onValueChange={(v) => set({ hours: Number(v) })}>
              <SelectTrigger className="min-h-[44px]" data-testid="prepay-hours"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PREPAY_HOURS.map((h) => (<SelectItem key={h} value={String(h)}>{t("pp.hoursOpt").replace("{n}", String(h))}</SelectItem>))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("pp.note")}</Label>
            <Textarea
              value={value.note}
              onChange={(e) => set({ note: e.target.value.slice(0, 600) })}
              rows={3}
              placeholder={t("pp.notePlaceholder")}
              data-testid="prepay-note"
            />
          </div>
          {feeMissing && <p className="text-xs text-red-600 dark:text-red-400" data-testid="prepay-nofee">{t("pp.needFee")}</p>}
        </>
      )}
      <p className="text-[11px] text-slate-400">{t("pp.hint")}</p>
    </div>
  );
}
