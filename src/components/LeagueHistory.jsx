import React, { useEffect, useState } from "react";
import { History } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useLanguage } from "@/lib/i18n";

// v6.050 — the history of a league (written by the server): changes of the regulation, corrections of the results of a
// finished round, changes of the rounds. The standing is derived from the results, so a correction shows here and in the standing.
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

function showValue(v) {
  if (v == null || v === "") return "—";
  const j = typeof v === "string" ? parse(v) : v;
  if (Array.isArray(j)) return j.map((x) => (x == null ? "–" : x)).join(" / ");
  return String(v);
}

const fill = (s, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);

export function describeEntry(e, t) {
  const d = parse(e.detail) || {};
  if (e.kind === "rules") {
    const from = d.from || {};
    const to = d.to || {};
    const changed = Object.keys(to).filter((k) => JSON.stringify(from[k]) !== JSON.stringify(to[k])).map((k) => t(`lg.rk.${k}`)).join(", ");
    return fill(t("lg.h.rules"), { v: d.version ?? "?", what: changed || "—" });
  }
  if (e.kind === "result") {
    if (d.field === "registration") return fill(t("lg.h.result"), { n: d.round_no ?? "?", name: d.name || "", field: t("lg.f.registration"), old: "", new: "" }).replace(/:\s*→\s*$/, "").trim();
    return fill(t("lg.h.result"), { n: d.round_no ?? "?", name: d.name || "", field: t(`lg.f.${d.field}`), old: showValue(d.old), new: showValue(d.new) });
  }
  if (e.kind === "round") return fill(t("lg.h.round"), { n: d.round_no ?? "?", wb: d.water_body || "", status: t(`lg.rs.${d.status}`) });
  if (e.kind === "member") return fill(t(d.op === "removed" ? "lg.h.memberOut" : "lg.h.memberIn"), { kind: d.kind === "team" ? t("team.teamWord") : t("lg.player"), name: d.name || "" });
  return e.kind || "";
}

export default function LeagueHistory({ leagueId, reloadKey = 0 }) {
  const { t, lang } = useLanguage();
  const [items, setItems] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rows = (await base44.entities.LeagueAudit.filter({ league_id: leagueId })) || [];
        rows.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
        if (alive) setItems(rows);
      } catch { if (alive) setItems([]); }
    })();
    return () => { alive = false; };
  }, [leagueId, reloadKey]);
  if (items == null) return null;
  return (
    <div className="space-y-1.5" data-testid="league-history">
      <p className="text-sm font-bold text-slate-800 dark:text-foreground flex items-center gap-1.5"><History className="w-4 h-4" /> {t("lg.history")} ({items.length})</p>
      {items.length === 0 && <p className="text-xs text-slate-400">{t("lg.noHistory")}</p>}
      <div className="max-h-56 overflow-y-auto space-y-1">
        {items.map((e) => (
          <div key={e.id} className="rounded-lg bg-slate-50 dark:bg-accent px-2 py-1.5 text-xs" data-testid="league-history-row">
            <p className="text-slate-700 dark:text-foreground break-words">{describeEntry(e, t)}</p>
            <p className="text-[10px] text-slate-400">{e.created_at ? new Date(e.created_at).toLocaleString(lang) : ""}{e.actor_name ? ` · ${e.actor_name}` : ""}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
