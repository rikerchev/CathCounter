import React from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, ArrowLeft } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { termsEffectiveDateLabel } from "@/lib/termsVersion";

// v7.018 — "Политика за поверителност" (Privacy Policy). A standalone PUBLIC route like /terms (outside the authenticated <Layout>, see App.jsx), so a
// visitor can read who the controller of the personal data is, what is processed, why, for how long and how it is protected before registering.
// It does not repeat the legal text twice: the sections about the data, the providers, local storage, the recorded pages, the competitions and the
// rights are the SAME dictionary entries as in the Terms (terms.s3 / s4 / s5 / s20 / s14 / s6, shown through TermsContent's keys), so the two can never
// drift apart; the controller (terms.s21), the purposes, the retention and the security measures are new (privacy7018.js).
// The number in front of a reused title is dropped and the sections are numbered here; "section N" inside the texts always means the Terms.
const stripNo = (s) => String(s || "").replace(/^\s*\d+\.\s*/, "");

export default function Privacy() {
  const { isAuthenticated } = useAuth();
  const { t, lang } = useLanguage();

  const paras = (prefix, count) => Array.from({ length: count }, (_, i) => <p key={i}>{t(`${prefix}.p${i + 1}`)}</p>);
  const blocks = [
    { id: "controller", title: t("terms.s21.title"), body: paras("terms.s21", 2) },
    { id: "data", title: t("terms.s3.title"), body: paras("terms.s3", 1) },
    { id: "purposes", title: t("priv.purp.title"), body: paras("priv.purp", 1) },
    { id: "recipients", title: t("terms.s4.title"), body: paras("terms.s4", 1) },
    { id: "local", title: t("terms.s5.title"), body: paras("terms.s5", 1) },
    { id: "pages", title: t("terms.s20.title"), body: paras("terms.s20", 4) },
    { id: "competitions", title: t("terms.s14.title"), body: paras("terms.s14", 4) },
    { id: "retention", title: t("priv.ret.title"), body: paras("priv.ret", 1) },
    { id: "security", title: t("priv.sec.title"), body: paras("priv.sec", 4) },
    { id: "rights", title: t("terms.s6.title"), body: paras("terms.s6", 1) },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-sky-50 via-white to-cyan-50 dark:from-background dark:via-background dark:to-background">
      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-cyan-600" />
            <h1 className="text-xl font-bold text-slate-800 dark:text-foreground" data-testid="privacy-title">{t("priv.pageTitle")}</h1>
          </div>
          <Link
            to={isAuthenticated ? "/" : "/login"}
            className="flex items-center gap-1 text-sm text-cyan-700 dark:text-cyan-400 hover:underline min-h-[44px] px-2"
          >
            <ArrowLeft className="w-4 h-4" /> {t("common.back")}
          </Link>
        </div>

        <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-5 shadow-sm space-y-5 text-sm leading-relaxed text-slate-700 dark:text-muted-foreground" data-testid="privacy-body">
          <p className="text-xs text-slate-400 dark:text-muted-foreground">
            {t("priv.updated").replace("{date}", termsEffectiveDateLabel(lang)).replace(/\.\.$/, ".")}
          </p>
          <p>{t("priv.intro")}</p>
          {blocks.map((b, i) => (
            <section key={b.id} className="space-y-1.5" data-testid={`privacy-${b.id}`}>
              <h2 className="font-semibold text-slate-800 dark:text-foreground">{i + 1}. {stripNo(b.title)}</h2>
              {b.body}
            </section>
          ))}
          <p>
            <Link to="/terms" className="text-cyan-700 dark:text-cyan-400 hover:underline">{t("nav.terms")}</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
