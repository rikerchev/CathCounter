import React, { useEffect, useRef, useState } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { pushStatus, enablePush } from "@/lib/pushClient";

// v6.012 — "Сигнал при пауза": the notification that reaches the phone when the organizer pauses the race, also with
// a locked screen (see lib/pushClient.js, server/routes/push.ts, public/sw.js). The permission needs a tap, so
// unless it was given already the angler turns it on here; when it is given, the device is subscribed by itself.
export default function PausePushRow() {
  const { t } = useLanguage();
  const [status, setStatus] = useState("loading");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const autoTried = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let st = await pushStatus();
      if (st === "off" && typeof Notification !== "undefined" && Notification.permission === "granted" && !autoTried.current) {
        // the permission is there (asked by the countdown signals): subscribe quietly
        autoTried.current = true;
        try {
          st = await enablePush({ ask: false });
        } catch {
          st = "off";
        }
      }
      if (!cancelled) setStatus(st);
    })();
    return () => { cancelled = true; };
  }, []);

  const turnOn = async () => {
    setBusy(true);
    setFailed(false);
    try {
      setStatus(await enablePush({ ask: true }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  if (status === "loading") return null;
  const tone = status === "on" ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-muted-foreground";
  return (
    <div className="mt-1 pt-1 border-t border-slate-100 dark:border-border flex items-center gap-2" data-testid="pause-push-row" data-status={status}>
      <BellRing className={`w-3.5 h-3.5 shrink-0 ${status === "on" ? "text-emerald-600" : "text-slate-400"}`} />
      <p className={`min-w-0 flex-1 text-[10px] leading-tight ${tone}`}>
        <span className="font-semibold">{t("tm.push.title")}</span>
        {status === "unsupported" && <> — {t("tm.push.unsupported")}</>}
        {status === "denied" && <> — {t("tm.push.denied")}</>}
        {status === "off" && <> — {t("tm.push.hint")}</>}
        {status === "on" && <> — {t("tm.push.on")}</>}
        {failed && <span className="block text-red-600 dark:text-red-400">{t("tm.push.error")}</span>}
      </p>
      {status === "off" && (
        <button
          type="button"
          onClick={turnOn}
          disabled={busy}
          className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-cyan-600 text-white text-[11px] font-medium disabled:opacity-60 inline-flex items-center gap-1"
          data-testid="pause-push-enable"
        >
          {busy && <Loader2 className="w-3 h-3 animate-spin" />}{t("tm.push.enable")}
        </button>
      )}
    </div>
  );
}
