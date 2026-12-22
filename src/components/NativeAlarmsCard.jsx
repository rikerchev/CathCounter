import React, { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { diagnose, testAlarm, askNotificationPermission, openExactAlarmSettings } from "@/lib/nativeAlarms";

// v7.026 - "Диагностика на сигналите": shown only in the Android app. It asks the phone itself what the signals depend on (the
// permission for notifications, the exact alarms, the channel with the sound, what is waiting for its moment) and has a test that
// rings by the SYSTEM clock without the page - lock the screen with the power button and wait.
const time = (ms) => new Date(ms).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function NativeAlarmsCard({ Card, Row }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      setInfo(await diagnose());
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const test = async () => {
    const ok = await testAlarm(15);
    setNote(ok ? "Тестът е насрочен след 15 секунди. Заключете екрана с бутона на телефона и изчакайте." : "Тестът не можа да се насрочи (вижте журнала по-долу).");
    refresh();
  };

  if (!info) {
    return (
      <Card icon={BellRing} title="Диагностика на сигналите">
        <p className="text-xs text-slate-500 flex items-center gap-2" data-testid="na-loading">
          <Loader2 className="w-4 h-4 animate-spin" /> Проверява се...
        </p>
      </Card>
    );
  }

  const notif = info.permissions && info.permissions.display;
  const exact = info.exact && info.exact.exact_alarm;
  const channel = (info.channels || []).find((c) => c.id === "cc-alarm") || (info.channels || []).find((c) => c.id === "cc-signal");
  const pending = info.pending || [];

  return (
    <Card icon={BellRing} title="Диагностика на сигналите">
      <Row testId="na-notif" tone={notif === "granted" ? "ok" : "bad"} title="Известия" text={notif === "granted" ? "Разрешени" : `Не са разрешени (${notif || "неизвестно"}). Без тях няма сигнали.`}>
        {notif !== "granted" && (
          <Button size="sm" variant="outline" className="min-h-[40px]" onClick={async () => { await askNotificationPermission(); refresh(); }}>
            Разреши известията
          </Button>
        )}
      </Row>
      <Row testId="na-exact" tone={exact === "granted" ? "ok" : "warn"} title="Точни аларми" text={exact === "granted" ? "Разрешени" : "Не са разрешени: сигналите могат да закъсняват с минути. Включете ги в настройките."}>
        {exact !== "granted" && (
          <Button size="sm" variant="outline" className="min-h-[40px]" onClick={async () => { await openExactAlarmSettings(); refresh(); }}>
            Отвори настройката
          </Button>
        )}
      </Row>
      <Row
        testId="na-channel"
        tone={channel && channel.importance >= 4 ? "ok" : channel ? "warn" : "bad"}
        title="Канал на сигнала"
        text={
          channel
            ? `Важност ${channel.importance} (трябва 5), звук: ${channel.sound ? "да" : "НЕ"}, вибрация: ${channel.vibration ? "да" : "НЕ"}. Ако сте го променяли в настройките на телефона, там е решението.`
            : "Каналът не е създаден."
        }
      />
      <Row
        testId="na-pending"
        tone="info"
        title="Чакащи сигнали"
        text={pending.length ? `${pending.length}: ${pending.slice(0, 4).map((n) => (n.schedule && n.schedule.at ? time(new Date(n.schedule.at).getTime()) : "?")).join(", ")}${pending.length > 4 ? "..." : ""}` : "Няма"}
      />
      <div className="flex flex-wrap gap-2 pt-2">
        <Button size="sm" onClick={test} className="min-h-[44px]" data-testid="na-test">
          <BellRing className="w-4 h-4 mr-1" /> Тест: звънни след 15 секунди
        </Button>
        <Button size="sm" variant="outline" onClick={refresh} disabled={busy} className="min-h-[44px]">
          {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1" />} Опресни
        </Button>
      </div>
      {note && <p className="text-xs text-cyan-700 dark:text-cyan-400 pt-1" data-testid="na-note">{note}</p>}
      {info.errors && info.errors.length > 0 && <p className="text-xs text-red-500 break-words">{info.errors.join("; ")}</p>}
      <div className="pt-2">
        <p className="text-xs font-semibold text-slate-500 pb-1">Журнал</p>
        <ul className="text-[11px] leading-snug text-slate-500 dark:text-muted-foreground space-y-0.5" data-testid="na-log">
          {info.log.slice(-12).reverse().map((l, i) => (
            <li key={i} className="break-words">
              {time(l.t)} {l.text}
            </li>
          ))}
          {info.log.length === 0 && <li>Празен</li>}
        </ul>
      </div>
    </Card>
  );
}
