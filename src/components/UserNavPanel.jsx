import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { navPathLabel } from "@/lib/navPathLabels";

// v7.017 - administrator only: the pages (menus) ONE user opened (server/routes/analytics.ts "user-nav").
// Recorded from version 7.017 on, kept 90 days; only the page name, never what is inside the page. Terms section 20.
const PERIODS = [7, 30, 90];

function when(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("bg-BG", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function UserNavPanel({ userId }) {
  const [days, setDays] = useState(30);
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: "" }));
    base44.analytics
      .userNav(userId, days)
      .then((data) => { if (!cancelled) setState({ loading: false, error: "", data }); })
      .catch((e) => { if (!cancelled) setState({ loading: false, error: e?.message || "Грешка", data: null }); });
    return () => { cancelled = true; };
  }, [userId, days, tick]);

  const d = state.data;
  const max = d && d.pages.length ? Math.max(...d.pages.map((p) => p.views)) : 1;

  return (
    <div className="pt-2 border-t border-slate-50 dark:border-border space-y-2" data-testid="user-nav-panel">
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-xs font-medium text-slate-600 dark:text-foreground">Отворени менюта:</span>
        {PERIODS.map((p) => (
          <button
            key={p}
            onClick={() => setDays(p)}
            className={`text-xs px-2 py-1 rounded-full ${days === p ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground"}`}
          >
            {p} дни
          </button>
        ))}
        <button onClick={() => setTick((x) => x + 1)} className="text-xs px-2 py-1 rounded-full bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground">Обнови</button>
      </div>

      {state.loading && <p className="text-xs text-slate-400">Зареждане…</p>}
      {state.error && <p className="text-xs text-red-600">Не се зареди: {state.error}</p>}

      {d && !state.loading && !state.error && (
        d.total === 0 ? (
          <p className="text-xs text-slate-400" data-testid="user-nav-empty">
            Няма записани отворени страници за този период. Записът започва от версия 7.017 и пази последните 90 дни;
            потребителят трябва да е приел условията и да е отварял приложението след обновлението.
          </p>
        ) : (
          <>
            <p className="text-xs text-slate-500">
              {d.total} {d.total === 1 ? "отваряне" : "отваряния"} на {d.pages.length} {d.pages.length === 1 ? "страница" : "страници"}
              {" · "}първо: {when(d.first_at)}{" · "}последно: {when(d.last_at)}
              {" · "}активни дни: {d.daily.length}
            </p>
            <div className="space-y-1" data-testid="user-nav-pages">
              {d.pages.map((p) => (
                <div key={p.path} className="text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="truncate text-slate-700 dark:text-foreground" title={p.path}>{navPathLabel(p.path)}</span>
                    <span className="whitespace-nowrap text-slate-400">{p.views} · {when(p.last_at)}</span>
                  </div>
                  <div className="h-1 rounded bg-slate-100 dark:bg-accent">
                    <div className="h-1 rounded bg-cyan-500" style={{ width: `${Math.max(3, Math.round((p.views / max) * 100))}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <details className="text-xs">
              <summary className="cursor-pointer text-slate-500">Последни {d.recent.length} отваряния (по ред)</summary>
              <ol className="mt-1 space-y-0.5 text-slate-500" data-testid="user-nav-recent">
                {d.recent.map((r, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate" title={r.path}>{navPathLabel(r.path)}</span>
                    <span className="whitespace-nowrap text-slate-400">{when(r.at)}</span>
                  </li>
                ))}
              </ol>
            </details>
          </>
        )
      )}
    </div>
  );
}
