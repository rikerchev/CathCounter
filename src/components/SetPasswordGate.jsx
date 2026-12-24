import React from "react";
import { KeyRound } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import SetPasswordForm from "@/components/SetPasswordForm";

// v7.039 - blocks the whole app (rendered by App.jsx in place of <Routes>, like TermsGate.jsx) for an account that has NO password
// (made with Google) until one is set. There is no "later": the person can only set the password or sign out. Reason: the Android
// app cannot use Google sign-in, so without a password such an account could not sign in there after a sign-out or a time-out.
export default function SetPasswordGate() {
  const { logout } = useAuth();
  const { t } = useLanguage();
  return (
    <div className="fixed inset-0 z-50 bg-gradient-to-b from-sky-50 via-white to-cyan-50 dark:from-background dark:via-background dark:to-background overflow-y-auto" data-testid="set-password-gate">
      <div className="max-w-md mx-auto px-4 py-10 space-y-5">
        <div className="flex items-center gap-2">
          <KeyRound className="w-6 h-6 text-cyan-600" />
          <h1 className="text-xl font-bold text-slate-800 dark:text-foreground">{t("pw.title")}</h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-muted-foreground">{t("pw.intro")}</p>
        <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-5 shadow-sm">
          <SetPasswordForm />
        </div>
        <button type="button" onClick={() => logout()} className="w-full text-xs text-slate-400 dark:text-muted-foreground hover:underline" data-testid="pw-logout">
          {t("pw.logout")}
        </button>
      </div>
    </div>
  );
}
