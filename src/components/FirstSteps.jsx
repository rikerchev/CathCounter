import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useAuth } from "@/lib/AuthContext";
import { listBait } from "@/lib/baitRepository";

// v7.004 — "Първи стъпки": a short checklist on the Табло for a new user (idea taken from a look at another
// fishing app: a new user should always see what to do next and how far he is).
// • the steps tick by themselves when the data is there (a catch, the inventory) or when the page was opened from here;
// • "Напомни ми по-късно" hides it for a day, "Пропусни" for good; it disappears when everything is done;
// • it is shown to a user who has no catch yet, or who first opened the app less than 14 days ago;
// • everything is kept in the browser of the user (localStorage, per user) — nothing is sent anywhere.
const DAY = 24 * 3600 * 1000;
const NEW_USER_MS = 14 * DAY;
const mem = new Map(); // the same state when the browser storage is not available

function load(key) {
  try {
    const raw = mem.has(key) ? mem.get(key) : localStorage.getItem(key);
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
function save(key, value) {
  const raw = JSON.stringify(value);
  mem.set(key, raw);
  try { localStorage.setItem(key, raw); } catch { /* the in-memory copy is used */ }
}

const STEPS = [
  { id: "session", labelKey: "fs.i1", to: "/active-session", done: (c) => c.catches > 0 || c.visited.session },
  { id: "catch", labelKey: "fs.i2", to: "/active-session", done: (c) => c.catches > 0 },
  { id: "gear", labelKey: "fs.i3", to: "/bait-inventory", done: (c) => c.baits > 0 || c.visited.gear },
  { id: "places", labelKey: "fs.i4", to: "/water-bodies", done: (c) => c.visited.places },
  { id: "comps", labelKey: "fs.i5", to: "/competitions", done: (c) => c.visited.comps },
  { id: "alerts", labelKey: "fs.i6", to: "/app-settings", done: (c) => c.visited.alerts },
];

export default function FirstSteps({ catchCount, loading }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const key = user ? `cc_firststeps_${user.id}` : "";
  const [state, setState] = useState(() => (key ? load(key) : {}));
  const [baits, setBaits] = useState(0);

  // the first time the app is seen by this user (decides who is "new")
  useEffect(() => {
    if (!key) return;
    const cur = load(key);
    if (!cur.first) {
      cur.first = Date.now();
      save(key, cur);
    }
    setState(cur);
  }, [key]);

  useEffect(() => {
    let cancelled = false;
    listBait().then((rows) => { if (!cancelled) setBaits(Array.isArray(rows) ? rows.length : 0); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const update = (patch) => {
    const next = { ...load(key), ...patch };
    save(key, next);
    setState(next);
  };

  const ctx = { catches: catchCount, baits, visited: state.visited || {} };
  const done = useMemo(() => STEPS.map((s) => Boolean(s.done(ctx))), [catchCount, baits, state.visited]);
  const doneCount = done.filter(Boolean).length;
  const nextIdx = done.findIndex((d) => !d);

  if (!user || loading) return null;
  if (state.skip || doneCount === STEPS.length) return null;
  if (state.later && Date.now() < state.later) return null;
  const isNew = catchCount === 0 || (state.first && Date.now() - state.first < NEW_USER_MS);
  if (!isNew) return null;

  const pct = Math.round((doneCount / STEPS.length) * 100);
  return (
    <div className="rounded-2xl bg-white dark:bg-card border border-slate-100 dark:border-border p-4 shadow-sm" data-testid="first-steps">
      <h2 className="text-sm font-semibold text-slate-700 dark:text-foreground">{t("fs.title")}</h2>
      <p className="text-xs text-slate-500 dark:text-muted-foreground mt-0.5">{t("fs.sub")}</p>
      <div className="flex items-center justify-between mt-3 text-xs text-slate-500 dark:text-muted-foreground">
        <span>{t("fs.progress").split("{done}").join(doneCount).split("{total}").join(STEPS.length)}</span>
        <span>{pct}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-accent mt-1 overflow-hidden">
        <div className="h-full bg-cyan-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
      </div>
      <ul className="mt-3 space-y-1.5">
        {STEPS.map((s, i) => (
          <li key={s.id}>
            <Link
              to={s.to}
              onClick={() => update({ visited: { ...(state.visited || {}), [s.id]: 1 } })}
              className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                i === nextIdx
                  ? "border border-cyan-300 bg-cyan-50/70 dark:bg-accent text-slate-800 dark:text-foreground font-semibold"
                  : "border border-transparent text-slate-600 dark:text-muted-foreground hover:bg-slate-50 dark:hover:bg-accent"
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                  done[i] ? "bg-emerald-500 text-white" : "border-2 border-slate-300 dark:border-border"
                }`}
              >
                {done[i] ? <Check className="w-3 h-3" /> : null}
              </span>
              <span className={`flex-1 min-w-0 ${done[i] ? "line-through opacity-60" : ""}`}>{t(s.labelKey)}</span>
              {!done[i] && <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
            </Link>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <button
          type="button"
          onClick={() => update({ later: Date.now() + DAY })}
          className="rounded-xl border border-cyan-200 bg-cyan-50/60 dark:bg-accent dark:border-border text-cyan-700 dark:text-cyan-400 text-xs font-medium py-2 px-2"
        >
          {t("fs.later")}
        </button>
        <button
          type="button"
          onClick={() => update({ skip: true })}
          className="rounded-xl border border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground text-xs font-medium py-2 px-2"
        >
          {t("fs.skip")}
        </button>
      </div>
    </div>
  );
}
