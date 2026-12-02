import React from "react";
import { FlaskConical, RotateCcw, LogOut } from "lucide-react";
import { isDemoMode, getDemoRole, setDemoRole, exitDemoMode, DEMO_ROLES } from "@/lib/demo/demoMode";

const ROLE_NAMES = {
  user: "Потребител",
  water_owner: "Търговец",
  advertiser: "Рекламодател",
  admin: "Администратор",
};

// v4.035 — thin bar shown on every page while the demo mode is on (nothing
// when it is off). Lives inside Layout's sticky top group, so it stays on top.
export default function DemoBar() {
  if (!isDemoMode()) return null;
  return (
    <div className="bg-amber-400 text-amber-950 text-xs px-3 py-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <span className="flex items-center gap-1 font-semibold">
        <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
        ДЕМО РЕЖИМ: променяй свободно, нищо не се записва
      </span>
      <label className="flex items-center gap-1">
        Роля:
        <select
          value={getDemoRole()}
          onChange={(e) => { setDemoRole(e.target.value); window.location.reload(); }}
          className="rounded bg-white/80 px-1 py-0.5 text-xs"
        >
          {DEMO_ROLES.map((r) => (
            <option key={r} value={r}>{ROLE_NAMES[r]}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="flex items-center gap-1 rounded bg-white/70 px-2 py-0.5 font-medium hover:bg-white"
        title="Връща демо данните в началното им състояние"
      >
        <RotateCcw className="w-3 h-3" aria-hidden="true" />
        Начални данни
      </button>
      <button
        type="button"
        onClick={() => exitDemoMode()}
        className="flex items-center gap-1 rounded bg-white/70 px-2 py-0.5 font-medium hover:bg-white"
      >
        <LogOut className="w-3 h-3" aria-hidden="true" />
        Изход от демото
      </button>
    </div>
  );
}
