import React from "react";
import { isSameDay } from "date-fns";
import { useLanguage } from "@/lib/i18n";

// v6.042 — the marks of the calendars of the competitions are EMPTY circles (rings) around the number of the day:
//   - a day on which a competition took place (the day is over): a ring in a muted red;
//   - a day on which a competition is still to come: a ring in a muted green;
//   - today: the blue of the picked day — a FILLED circle when there is a competition today, an empty ring when there is
//     none; the day picked by the user gets a small blue dot under its number (v6.044).
// (v6.040 had little dots under the numbers.)
export const MARK_PAST = "rgb(190 98 98)";
export const MARK_FUTURE = "rgb(96 166 118)";
export const MARK_TODAY = "rgb(6 182 212)";

const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

// "" nothing | "past" | "future" | "todayComp" | "todayNone"
export function dayMark(date, compDays, now = new Date()) {
  const has = compDays.some((d) => isSameDay(d, date));
  if (isSameDay(date, now)) return has ? "todayComp" : "todayNone";
  if (!has) return "";
  return startOfDay(date) < startOfDay(now) ? "past" : "future";
}

// kept for the older callers: the kind of a day that has a competition ("past" for the days before today)
export function dayKind(date, compDays, now = new Date()) {
  if (!compDays.some((d) => isSameDay(d, date))) return "";
  return startOfDay(date) < startOfDay(now) ? "past" : "future";
}

// react-day-picker props for a calendar with the marks
export function markProps(compDays, now = new Date()) {
  return {
    modifiers: {
      compPast: (d) => dayMark(d, compDays, now) === "past",
      compFuture: (d) => dayMark(d, compDays, now) === "future",
      compTodayYes: (d) => dayMark(d, compDays, now) === "todayComp",
      compTodayNo: (d) => dayMark(d, compDays, now) === "todayNone",
    },
    modifiersClassNames: {
      compPast: "cm-past",
      compFuture: "cm-future",
      compTodayYes: "cm-today-yes",
      compTodayNo: "cm-today-no",
    },
  };
}

// the rings are drawn inside the button of the day (inset shadow), so the rows of the calendar keep their size;
// v6.044 — the day picked by the user is NOT filled any more (it looked like today with a competition): it gets a small
// dot under its number and keeps its own mark (ring / filled circle of today)
export const MARK_CSS = `
  .rdp .rdp-day.rdp-day_selected { position: relative; background-color: transparent; color: inherit; border-color: transparent; font-weight: 700; }
  .rdp .rdp-day.rdp-day_selected::after { content: ""; position: absolute; left: 50%; bottom: 3px; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background-color: ${MARK_TODAY}; }
  .rdp .rdp-day.cm-past { box-shadow: inset 0 0 0 2px ${MARK_PAST}; border-radius: 100%; font-weight: 700; }
  .rdp .rdp-day.cm-future { box-shadow: inset 0 0 0 2px ${MARK_FUTURE}; border-radius: 100%; font-weight: 700; }
  .rdp .rdp-day.cm-today-no { box-shadow: inset 0 0 0 2px ${MARK_TODAY}; border-radius: 100%; }
  .rdp .rdp-day.cm-today-yes { background-color: ${MARK_TODAY}; color: white; border-radius: 100%; font-weight: 700; }
  .rdp .rdp-day.cm-today-yes.rdp-day_selected::after { background-color: white; }
`;

export function CalendarLegend() {
  const { t } = useLanguage();
  const ring = (c) => ({ boxShadow: `inset 0 0 0 2px ${c}` });
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-muted-foreground mt-1" data-testid="calendar-legend">
      <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full inline-block" style={ring(MARK_PAST)} data-testid="lg-past" /> {t("cf.legendPast")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full inline-block" style={ring(MARK_FUTURE)} data-testid="lg-future" /> {t("cf.legendFuture")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full inline-block" style={{ backgroundColor: MARK_TODAY }} data-testid="lg-today-yes" /> {t("cf.legendTodayYes")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full inline-block" style={ring(MARK_TODAY)} data-testid="lg-today-no" /> {t("cf.legendTodayNo")}</span>
      <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 inline-flex items-center justify-center" data-testid="lg-selected"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: MARK_TODAY }} /></span> {t("cf.legendSelected")}</span>
    </div>
  );
}
