import React, { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";

// v7.039 - the form that sets a password for an account that has none (made with Google). Used by SetPasswordGate.jsx (the one-time,
// not-to-be-skipped window) and by the card "Парола за вход с имейл" in Настройки и известия (PasswordCard.jsx).
// Same rule as the server (lib/passwordPolicy.ts): at least 8 characters and a digit.
export const passwordOk = (p) => typeof p === "string" && p.length >= 8 && /[0-9]/.test(p);

export default function SetPasswordForm({ onDone }) {
  const { t } = useLanguage();
  const { checkUserAuth } = useAuth();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (!passwordOk(pw)) return setError(t("pw.rules"));
    if (pw !== pw2) return setError(t("pw.mismatch"));
    setBusy(true);
    try {
      await base44.auth.setPassword(pw);
      setPw("");
      setPw2("");
      await checkUserAuth();
      if (onDone) onDone();
    } catch (err) {
      setError(err?.isNetworkError ? t("pw.network") : (err?.message || t("pw.failed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="set-password-form">
      <div className="relative">
        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
        <Input type="password" autoComplete="new-password" placeholder={t("pw.label")} aria-label={t("pw.label")} value={pw} onChange={(e) => setPw(e.target.value)} className="pl-10 h-12" data-testid="pw-input" />
      </div>
      <div className="relative">
        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
        <Input type="password" autoComplete="new-password" placeholder={t("pw.confirm")} aria-label={t("pw.confirm")} value={pw2} onChange={(e) => setPw2(e.target.value)} className="pl-10 h-12" data-testid="pw-input2" />
      </div>
      <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("pw.hint")}</p>
      {error && <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm" role="alert" data-testid="pw-error">{error}</div>}
      <button
        type="submit"
        disabled={busy || !pw || !pw2}
        className="w-full min-h-[48px] rounded-xl bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium flex items-center justify-center gap-2"
        data-testid="pw-save"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
        {busy ? t("pw.saving") : t("pw.save")}
      </button>
    </form>
  );
}
