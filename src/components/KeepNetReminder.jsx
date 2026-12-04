import React, { useState, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Fish, RefreshCw } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useToast } from "@/components/ui/use-toast";
import * as sessionStore from "@/lib/sessionStore";
import { keepnetDue } from "@/lib/keepnet";
import { playBeeps } from "@/lib/beep";

// v5.008 — the reminder to change the keepnet, the same in the normal session and in the
// competition. One slim row: the switch, the weight in the keepnet against the limit (the
// limit is editable, 20 kg by default) and — when the limit is reached — the reminder with the
// button "Сменен" (asks, then starts the count again from zero).
export default function KeepNetReminder() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [k, setK] = useState(() => ({ ...sessionStore.getKeepnet() }));
  const [limitText, setLimitText] = useState(String(k.limit));
  const [editing, setEditing] = useState(false);

  useEffect(() => sessionStore.subscribe(() => setK({ ...sessionStore.getKeepnet() })), []);
  useEffect(() => {
    if (!editing) setLimitText(String(k.limit));
  }, [k.limit, editing]);

  const due = keepnetDue(k);

  // the reminder itself: once for a keepnet (the flag is saved, so a reload or another device
  // does not repeat it)
  useEffect(() => {
    if (!due || k.alerted) return;
    sessionStore.markKeepnetAlerted();
    toast({ title: t("keepnet.toastDue").replace("{kg}", String(Math.round(k.net * 10) / 10)) });
    try {
      playBeeps(3, 0.6);
    } catch {
      // no sound
    }
    try {
      if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    } catch {
      // no vibration
    }
  }, [due, k.alerted, k.net, t, toast]);

  const commitLimit = () => {
    setEditing(false);
    sessionStore.setKeepnetLimit(limitText);
    setLimitText(String(sessionStore.getKeepnet().limit));
  };

  const changed = () => {
    if (!window.confirm(t("keepnet.changeConfirm"))) return;
    sessionStore.changeKeepnet();
  };

  const pct = Math.max(0, Math.min(100, (k.net / k.limit) * 100));
  const net = Math.round(k.net * 10) / 10;

  return (
    <div
      className={`rounded-xl border shadow-sm px-2.5 py-1.5 ${
        due
          ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-500/40"
          : "bg-white dark:bg-card border-slate-100 dark:border-border"
      }`}
      title={t("keepnet.hint")}
    >
      <div className="flex items-center gap-2 min-w-0">
        <label className="flex items-center gap-2 cursor-pointer select-none min-w-0">
          <input
            type="checkbox"
            checked={k.enabled}
            onChange={(e) => sessionStore.setKeepnetEnabled(e.target.checked)}
            className="w-4 h-4 accent-cyan-600 flex-shrink-0"
          />
          <Fish className="w-4 h-4 text-cyan-600 flex-shrink-0" />
          <span className="text-sm font-semibold text-slate-800 dark:text-foreground truncate">{t("keepnet.title")}</span>
        </label>
        {k.enabled && (
          <div className="ml-auto flex items-center gap-1.5 flex-shrink-0">
            <span className={`text-sm font-bold tabular-nums ${due ? "text-amber-700 dark:text-amber-300" : "text-slate-700 dark:text-foreground"}`}>
              {net}
            </span>
            <span className="text-xs text-slate-400">/</span>
            <Input
              value={limitText}
              inputMode="decimal"
              aria-label={t("keepnet.limit")}
              title={t("keepnet.limit")}
              onFocus={() => setEditing(true)}
              onChange={(e) => setLimitText(e.target.value.replace(/[^0-9.,]/g, "").slice(0, 5))}
              onBlur={commitLimit}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="h-7 w-14 px-1.5 text-center text-sm"
            />
            <span className="text-xs text-slate-500 dark:text-muted-foreground">kg</span>
            <Button
              type="button"
              variant={due ? "default" : "outline"}
              onClick={changed}
              className={`h-7 px-2 text-xs ${due ? "bg-amber-600 hover:bg-amber-700 text-white" : ""}`}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1" /> {t("keepnet.changed")}
            </Button>
          </div>
        )}
      </div>
      {k.enabled && (
        <>
          <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 dark:bg-accent overflow-hidden">
            <div
              className={`h-full rounded-full ${due ? "bg-amber-500" : "bg-cyan-500"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          {due && (
            <p className="mt-1 text-xs font-semibold text-amber-800 dark:text-amber-200">{t("keepnet.due")}</p>
          )}
        </>
      )}
    </div>
  );
}
