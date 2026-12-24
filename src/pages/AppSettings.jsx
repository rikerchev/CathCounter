import React, { useCallback, useEffect, useState } from "react";
import { Bell, BellRing, Volume2, Zap, Trophy, Wifi, WifiOff, Smartphone, Lock, BatteryCharging, ImageUp, CheckCircle2, AlertTriangle, XCircle, Loader2, RefreshCw, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { useAppLockPrompt } from "@/hooks/useAppLockPrompt";
import AppLockPrompt from "@/components/AppLockPrompt";
import NativeAlarmsCard from "@/components/NativeAlarmsCard";
import UpdateCard from "@/components/UpdateCard";
import TimerPushCard from "@/components/TimerPushCard";
import PasswordCard from "@/components/PasswordCard";
import { isNativeApp } from "@/lib/nativeAlarms";
import { useBatteryPrompt } from "@/hooks/useBatteryPrompt";
import BatteryOptimizationPrompt from "@/components/BatteryOptimizationPrompt";
import { useKeepScreenAwakePref } from "@/hooks/useKeepScreenAwakePref";
import { useSingleBeepAlertPref } from "@/hooks/useSingleBeepAlertPref";
import { getAllPendingPhotos } from "@/lib/localDb";
import { syncAll, onSyncChange, getOnlineStatus } from "@/lib/syncEngine";
import { pushStatus, enablePush, disablePush, pushSupported } from "@/lib/pushClient";
import { fireAlert } from "@/lib/compAlert";
import { scheduleBeeps, unlockAudioOnFirstTouch } from "@/lib/beep";
import * as sessionStore from "@/lib/sessionStore";
import { hasPending, flushOutbox, captureOutbox, refreshLinkOnce, resetStandingClock } from "@/lib/competitionLiveSync";
import { liveSyncDeps } from "@/hooks/useCompetitionLiveSync";
import { PAUSE_BEEPS, PAUSE_BEEP_SEC, PAUSE_VIBRATE } from "@/lib/competitionLink";

// v6.013 — "Настройки и известия": EVERYTHING that decides whether the phone warns the angler (notifications, the
// push messages of the organizer with a locked screen, sound and vibration, keeping the screen awake, the lock of the
// app, the battery optimization, the connection and what is still waiting to be sent) in ONE place, each with its
// state and a test. Nothing here has to be done for the competition to work - Competition mode turns the alerts on by
// itself (lib/compPush.js); this page is for checking when something does not work.

const TONES = {
  ok: { Icon: CheckCircle2, cls: "text-emerald-600" },
  warn: { Icon: AlertTriangle, cls: "text-amber-500" },
  bad: { Icon: XCircle, cls: "text-red-500" },
  info: { Icon: AlertCircle, cls: "text-slate-400" },
};

function Row({ tone, title, text, children, testId }) {
  const { Icon, cls } = TONES[tone] || TONES.info;
  return (
    <div className="flex items-start gap-2.5 py-2 border-t border-slate-100 dark:border-border first:border-t-0" data-testid={testId} data-tone={tone}>
      <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${cls}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-800 dark:text-foreground">{title}</p>
        <p className="text-xs text-slate-500 dark:text-muted-foreground break-words">{text}</p>
        {children && <div className="mt-1.5 flex flex-wrap gap-2">{children}</div>}
      </div>
    </div>
  );
}

function Card({ icon: Icon, title, children }) {
  return (
    <div className="rounded-2xl bg-white dark:bg-card border border-slate-100 dark:border-border p-4 shadow-sm space-y-1">
      <div className="flex items-center gap-2 pb-1">
        <Icon className="w-4 h-4 text-cyan-600" />
        <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">{title}</h2>
      </div>
      {children}
    </div>
  );
}

const isStandalone = () => {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  } catch {
    return false;
  }
};

