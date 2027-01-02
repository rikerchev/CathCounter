import React, { useMemo } from "react";
import { Timer } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { groupCatchesIntoSessions } from "@/lib/sessions";
import { parseCatchDate } from "@/lib/dateUtils";
import { avgOfCatches, formatCastTime } from "@/lib/castAverage";

// v7.072 - Statistics: the successful average cast time (from the cast to the fish landed) of the chosen catches, and of every past
// session of the angler. `all` = the angler's own catches (the numbering of the sessions is the same as in the Sessions page),
// `filtered` = the catches the filters of the page let through.
const MAX_SESSIONS = 10;
const fmtDay = (d) => (Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "numeric" }));

export default function CastAvgStats({ all, filtered }) {
  const { t } = useLanguage();
  const overall = useMemo(() => avgOfCatches(filtered), [filtered]);
  const rows = useMemo(() => {
    const keep = new Set(filtered);
    const sessions = groupCatchesIntoSessions((all || []).filter((c) => { try { return !Number.isNaN(parseCatchDate(c).getTime()); } catch { return false; } }));
    const out = [];
    sessions.forEach((s, i) => {
      const a = avgOfCatches(s.filter((c) => keep.has(c)));
      if (a.n > 0) out.push({ number: i + 1, date: fmtDay(parseCatchDate(s[0])), ...a });
    });
    return out.slice(-MAX_SESSIONS).reverse();
  }, [all, filtered]);
  if (overall.n === 0) return null;
  const max = Math.max(...rows.map((r) => r.avg), 1);
  return (
    <div className="rounded-2xl bg-white border border-slate-100 p-4 shadow-sm space-y-3" data-testid="cast-avg-card">
      <div className="flex items-center gap-2">
        <Timer className="w-4 h-4 text-cyan-600" />
        <h3 className="text-sm font-semibold text-slate-700">{t("castAvg.title")}</h3>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-black text-cyan-600" data-testid="cast-avg-overall">{formatCastTime(overall.avg)}</span>
        <span className="text-xs text-slate-400">{t("castAvg.count").replace("{n}", String(overall.n))}</span>
      </div>
      {rows.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-slate-400">{t("castAvg.bySession")}</p>
          {rows.map((r) => (
            <div key={r.number} className="grid grid-cols-[7rem_1fr_auto] items-center gap-2 text-xs" data-testid="cast-avg-session">
              <span className="text-slate-600 truncate">{t("sessions.sessionLabel")} {r.number} <span className="text-slate-400">· {r.date}</span></span>
              <span className="h-2 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-cyan-500" style={{ width: `${Math.max(4, Math.round((r.avg / max) * 100))}%` }} /></span>
              <span className="tabular-nums text-slate-700 text-right">{formatCastTime(r.avg)} <span className="text-slate-400">· {r.n}</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
