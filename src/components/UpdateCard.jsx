import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Loader2, DownloadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import { APP_VERSION } from "@/lib/version";
import { checkForUpdate, refreshApp } from "@/lib/appUpdate";

// v7.029 - "Версия на приложението" in the settings page: the version this page runs, whether the server has a newer one, and a button
// that clears what the service worker kept and loads the app anew (the only way to refresh in the Android app, which has no Ctrl+F5).
export default function UpdateCard({ Card, Row }) {
  const { t } = useLanguage();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setState(null);
    setState(await checkForUpdate());
  }, []);
  useEffect(() => {
    check();
  }, [check]);

  const tone = state === "newer" ? "warn" : state === "same" ? "ok" : "info";
  const text = state === "newer" ? t("upd.latest.yes") : state === "same" ? t("upd.latest.no") : state === null ? t("upd.checking") : t("upd.latest.unknown");
  return (
    <Card icon={DownloadCloud} title={t("upd.title")}>
      <Row testId="upd-version" tone={tone} title={t("upd.current").replace("{v}", APP_VERSION)} text={text}>
        <Button
          size="sm"
          variant={state === "newer" ? "default" : "outline"}
          className="min-h-[44px]"
          disabled={busy}
          data-testid="upd-btn"
          onClick={() => {
            setBusy(true);
            refreshApp();
          }}
        >
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
          {t("upd.btn")}
        </Button>
        <Button size="sm" variant="outline" className="min-h-[44px]" onClick={check} disabled={state === null} data-testid="upd-check">
          {t("upd.check")}
        </Button>
      </Row>
      <p className="px-0.5 pt-1 text-xs text-slate-500 dark:text-muted-foreground">{t("upd.hint")}</p>
    </Card>
  );
}