export default function AppSettings() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const appLock = useAppLockPrompt();
  const batteryPrompt = useBatteryPrompt();
  const [keepScreenAwake, setKeepScreenAwake] = useKeepScreenAwakePref();
  const [singleBeepAlert, setSingleBeepAlert] = useSingleBeepAlertPref();
  const [online, setOnline] = useState(getOnlineStatus());
  const [syncing, setSyncing] = useState(false);
  const [pendingPhotos, setPendingPhotos] = useState(null);
  const [push, setPush] = useState("loading");
  const [busy, setBusy] = useState("");
  const [, force] = useState(0);

  useEffect(() => sessionStore.subscribe(() => force((n) => n + 1)), []);

  const refreshPhotos = useCallback(async () => {
    try {
      setPendingPhotos((await getAllPendingPhotos()).length);
    } catch {
      setPendingPhotos(null);
    }
  }, []);
  useEffect(() => {
    refreshPhotos();
    return onSyncChange(({ isOnline, syncing: s }) => {
      setOnline(isOnline);
      setSyncing(s);
      if (!s) refreshPhotos();
    });
  }, [refreshPhotos]);
  useEffect(() => {
    let off = false;
    pushStatus().then((s) => { if (!off) setPush(s); });
    return () => { off = true; };
  }, []);

  const permission = typeof Notification === "undefined" ? "unsupported" : Notification.permission; // granted | denied | default
  const comp = sessionStore.getCompetition();
  const link = comp && comp.enabled ? comp.link : null;
  const waiting = comp && comp.enabled && link ? hasPending(liveSyncDeps) : false;

  const turnOn = async () => {
    setBusy("on");
    try {
      setPush(await enablePush({ ask: true }));
    } catch {
      toast({ title: t("as.push.error"), variant: "destructive" });
    } finally {
      setBusy("");
    }
  };
  const turnOff = async () => {
    setBusy("off");
    try {
      setPush(await disablePush());
    } finally {
      setBusy("");
    }
  };
  const testSignal = () => {
    unlockAudioOnFirstTouch();
    try {
      scheduleBeeps(Date.now(), PAUSE_BEEPS, PAUSE_BEEP_SEC);
    } catch {
      // no audio here
    }
    fireAlert({ title: t("as.test.title"), body: t("as.test.body"), tag: "catchcount-test", vibrate: PAUSE_VIBRATE });
  };
  const sendNow = async () => {
    setBusy("send");
    try {
      captureOutbox(liveSyncDeps);
      const r = await flushOutbox(liveSyncDeps);
      resetStandingClock();
      await refreshLinkOnce(liveSyncDeps);
      toast({ title: r === "offline" ? t("as.comp.offline") : r === "error" || r === "invalid" ? t("as.comp.sendError") : t("as.comp.sentOk"), variant: r === "ok" || r === "none" ? "default" : "destructive" });
    } finally {
      setBusy("");
      force((n) => n + 1);
    }
  };

  // ---- the one-look verdict
  const pushOk = push === "on";
  const problems = [
    !online,
    permission !== "granted",
    comp.enabled && !pushOk,
    comp.enabled && waiting,
    pendingPhotos > 0,
  ].filter(Boolean).length;

  return (
    <div className="p-4 max-w-2xl mx-auto space-y-4 pb-24" data-testid="app-settings">
      <div>
        <h1 className="text-xl font-bold text-slate-800 dark:text-foreground">{t("as.title")}</h1>
        <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("as.subtitle")}</p>
      </div>

      <div className={`rounded-2xl p-3 flex items-center gap-2.5 border ${problems === 0 ? "bg-emerald-50 border-emerald-200 dark:bg-emerald-900/10 dark:border-emerald-900/40" : "bg-amber-50 border-amber-200 dark:bg-amber-900/10 dark:border-amber-900/40"}`} data-testid="as-verdict" data-problems={problems}>
        {problems === 0 ? <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0" />}
        <p className="text-sm font-semibold text-slate-800 dark:text-foreground">{problems === 0 ? t("as.allGood") : `${t("as.toCheck")}: ${problems}`}</p>
      </div>

      <Card icon={Bell} title={t("as.notifTitle")}>
        <Row
          testId="as-permission"
          tone={permission === "granted" ? "ok" : permission === "denied" ? "bad" : "warn"}
          title={t("as.perm.title")}
          text={permission === "granted" ? t("as.perm.granted") : permission === "denied" ? t("as.perm.denied") : permission === "unsupported" ? t("as.perm.unsupported") : t("as.perm.default")}
        />
        <Row
          testId="as-push"
          tone={push === "on" ? "ok" : push === "loading" ? "info" : push === "off" ? "warn" : "bad"}
          title={t("as.push.title")}
          text={push === "on" ? t("as.push.on") : push === "off" ? t("as.push.off") : push === "denied" ? t("as.push.denied") : push === "unsupported" ? t("as.push.unsupported") : "…"}
        >
          {push === "off" && pushSupported() && (
            <Button size="sm" onClick={turnOn} disabled={!!busy} className="min-h-[40px] bg-cyan-600 hover:bg-cyan-700" data-testid="as-push-on">
              {busy === "on" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <BellRing className="w-4 h-4 mr-1" />}{t("as.push.enable")}
            </Button>
          )}
          {push === "on" && (
            <Button size="sm" variant="outline" onClick={turnOff} disabled={!!busy} className="min-h-[40px]" data-testid="as-push-off">{t("as.push.disable")}</Button>
          )}
        </Row>
        <Row testId="as-signal" tone="info" title={t("as.signal.title")} text={t("as.signal.text")}>
          <Button size="sm" variant="outline" onClick={testSignal} className="min-h-[40px]" data-testid="as-test">
            <Volume2 className="w-4 h-4 mr-1" />{t("as.signal.test")}
          </Button>
        </Row>
        <Row testId="as-installed" tone={isStandalone() ? "ok" : "warn"} title={t("as.installed.title")} text={isStandalone() ? t("as.installed.yes") : t("as.installed.no")} />
      </Card>

      <Card icon={Zap} title={t("as.useTitle")}>
        <div className="flex items-center justify-between py-1.5">
          <div className="pr-3">
            <p className="text-sm font-medium text-slate-800 dark:text-foreground">{t("profile.keepScreenAwake")}</p>
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("profile.keepScreenAwakeDesc")}</p>
          </div>
          <Switch checked={keepScreenAwake} onCheckedChange={setKeepScreenAwake} data-testid="as-keep-awake" />
        </div>
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-100 dark:bg-amber-900/10 dark:border-amber-900/40 p-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-700 dark:text-amber-400">{t("profile.manualLockWarning")}</p>
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-border">
          <div className="pr-3">
            <p className="text-sm font-medium text-slate-800 dark:text-foreground">{t("profile.singleBeepAlert")}</p>
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("profile.singleBeepAlertDesc")}</p>
          </div>
          <Switch checked={singleBeepAlert} onCheckedChange={setSingleBeepAlert} data-testid="as-single-beep" />
        </div>
        {appLock.eligible && (
          <div className="pt-2 border-t border-slate-100 dark:border-border space-y-1.5">
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("applock.profileDesc")}</p>
            <Button variant="outline" onClick={appLock.showAgain} className="w-full min-h-[44px]">
              <Lock className="w-4 h-4 mr-2" /> {t("applock.profileButton")}
            </Button>
          </div>
        )}
        {batteryPrompt.eligible && (
          <div className="pt-2 border-t border-slate-100 dark:border-border space-y-1.5">
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("battery.profileDesc")}</p>
            <Button variant="outline" onClick={batteryPrompt.showAgain} className="w-full min-h-[44px]">
              <BatteryCharging className="w-4 h-4 mr-2" /> {t("battery.profileButton")}
            </Button>
          </div>
        )}
      </Card>

      <Card icon={Trophy} title={t("as.compTitle")}>
        <Row testId="as-comp-mode" tone={comp.enabled ? "ok" : "info"} title={t("as.comp.mode")} text={comp.enabled ? t("as.comp.on") : t("as.comp.off")} />
        {comp.enabled && (
          <>
            <Row
              testId="as-comp-link"
              tone={!link ? "warn" : link.invalid ? "bad" : "ok"}
              title={t("as.comp.link")}
              text={!link ? t("as.comp.noLink") : link.invalid ? t("cmpl.invalid") : `${link.title} · ${link.name}`}
            />
            {link && !link.invalid && (
              <Row
                testId="as-comp-sync"
                tone={waiting ? "warn" : "ok"}
                title={t("as.comp.sync")}
                text={waiting ? t("as.comp.waiting") : link.syncedAt ? `${t("as.comp.synced")} ${new Date(link.syncedAt).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : t("as.comp.synced")}
              >
                <Button size="sm" variant="outline" onClick={sendNow} disabled={!!busy} className="min-h-[40px]" data-testid="as-send-now">
                  {busy === "send" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1" />}{t("as.comp.sendNow")}
                </Button>
              </Row>
            )}
          </>
        )}
      </Card>

      <Card icon={Smartphone} title={t("as.connTitle")}>
        <Row testId="as-online" tone={online ? "ok" : "bad"} title={t("as.online.title")} text={online ? t("as.online.yes") : t("as.online.no")} />
        <Row
          testId="as-photos"
          tone={pendingPhotos === 0 ? "ok" : pendingPhotos === null ? "info" : "warn"}
          title={t("profile.pendingPhotosTitle")}
          text={pendingPhotos === null ? t("profile.pendingPhotosUnknown") : pendingPhotos === 0 ? t("profile.pendingPhotosNone") : t("profile.pendingPhotosCount").replace("{count}", pendingPhotos)}
        >
          {pendingPhotos > 0 && (
            <Button size="sm" variant="outline" onClick={() => syncAll()} disabled={syncing || !online} className="min-h-[40px]">
              {syncing ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <ImageUp className="w-4 h-4 mr-1" />}{t("profile.syncNow")}
            </Button>
          )}
        </Row>
      </Card>

      <UpdateCard Card={Card} Row={Row} />

      {isNativeApp() ? <NativeAlarmsCard Card={Card} Row={Row} /> : <TimerPushCard Card={Card} Row={Row} />}

      <PasswordCard Card={Card} Row={Row} />

      <AppLockPrompt open={appLock.open} onOpenChange={(v) => (v ? appLock.setOpen(true) : appLock.dismiss())} platform={appLock.platform} />
      <BatteryOptimizationPrompt open={batteryPrompt.open} onOpenChange={(v) => (v ? batteryPrompt.setOpen(true) : batteryPrompt.dismiss())} />
    </div>
  );
}
