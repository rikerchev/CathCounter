import React from "react";
import { FlaskConical, RotateCcw, LogOut } from "lucide-react";
import { isDemoMode, exitDemoMode } from "@/lib/demo/demoMode";
import { useLanguage } from "@/lib/i18n";

// v4.035 — thin bar shown on every page while the demo mode is on (nothing
// when it is off). Lives inside Layout's sticky top group, so it stays on top.
export default function DemoBar() {
  const { t } = useLanguage();
  if (!isDemoMode()) return null;
  return (
    <div className="bg-amber-400 text-amber-950 text-xs px-3 py-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <span className="flex items-center gap-1 font-semibold">
        <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
        {t("auth.demoBar")}
      </span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="flex items-center gap-1 rounded bg-white/70 px-2 py-0.5 font-medium hover:bg-white"
        title={t("auth.demoResetTip")}
      >
        <RotateCcw className="w-3 h-3" aria-hidden="true" />
        {t("auth.demoReset")}
      </button>
      <button
        type="button"
        onClick={() => exitDemoMode()}
        className="flex items-center gap-1 rounded bg-white/70 px-2 py-0.5 font-medium hover:bg-white"
      >
        <LogOut className="w-3 h-3" aria-hidden="true" />
        {t("auth.demoExit")}
      </button>
    </div>
  );
}
