import React from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, ReferenceArea, ReferenceLine } from "recharts";
import { useLanguage } from "@/lib/i18n";
import { SERIES, seriesColor, useIsDark } from "@/components/Weather48Chart";

// v3.195 — the weather around a PLANNED day (see lib/fishingPlan.js forecastSeries):
// 48 h before midday of the day to 12 h after it, from the forecast. Same look as
// the 48 h chart of the live advice. The x values are local times of the place
// labelled as UTC, so everything here reads the UTC fields.

const pad2 = (n) => String(n).padStart(2, "0");
const dayLabel = (ms) => {
  const d = new Date(ms);
  return d.getUTCHours() === 0 ? `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}` : `${pad2(d.getUTCHours())}:00`;
};
const fullLabel = (ms) => {
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)} ${pad2(d.getUTCHours())}:00`;
};

function ChartTooltip({ active, payload, label, t, dark }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload || {};
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs shadow">
      <p className="font-medium text-slate-700 dark:text-slate-100">{fullLabel(label)}</p>
      {Object.keys(SERIES).map((k) =>
        row[k] != null ? (
          <p key={k} className="font-medium" style={{ color: seriesColor(k, dark) }}>
            {t(`fa.chart.short.${k}`)}: {row[k]} {SERIES[k].unit}
          </p>
        ) : null,
      )}
    </div>
  );
}

export default function PlanChart({ data, sel, onSel, title, note }) {
  const { t } = useLanguage();
  const dark = useIsDark();
  if (!data || !data.points || data.points.length < 2) return null;
  const grid = dark ? "#475569" : "#cbd5e1";
  const axisText = dark ? "#cbd5e1" : "#475569";
  const ticks = data.points.filter((p) => new Date(p.t).getUTCHours() % 12 === 0).map((p) => p.t);
  const dim = (k) => (sel !== k ? 0.5 : 1);
  const width = (k) => (sel === k ? 3.5 : 2.5);
  const domainOf = (k) =>
    k === "wind" ? [0, (max) => Math.ceil(max + 1)] : [(min) => Math.floor(min - 2), (max) => Math.ceil(max + 2)];

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{title || t("plan.chart.title")}</p>
      <div className="flex flex-wrap gap-1">
        {Object.keys(SERIES).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onSel(k)}
            aria-pressed={sel === k}
            style={{ borderColor: seriesColor(k, dark), color: seriesColor(k, dark) }}
            className={`text-[11px] leading-none px-2 py-1 rounded-full border min-h-[26px] ${sel === k ? "bg-slate-100 dark:bg-accent font-semibold" : "bg-white dark:bg-card"}`}
          >
            {t(`fa.chart.short.${k}`)}
          </button>
        ))}
      </div>
      <div style={{ width: "100%", height: 210 }}>
        <ResponsiveContainer>
          <LineChart data={data.points} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={grid} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              ticks={ticks}
              tickFormatter={dayLabel}
              tick={{ fontSize: 10, fill: axisText }}
              stroke={grid}
            />
            {Object.keys(SERIES).map((k) => (
              <YAxis
                key={k}
                yAxisId={k}
                orientation={SERIES[k].axis}
                domain={domainOf(k)}
                hide={sel !== k}
                width={34}
                tick={{ fontSize: 11, fontWeight: 600, fill: seriesColor(k, dark) }}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
              />
            ))}
            {data.areas.map((a) => (
              <ReferenceArea key={a.id} yAxisId="temp" x1={a.x1} x2={a.x2} fill={dark ? "#34d399" : "#10b981"} fillOpacity={0.16} stroke="none" />
            ))}
            {data.dayStart != null && <ReferenceLine yAxisId="temp" x={data.dayStart} stroke={axisText} strokeDasharray="4 3" />}
            {data.nowT != null && data.nowT > data.points[0].t && data.nowT < data.points[data.points.length - 1].t && (
              <ReferenceLine yAxisId="temp" x={data.nowT} stroke={axisText} strokeWidth={2} label={{ value: t("plan.chart.now"), position: "insideTopRight", fill: axisText, fontSize: 10, fontWeight: 700 }} />
            )}
            <Tooltip content={<ChartTooltip t={t} dark={dark} />} />
            {Object.keys(SERIES).map((k) => (
              <Line
                key={k}
                yAxisId={k}
                type="monotone"
                dataKey={k}
                stroke={seriesColor(k, dark)}
                strokeWidth={width(k)}
                strokeOpacity={dim(k)}
                dot={false}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {(note === undefined ? t("plan.chart.note") : note) ? (
        <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{note === undefined ? t("plan.chart.note") : note}</p>
      ) : null}
    </div>
  );
}
