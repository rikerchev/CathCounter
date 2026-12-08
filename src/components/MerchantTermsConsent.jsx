import React from "react";
import { useLanguage } from "@/lib/i18n";

// v6.079 — shown where a merchant (water body owner, commercial venue, advertiser) sends a request: the registration
// of a water body / venue / advertiser (MerchantRequest.jsx) and the request for an ad (Advertise.jsx). A short notice of
// section 16 of the terms and conditions and a REQUIRED checkbox; the parent refuses to submit while it is not ticked.
export default function MerchantTermsConsent({ checked, onChange }) {
  const { t } = useLanguage();
  return (
    <div className="rounded-xl bg-sky-50 border border-sky-200 dark:bg-sky-900/20 dark:border-sky-800 p-3 space-y-2 text-xs text-sky-900 dark:text-sky-200" data-testid="merchant-terms-notice">
      <p>{t("merch.consentNotice")} <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline font-medium">{t("nav.terms")}</a></p>
      <label className="flex items-start gap-2 cursor-pointer select-none">
        <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-cyan-600 flex-shrink-0" data-testid="merchant-terms-check" />
        <span>{t("merch.consentCheck")}</span>
      </label>
    </div>
  );
}
