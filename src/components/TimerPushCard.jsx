import { useCallback, useEffect, useState } from "react";
import { BellRing, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import { pushStatus, pushSupported } from "@/lib/pushClient";
import { diagnoseTimerPush, onTimerPushChange, scheduleTestPush, setTimerPush, timerPushEnabled } from "@/lib/pushSchedule";

// v7.031 - "Сигнали при заключен екран" in the settings page (PWA / browser only): the server sends the signals of the counters,
// the stages and the rod reminders as a push at their exact moment. Off by default; a test signal in 20 seconds.
export default function TimerPushCard({ Card, Row }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState("off");
  const [on, setOn] = useState(timerPushEnabled());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [diag, setDiag] = useState(null);

  const refresh = useCallback(async () => {
    setOn(timerPushEnabled());
    setStatus(await pushStatus().catch(() => "off"));
  }, []);
  useEffect(() => {
    refresh();
    return onTimerPushChange(refresh);
  }, [refresh]);

  if (!pushSupported()) return null;
  const active = on && status === "on";
  const tone = status === "denied" ? "bad" : active ? "ok" : "info";
  const text = status === "denied" ? t("tp.denied") : active ? t("tp.on") : t("tp.off");

  async function toggle() {
    setBusy(true);
    setMsg("");
    try {
      await setTimerPush(!active);
    } catch (e) {
      setMsg(t("tp.fail").replace("{e}", (e && e.message) || ""));
    }
    await refresh();
    setBusy(false);
  }
  async function test() {
    setBusy(true);
    setMsg("");
    try {
      const at = await scheduleTestPush(20);
      setMsg(t("tp.test.sent").replace("{time}", new Date(at).toLocaleTimeString()));
    } catch (e) {
      setMsg(t("tp.fail").replace("{e}", (e && e.message) || ""));
    }
    await refresh();
    setBusy(false);
  }

  async function check() {
    setBusy(true);
    setDiag(["Проверява се..."]);
    try {
      setDiag(await diagnoseTimerPush());
    } catch (e) {
      setDiag([`Проверката не успя: ${(e && e.message) || "грешка"}`]);
    }
    setBusy(false);
  }

  return (
    <Card icon={BellRing} title={t("tp.title")}>
      <Row testId="tp-row" tone={tone} title={t("tp.row")} text={text}>
        <Button size="sm" variant={active ? "outline" : "default"} className="min-h-[44px]" disabled={busy || status === "denied"} data-testid="tp-toggle" onClick={toggle}>
          {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
          {active ? t("tp.btn.off") : t("tp.btn.on")}
        </Button>
        {active && (
          <Button size="sm" variant="outline" className="min-h-[44px]" disabled={busy} data-testid="tp-test" onClick={test}>
            {t("tp.btn.test")}
          </Button>
        )}
        <Button size="sm" variant="outline" className="min-h-[44px]" disabled={busy} data-testid="tp-check" onClick={check}>
          Проверка
        </Button>
      </Row>
      {diag && (
        <div className="rounded-lg bg-slate-50 dark:bg-muted p-2 text-xs text-slate-700 dark:text-foreground space-y-0.5" data-testid="tp-diag">
          {diag.map((l, i) => (
            <p key={i} className="break-words">{l}</p>
          ))}
        </div>
      )}
      {msg && (
        <p className="px-0.5 text-xs text-slate-700 dark:text-foreground" data-testid="tp-msg">
          {msg}
        </p>
      )}
      <p className="px-0.5 pt-1 text-xs text-slate-500 dark:text-muted-foreground">{t("tp.hint")}</p>
    </Card>
  );
}
