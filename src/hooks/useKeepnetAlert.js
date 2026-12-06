import { useEffect, useRef } from "react";
import * as sessionStore from "@/lib/sessionStore";
import { keepnetDue } from "@/lib/keepnet";
import { useLanguage } from "@/lib/i18n";
import { useToast } from "@/components/ui/use-toast";
import { unlockAudioOnFirstTouch } from "@/lib/beep";
import { playKeepnetSignal, clearKeepnetSignal } from "@/lib/keepnetAlert";

// v6.037 - the signal of a full keepnet, mounted once in Layout (like useCompetitionAlerts), so that it sounds on
// whatever page the fish was landed from - not only while the "Активна сесия" page is open (v5.008 had it in the
// reminder row). Once for a keepnet: the flag "alerted" is saved, so a reload or another device does not repeat it.
// The audio of the phone is unlocked at the first touch anywhere in the app (the old signal was started from an effect
// with no touch and could stay silent).
export function useKeepnetAlert() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const tRef = useRef(t);
  tRef.current = t;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const shownRef = useRef(false);

  useEffect(() => {
    unlockAudioOnFirstTouch();
    const check = () => {
      const k = sessionStore.getKeepnet();
      if (!keepnetDue(k)) {
        if (shownRef.current) {
          shownRef.current = false;
          clearKeepnetSignal();
        }
        return;
      }
      if (k.alerted) return;
      sessionStore.markKeepnetAlerted();
      shownRef.current = true;
      const title = tRef.current("keepnet.toastDue").replace("{kg}", String(Math.round(k.net * 10) / 10));
      toastRef.current({ title });
      playKeepnetSignal({ title, body: tRef.current("keepnet.due") });
    };
    check();
    return sessionStore.subscribe(check);
  }, []);
}
