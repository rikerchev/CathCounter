import React, { useState } from "react";
import { useLanguage } from "@/lib/i18n";

// v6.051 — the dynamics of the general standing: points or place after each finished round, one line per participant / team
// (the best 8 of the standing). Colours: the categorical palette of the app in a fixed order, validated for light and dark
// (the color follows the competitor, the order is that of the names, not of the places). The table of the standing under the
// chart holds the same numbers. Hover / touch shows the standing after a round.
const CSS = `
.lg-chart{--lg-surface:#ffffff;--lg-ink:#191919;--lg-ink2:#666666;--lg-grid:#e8e8e8;
--lg-s1:#257de0;--lg-s2:#f47230;--lg-s3:#00b894;--lg-s4:#f2a600;--lg-s5:#ee7fac;--lg-s6:#008a17;--lg-s7:#6a4ce2;--lg-s8:#ec4647}
.dark .lg-chart{--lg-surface:#0a0a0a;--lg-ink:#efefef;--lg-ink2:#9c9c9c;--lg-grid:#2a2a2a;
--lg-s1:#338ced;--lg-s2:#e76624;--lg-s3:#00a888;--lg-s4:#d28e05;--lg-s5:#e24d8b;--lg-s6:#0aac23;--lg-s7:#9887ef;--lg-s8:#eb6263}
`;
const W = 640, H = 250, ML = 34, MT = 12, MB = 26;
const MAX_SERIES = 8;
const dash = (i) => (i >= 4 ? "5 3" : undefined); // a second encoding besides the color for the slots 5-8

