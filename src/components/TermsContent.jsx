import React from "react";
import { useLanguage } from "@/lib/i18n";
import { termsEffectiveDateLabel } from "@/lib/termsVersion";

// v2.97/2.98 — the actual legal text, factored out of src/pages/Terms.jsx so
// it can be reused verbatim inside the mandatory acceptance gate
// (TermsGate.jsx) without duplicating/drifting the two copies apart.
// v2.99 — now driven by the i18n dictionary (terms.* keys) so it is
// translated into all 17 languages the app supports instead of being
// hardcoded Bulgarian text.
export default function TermsContent() {
  const { t, lang } = useLanguage();

  const sections = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  return (
    <>
      <p className="text-xs text-slate-400 dark:text-muted-foreground">
        {t("terms.validFrom").replace("{date}", termsEffectiveDateLabel(lang))}
      </p>

      {sections.map((n) => (
        <section key={n} className="space-y-1.5">
          <h2 className="font-semibold text-slate-800 dark:text-foreground">
            {t(`terms.s${n}.title`)}
          </h2>
          <p>{t(`terms.s${n}.p1`)}</p>
          {n === 2 && <p>{t("terms.s2.p2")}</p>}
        </section>
      ))}

      {/* v3.165 — consent to competition announcements + how to opt out. */}
      <section className="space-y-1.5">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s13.title")}
        </h2>
        <p>{t("terms.s13.p1")}</p>
      </section>

      {/* v6.077 — personal data of the participants of competitions and leagues; reservations, messages, notifications. */}
      <section className="space-y-1.5">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s14.title")}
        </h2>
        <p>{t("terms.s14.p1")}</p>
        <p>{t("terms.s14.p2")}</p>
        <p>{t("terms.s14.p3")}</p>
        <p>{t("terms.s14.p4")}</p>
      </section>

      <section className="space-y-1.5">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s15.title")}
        </h2>
        <p>{t("terms.s15.p1")}</p>
      </section>

      {/* v6.078 — merchants (water body owners, commercial venues, advertisers): indicative prices, no payments through the app, consent to logo / name / contacts. */}
      <section className="space-y-1.5">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s16.title")}
        </h2>
        {[1, 2, 3, 4, 5, 6].map((i) => (<p key={i}>{t(`terms.s16.p${i}`)}</p>))}
      </section>

      {/* v6.133 — reservations, subscription cards and payment: the rules of the parties and who is responsible for the amount paid. */}
      <section className="space-y-1.5" data-testid="terms-s17">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s17.title")}
        </h2>
        {[1, 2, 3, 4, 5, 6].map((i) => (<p key={i}>{t(`terms.s17.p${i}`)}</p>))}
      </section>

      {/* v7.004 — weather data and advice are informational, the user's own responsibility for safety and for the fishing rules, sources of the data. */}
      <section className="space-y-1.5" data-testid="terms-s18">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s18.title")}
        </h2>
        {[1, 2, 3, 4].map((i) => (<p key={i}>{t(`terms.s18.p${i}`)}</p>))}
      </section>

      {/* v7.016 — intellectual property: the Application is a copyrighted work, no copying / scraping / reverse engineering / AI training without the Owner's consent. */}
      <section className="space-y-1.5" data-testid="terms-s19">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s19.title")}
        </h2>
        {[1, 2, 3, 4, 5, 6].map((i) => (<p key={i}>{t(`terms.s19.p${i}`)}</p>))}
      </section>

      {/* v7.017 — the names of the opened pages are recorded for the administrator (security, errors, menu structure): what, why, who sees it, 90 days, rights. */}
      <section className="space-y-1.5" data-testid="terms-s20">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s20.title")}
        </h2>
        {[1, 2, 3, 4].map((i) => (<p key={i}>{t(`terms.s20.p${i}`)}</p>))}
      </section>

      {/* v7.018 — who the controller of the personal data is (name, correspondence address, contact); the same text is on the public page /privacy. */}
      <section className="space-y-1.5" data-testid="terms-s21">
        <h2 className="font-semibold text-slate-800 dark:text-foreground">
          {t("terms.s21.title")}
        </h2>
        {[1, 2].map((i) => (<p key={i}>{t(`terms.s21.p${i}`)}</p>))}
      </section>
    </>
  );
}
