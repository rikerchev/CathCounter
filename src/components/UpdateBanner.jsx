import { useState } from "react";
import { RefreshCw, Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { useUpdateAvailable, refreshApp } from "@/lib/appUpdate";

// v7.029 - shown when the server has a newer build than the page that is open (see lib/appUpdate.js). It scrolls away with the
// page, like the install banner; the angler decides when to load the new version (a session in progress is kept on the phone).
export default function UpdateBanner() {
  const { t } = useLanguage();
  const newer = useUpdateAvailable();
  const [busy, setBusy] = useState(false);
  if (!newer) return null;
  return (
    <div
      className="relative z-30 mx-3 mt-2 mb-2 flex items-center justify-between gap-3 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2 dark:border-cyan-900 dark:bg-cyan-950/40"
      data-testid="update-banner"
      role="status"
    >
      <p className="text-sm text-cyan-900 dark:text-cyan-100">{t("upd.banner")}</p>
      <Button
        size="sm"
        className="min-h-[40px] shrink-0"
        disabled={busy}
        data-testid="update-banner-btn"
        onClick={() => {
          setBusy(true);
          refreshApp();
        }}
      >
        {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
        {t("upd.banner.btn")}
      </Button>
    </div>
  );
}
