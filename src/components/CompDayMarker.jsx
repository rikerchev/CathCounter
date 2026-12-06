import React from "react";
import { isSameDay } from "date-fns";
import { useLanguage } from "@/lib/i18n";

// v6.040 — the marks of the calendars of the competitions: a FILLED circle under the days on which a competition took
// place (the day is already over), an EMPTY circle (ring) under the days on which a competition is still to come
// (today and the following days).
export function dayKind(date, compDays, now = new Date()) {
  if (!compDays.some((d) => isSameDay(d, date))) return "";
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day < startOfToday ? "past" : "future";
}

export function CompDayContent({ date, compDays }) {
  const kind = dayKind(date, compDays);
  return (
    <div className="relative">
      {date.getDate()}
      {kind === "past" && <span data-testid="day-past" className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-cyan-600" />}
      {kind === "future" && <span data-testid="day-future" className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full border border-cyan-600 box-border" />}
    </div>
  );
}

export function CalendarLegend() {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-muted-foreground mt-1" data-testid="calendar-legend">
      <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-cyan-600 inline-block" /> {t("cf.legendPast")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full border border-cyan-600 inline-block box-border" /> {t("cf.legendFuture")}</span>
    </div>
  );
}
