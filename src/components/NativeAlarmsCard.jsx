import React, { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { diagnose, testAlarm, askNotificationPermission, openExactAlarmSettings, openSystemSettings } from "@/lib/nativeAlarms";

// v7.026 / v7.028 - "Диагностика на сигналите": shown only in the Android app. It asks the phone itself what the signals depend on (the
// permission for notifications, the exact alarms, the ringer mode, the alarm volume, do-not-disturb, the battery limits, what is
// waiting for its moment) and has a test that rings by the SYSTEM clock without the page - lock the screen and wait.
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

  const notif = info.notifications;
  const exact = info.exact;
  const channel = info.channel;
  const st = info.state;
  const pending = info.pending || [];
  const ringer = st ? ["Безшумен", "Вибрация", "Със звук"][st.ringerMode] || String(st.ringerMode) : "";
  const dnd = st ? { 1: "Изключен", 2: "Само приоритетни (алармите по подразбиране са разрешени)", 3: "Пълна тишина - блокира и алармите!", 4: "Само аларми" }[st.interruptionFilter] || "Неизвестен" : "";

  return (
    <Card icon={BellRing} title="Диагностика на сигналите">
      <Row testId="na-mode" tone={info.mode === "alarm" ? "ok" : "warn"} title="Вид на сигнала" text={info.mode === "alarm" ? "Аларма като на будилник (звук и вибрация от самото приложение)" : "Само известия на системата (стара версия на приложението - инсталирайте новата)"} />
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
      {st && (
        <>
          <Row testId="na-volume" tone={st.alarmVolume > 0 ? "ok" : "bad"} title="Сила на алармата" text={st.alarmVolume > 0 ? `${st.alarmVolume} от ${st.alarmVolumeMax} (настройва се от звука на телефона, на „Аларма“)` : "Нула - алармата няма да се чуе. Усилете „Аларма“ от звука на телефона."} />
          <Row testId="na-ringer" tone="info" title="Режим на звънеца" text={`${ringer}. Алармата звучи и при вибрация/безшумен (като будилника).`} />
          <Row testId="na-dnd" tone={st.interruptionFilter === 3 ? "bad" : "info"} title="Не безпокойте" text={dnd} />
          <Row
            testId="na-battery"
            tone={st.batteryUnrestricted && !st.powerSave ? "ok" : "warn"}
            title="Батерия"
            text={`${st.batteryUnrestricted ? "Приложението е без ограничения" : "Приложението е с оптимизация на батерията (при някои телефони това отлага сигнали)"}${st.powerSave ? ". Включен е режим „Икономия на батерията“." : "."}`}
          >
            {!st.batteryUnrestricted && (
              <Button size="sm" variant="outline" className="min-h-[40px]" onClick={async () => { await openSystemSettings("battery"); }}>
                Отвори настройката
              </Button>
            )}
          </Row>
          <Row
            testId="na-native"
            tone={st.nativeVersion >= 2 ? "ok" : "warn"}
            title="Родна част на приложението"
            text={st.nativeVersion >= 2 ? `Версия ${st.nativeVersion}. Известието вибрира за часовника: ${st.channelVibrates ? "да" : "НЕ"}.` : "Стара версия на APK (без вибрация на известието за часовника). Инсталирайте новия APK."}
          />
          <Row testId="na-device" tone="info" title="Телефон" text={`${st.manufacturer} ${st.model}, Android API ${st.sdk}`} />
        </>
      )}
      <Row
        testId="na-channel"
        tone={channel && channel.importance >= 4 ? "ok" : channel ? "warn" : "bad"}
        title="Канал на известието"
        text={
          channel
            ? channel.shade
              ? `Важност ${channel.importance} (трябва 4 или 5)${channel.vibrates === false ? ", вибрация: НЕ - часовникът няма да вибрира (проверете канала в настройките на телефона)" : ""}. Ако сте го променяли в настройките на телефона, там е решението.`
              : `Важност ${channel.importance} (трябва 5), звук: ${channel.sound ? "да" : "НЕ"}, вибрация: ${channel.vibration ? "да" : "НЕ"}. Ако сте го променяли в настройките на телефона, там е решението.`
            : "Каналът не е създаден."
        }
      />
      <Row
        testId="na-pending"
        tone="info"
        title="Чакащи сигнали"
        text={pending.length ? `${pending.length}: ${pending.slice(0, 4).map((n) => (n.at ? time(n.at) : "?")).join(", ")}${pending.length > 4 ? "..." : ""}` : "Няма"}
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
