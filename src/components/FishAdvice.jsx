import React, { useState } from "react";
import { Lightbulb, X, Thermometer, Gauge, Wind, ChevronDown, ChevronUp } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import Weather48Chart, { seriesColor, useIsDark } from "@/components/Weather48Chart";

// v3.174 — smart fish-activity advice cards for the live session (see
// src/lib/fishActivity.js for the rules and ActiveSession.jsx for when they
// appear): session start, a drastic weather change after a landed fish, and
// 10 casts without a catch.
// v3.192 — compact chips (icon + short text, one row), smaller summary font.
// v3.191 — layout: header, weather chips, the SUMMARY, then the details in a small scroll box (the rod timer stays in view).
// v3.190 — a "where and when" section (relief, bottom type, best spot, time of day).
// v3.176 — one integrated analysis (temperature -> pressure -> wind) with ONE
// recommendation; the three readings are tappable chips that open a 48 h chart.

const CHIP_ICON = { temp: Thermometer, press: Gauge, wind: Wind };

const LEVEL_STYLE = {
  excellent: "bg-emerald-200 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200",
  high: "bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-300",
  good: "bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-300",
  medium: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  low: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
  veryLow: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
};

// v4.007 — the card and its detailed analysis can be folded/unfolded. With `compact`
// (the competition: the analysis of the spots has the priority there) both start
// folded; otherwise both start open, as before.
// v4.008 — ONE "x" closes all the advice (not every card separately): it sits on the
// first card (onDismissAll), or is left out (showDismiss=false) when the analysis of
// the spots above has it.
export default function FishAdvice({ items, onDismiss, onDismissAll, showDismiss = true, lat, lng, compact = false }) {
  const { t } = useLanguage();
  const dark = useIsDark();
  // which element's chart is open, per card: { [cardId]: "temp" | "press" | "wind" }
  const [open, setOpen] = useState({});
  const [cardOpen, setCardOpen] = useState({}); // { [cardId]: bool } — default: !compact
  const [detailsOpen, setDetailsOpen] = useState({}); // { [cardId]: bool } — default: !compact
  // v3.186 — a card is read once and closed, so it is always shown in full (the
  // v3.185 collapsed mode is gone); the chips still open the 48 h chart.
  if (!items || items.length === 0) return null;

  const toggle = (cardId, id) => setOpen((s) => ({ ...s, [cardId]: s[cardId] === id ? null : id }));

  return (
    <div className="space-y-2">
      {items.map((a, cardIdx) => {
        // cards saved by v3.174/175 have plain-string lines, no chips and "action"
        const lines = (a.lines || []).map((l) => (typeof l === "string" ? { id: null, text: l } : l));
        const chips = a.chips || [];
        const conclusion = a.conclusion || a.action;
        const sel = open[a.id] || null;
        const isOpen = cardOpen[a.id] ?? !compact;
        const isDetailsOpen = detailsOpen[a.id] ?? !compact;
        return (
          <div key={a.id} className="rounded-xl bg-white dark:bg-card border border-cyan-100 dark:border-border shadow-sm px-3 py-2 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => setCardOpen((s) => ({ ...s, [a.id]: !isOpen }))}
                aria-expanded={isOpen}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 flex-1 text-left"
              >
                <Lightbulb className="w-4 h-4 text-amber-500 flex-shrink-0" />
                <span className="text-sm font-semibold text-slate-800 dark:text-foreground">{t("fa.title." + a.kind)}</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${LEVEL_STYLE[a.level] || ""}`}>{a.activity}</span>
                {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>
              {cardIdx === 0 && showDismiss && (
                <button
                  type="button"
                  onClick={() => (onDismissAll ? onDismissAll() : onDismiss(a.id))}
                  aria-label={t("fa.dismiss")}
                  className="p-1 -m-1 text-slate-400 hover:text-slate-600 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {isOpen && (
              <>
            {chips.length > 0 ? (
              <div>
                <div className="flex flex-wrap gap-1">
                  {chips.map((c) => {
                    const Icon = CHIP_ICON[c.id];
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggle(a.id, c.id)}
                        aria-pressed={sel === c.id}
                        aria-label={t("fa.h." + c.id) + ": " + c.text}
                        title={t("fa.h." + c.id)}
                        style={{ borderColor: seriesColor(c.id, dark), color: seriesColor(c.id, dark) }}
                        className={`inline-flex items-center gap-1 text-[11px] leading-none px-2 py-1 rounded-full border min-h-[26px] ${sel === c.id ? "bg-slate-100 dark:bg-accent font-semibold" : "bg-white dark:bg-card"}`}
                      >
                        {Icon && <Icon className="w-3 h-3 flex-shrink-0" />}
                        {c.text}
                      </button>
                    );
                  })}
                </div>
                {!sel && <p className="text-[11px] text-slate-500 dark:text-muted-foreground mt-1">{t("fa.chart.hint")}</p>}
              </div>
            ) : (
              a.now && <p className="text-xs text-slate-500 dark:text-muted-foreground">{a.now}</p>
            )}

            {sel && (
              <div className="space-y-1">
                <Weather48Chart sel={sel} lat={lat} lng={lng} />
                <button type="button" onClick={() => toggle(a.id, sel)} className="text-xs text-slate-500 dark:text-muted-foreground underline">
                  {t("fa.chart.hide")}
                </button>
              </div>
            )}

            {/* v3.191 — the summary comes right after the weather data; every detail sits in
                a small scroll box so the rod timer below stays in view */}
            <p className="text-[13px] leading-snug font-medium text-cyan-800 dark:text-cyan-200 bg-cyan-50 dark:bg-cyan-900/30 rounded-lg px-3 py-1.5">{conclusion}</p>
            <button
              type="button"
              onClick={() => setDetailsOpen((s) => ({ ...s, [a.id]: !isDetailsOpen }))}
              aria-expanded={isDetailsOpen}
              className="flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-muted-foreground"
            >
              {isDetailsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {t("fa.details")}
            </button>
            {isDetailsOpen && (
            <div className="max-h-32 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 dark:border-border bg-slate-50/60 dark:bg-muted/20 px-2.5 py-2 space-y-2" tabIndex={0}>
              {a.intro && <p className="text-sm text-slate-600 dark:text-muted-foreground">{a.intro}</p>}

              {a.changes && a.changes.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground mb-0.5">{t("fa.whatChanged")}</p>
                  <ul className="text-sm text-slate-700 dark:text-foreground space-y-0.5 list-disc pl-4">
                    {a.changes.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              {a.noChange && <p className="text-sm text-slate-700 dark:text-foreground">{a.noChange}</p>}

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{t("fa.h.analysis")}</p>
                {lines.map((l, i) => (
                  <div key={i} className="text-sm text-slate-700 dark:text-foreground">
                    {l.id && (
                      <button
                        type="button"
                        onClick={() => toggle(a.id, l.id)}
                        style={{ color: seriesColor(l.id, dark) }}
                        className="text-xs font-semibold block text-left"
                      >
                        {i + 1}. {t("fa.h." + l.id)}
                      </button>
                    )}
                    <p>{l.text}</p>
                  </div>
                ))}
              </div>

              {a.where && a.where.items && a.where.items.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{t("fa.h.where")}</p>
                  {a.where.items.map((it) => (
                    <div key={it.id} className="text-sm text-slate-700 dark:text-foreground">
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{it.h}</p>
                      <p>{it.text}</p>
                    </div>
                  ))}
                  {a.where.note && <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{a.where.note}</p>}
                </div>
              )}
              <div aria-hidden="true" className="pointer-events-none sticky bottom-0 h-3 -mx-2.5 bg-gradient-to-t from-slate-50 dark:from-card to-transparent" />
            </div>
            )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
