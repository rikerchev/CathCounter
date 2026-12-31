import React from "react";
import { AlertTriangle } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

// v7.068 - the check by sessions under the place filter: a session that is only partly in the chosen place says how many of its
// catches are here and where the others are, so the numbers of Statistics can always be compared with the Sessions page.
const fmtDay = (iso) => { const d = new Date(`${iso}T12:00:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(); };

export default function PlaceSessionCheck({ report }) {
  const { t } = useLanguage();
  if (!report || report.length === 0) return null;
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1" data-testid="session-check">
      <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="w-3.5 h-3.5" /> {t("stats.sessionCheck")}</p>
      {report.map((r) => (
        <p key={r.number} data-testid="session-check-row">
          {t("stats.sessionPartial").replace("{n}", String(r.number)).replace("{date}", r.date ? fmtDay(r.date) : "").replace("{a}", String(r.inside)).replace("{b}", String(r.total))}
          {" "}
          {t("stats.sessionElsewhere")} {r.elsewhere.map((e) => `${e.name || t("stats.noPlace")} (${e.count})`).join(", ")}
        </p>
      ))}
    </div>
  );
}