export default function LeagueChart({ progress, kind }) {
  const { t } = useLanguage();
  const [metric, setMetric] = useState("points");
  const [hover, setHover] = useState(null);
  if (!progress || progress.labels.length < 2) return null;
  const top = progress.series.slice(0, MAX_SERIES);
  // the color follows the competitor: slots in the order of the names
  const slotOf = new Map([...top].sort((a, b) => a.name.localeCompare(b.name)).map((s, i) => [s.key, i]));
  const n = progress.labels.length;
  const values = (s) => (metric === "points" ? s.points : s.ranks);
  const all = top.flatMap((s) => values(s).filter((v) => v != null));
  const maxRank = Math.max(1, ...progress.series.map((s) => Math.max(...s.ranks.filter((v) => v != null), 1)));
  const lo = metric === "points" ? 0 : 1;
  const hi = metric === "points" ? Math.max(1, ...all) : Math.max(2, maxRank);
  const ML2 = ML;
  const MR = top.length <= 4 ? 78 : 12; // room for the direct labels (up to 4 series)
  const x = (i) => ML2 + (n === 1 ? 0 : (i * (W - ML2 - MR)) / (n - 1));
  const y = (v) => (metric === "points" ? H - MB - ((v - lo) / (hi - lo)) * (H - MB - MT) : MT + ((v - lo) / (hi - lo)) * (H - MB - MT));
  const ticks = metric === "points"
    ? [0, 1, 2, 3, 4].map((k) => Math.round((hi * k) / 4))
    : Array.from({ length: Math.min(hi, 6) }, (_, k) => 1 + Math.round((k * (hi - 1)) / Math.max(1, Math.min(hi, 6) - 1)));
  const uniqueTicks = [...new Set(ticks)];
  const color = (s) => `var(--lg-s${(slotOf.get(s.key) ?? 0) + 1})`;
  const path = (s) => values(s).map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(" ");
  // direct labels at the end of the lines (4 or fewer), pushed apart when they collide
  const ends = top.length <= 4
    ? top.map((s) => ({ s, y: y(values(s)[n - 1] ?? lo) })).sort((a, b) => a.y - b.y).reduce((acc, e) => { const prev = acc[acc.length - 1]; acc.push({ ...e, y: prev && e.y - prev.y < 12 ? prev.y + 12 : e.y }); return acc; }, [])
    : [];
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = ((e.clientX ?? (e.touches && e.touches[0].clientX)) - rect.left) / rect.width * W;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - cx) < Math.abs(x(best) - cx)) best = i;
    setHover(best);
  };
  const tipRows = hover == null ? [] : top.map((s) => ({ s, v: values(s)[hover] })).filter((r) => r.v != null).sort((a, b) => (metric === "points" ? (progress.lowerBetter ? a.v - b.v : b.v - a.v) : a.v - b.v));
  return (
    <div className="lg-chart space-y-2" data-testid={`league-chart-${kind}`}>
      <style>{CSS}</style>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.dynamics")}</p>
        <div className="inline-flex rounded-md border border-slate-200 dark:border-border overflow-hidden text-xs" role="group">
          {["points", "place"].map((m) => (
            <button key={m} type="button" onClick={() => setMetric(m === "place" ? "rank" : "points")} className={`px-2.5 py-1 ${(m === "place" ? "rank" : "points") === metric ? "bg-cyan-600 text-white" : "text-slate-600 dark:text-muted-foreground"}`} data-testid={`chart-metric-${m}`}>{t(`lg.metric.${m}`)}</button>
          ))}
        </div>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto touch-pan-y" role="img" aria-label={t("lg.dynamics")} onMouseMove={onMove} onMouseLeave={() => setHover(null)} onTouchMove={onMove} onTouchEnd={() => setHover(null)}>
          {uniqueTicks.map((tv) => (
            <g key={tv}>
              <line x1={ML2} x2={W - MR} y1={y(tv)} y2={y(tv)} stroke="var(--lg-grid)" strokeWidth="1" />
              <text x={ML2 - 6} y={y(tv) + 4} textAnchor="end" fontSize="11" fill="var(--lg-ink2)">{tv}</text>
            </g>
          ))}
          {progress.labels.map((lab, i) => (
            <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--lg-ink2)">{t("lg.roundShort")}{lab}</text>
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={MT} y2={H - MB} stroke="var(--lg-ink2)" strokeWidth="1" strokeDasharray="3 3" />}
          {top.map((s, si) => (
            <g key={s.key}>
              <polyline points={path(s)} fill="none" stroke={color(s)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={dash(slotOf.get(s.key))} />
              {values(s).map((v, i) => (v == null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 4} fill={color(s)} stroke="var(--lg-surface)" strokeWidth="2" />))}
            </g>
          ))}
          {ends.map((e) => (
            <text key={e.s.key} x={W - MR + 8} y={e.y + 4} fontSize="11" fill="var(--lg-ink)">{e.s.name.length > 11 ? `${e.s.name.slice(0, 10)}…` : e.s.name}</text>
          ))}
        </svg>
        {hover != null && (
          <div className="pointer-events-none absolute top-1 right-1 max-w-[60%] rounded-lg border border-slate-200 dark:border-border bg-white/95 dark:bg-card/95 px-2 py-1.5 text-[11px] shadow-sm" data-testid="chart-tooltip">
            <p className="font-bold mb-0.5 text-slate-700 dark:text-foreground">{t("lg.afterRound")} {t("lg.roundShort")}{progress.labels[hover]}</p>
            {tipRows.map((r) => (
              <p key={r.s.key} className="flex items-center gap-1.5 text-slate-700 dark:text-foreground">
                <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color(r.s) }} />
                <span className="truncate">{r.s.name}</span>
                <span className="ml-auto pl-2 font-medium">{Number.isInteger(r.v) ? r.v : Math.round(r.v * 100) / 100}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1" data-testid="chart-legend">
        {top.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-muted-foreground">
            <span className="inline-block w-3 h-0.5 rounded" style={{ background: color(s) }} /> {s.name}
          </span>
        ))}
      </div>
      {progress.series.length > MAX_SERIES && <p className="text-[10px] text-slate-400">{t("lg.chartTop").replace("{n}", String(MAX_SERIES))}</p>}
    </div>
  );
}
