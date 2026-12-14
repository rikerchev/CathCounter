import React, { useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Fish, Mail, Lock, Loader2 } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import GoogleIcon from "@/components/GoogleIcon";
import { safeReturnTo } from "@/lib/authReturnTo";
import { useLanguage } from "@/lib/i18n";
import { translateAuthError } from "@/lib/authErrors";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { WifiOff, FlaskConical } from "lucide-react";
import { isDemoLogin, startDemoMode } from "@/lib/demo/demoMode";
import { takeLogoutReason } from "@/lib/authSession";

const PUBLIC_LANGS = ["bg", "cs", "de", "en", "es", "fr", "hu", "it", "mk", "nl", "pl", "ro", "ru", "sk", "sr", "tr", "uk"];

// v3.34 — this used to hardcode every string in Bulgarian directly, instead
// of going through the translation system (`t()`) like the rest of the app.
// That's why the login screen never changed language even for a visitor
// whose browser or (as of v3.34) detected country pointed elsewhere — see
// src/lib/i18n.jsx's LanguageProvider for the country-based default this
// page now actually honors, and src/lib/translations/bg.js's "login.*"
// keys added alongside this change.
export default function Login() {
  const { t, lang } = useLanguage();
  // v3.129 — public pages exist in 17 languages (bg at the root, others under /<lang>/)
  const publicLang = PUBLIC_LANGS.includes(lang) ? lang : "en";
  const aboutHref = publicLang === "bg" ? "/ribolovno-prilozhenie" : `/${publicLang}/fishing-app`;
  const installHref = publicLang === "bg" ? "/kak-da-instalirate" : `/${publicLang}/install`;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // v6.130 - "Stay signed in" (on by default) and why the app signed the person out by itself (idle / replaced / expired), shown once
  const [remember, setRemember] = useState(true);
  const [endedReason] = useState(() => takeLogoutReason());
  // v3.60 — reused from AdBannerItem.jsx's same hook (syncEngine.js's
  // connectivity tracking is app-wide and initializes as soon as its
  // module loads, regardless of auth state, so this works fine on a
  // pre-login screen). Shown as a standing notice below whenever the
  // browser already knows it's offline — catches the problem before the
  // person even taps "Вход", rather than only after a failed attempt.
  const isOnline = useOnlineStatus();
  // Post-login destination (e.g. the MCP OAuth consent page sends users here
  // with returnTo so the grant flow can resume). Same-origin paths only.
  const returnTo = safeReturnTo();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    // v4.035 — demo / demo opens the demo mode (no account, nothing saved).
    if (isDemoLogin(email, password)) {
      startDemoMode(returnTo);
      return;
    }
    setLoading(true);
    try {
      await base44.auth.loginViaEmailPassword(email, password, remember);
      window.location.href = returnTo;
    } catch (err) {
      // v3.60 — a request that never reached the network at all (no
      // connectivity, timeout) is marked isNetworkError by apiFetch
      // (base44Client.js) specifically so this can show one clear,
      // translated "check your connection" message instead of the raw,
      // untranslated browser error (e.g. "Failed to fetch") that used to
      // land here as err.message.
      setError(err.isNetworkError ? t("common.networkError") : (translateAuthError(err.message, t) || t("login.invalidCredentials")));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = () => {
    base44.auth.loginWithProvider("google", returnTo);
  };

  return (
    <AuthLayout
      icon={Fish}
      useLogo
      appName="CatchCount"
      title={t("login.welcomeBack")}
      subtitle={t("login.subtitle")}
      footer={
        <>
          {t("login.noAccount")}{" "}
          <Link
            to={"/register" + (returnTo !== "/" ? "?returnTo=" + encodeURIComponent(returnTo) : "")}
            className="text-primary font-medium hover:underline"
          >
            {t("login.createAccount")}
          </Link>
          {/* v3.128 — plain <a> (full page load) to the public, crawlable
              pages; they are static HTML outside the React app. */}
          <span className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
            <a href={aboutHref} className="text-muted-foreground hover:underline">{t("login.aboutApp")}</a>
            <a href={installHref} className="text-muted-foreground hover:underline">{t("login.howToInstall")}</a>
          </span>
        </>
      }
    >
      <Button
        variant="outline"
        className="w-full h-12 text-sm font-medium mb-6"
        onClick={handleGoogle}
      >
        <GoogleIcon className="w-5 h-5 mr-2" />
        {t("login.continueWithGoogle")}
      </Button>

      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-card px-3 text-muted-foreground">{t("login.or")}</span>
        </div>
      </div>

      {!isOnline && (
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          {t("common.networkError")}
        </div>
      )}

      {endedReason && !error && (
        <div className="mb-4 p-3 rounded-lg bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 text-sm" data-testid="login-ended">
          {t(endedReason === "idle" ? "ss.endedIdle" : endedReason === "expired" ? "ss.endedExpired" : "ss.endedReplaced")}
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">{t("login.email")}</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("login.password")}</Label>
            <Link to="/forgot-password" className="text-xs text-primary hover:underline">
              {t("login.forgotPassword")}
            </Link>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="remember" className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <input
              id="remember"
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
              data-testid="login-remember"
            />
            {t("ss.remember")}
          </label>
          <p className="text-xs text-muted-foreground pl-6">{t("ss.rememberHint")}</p>
        </div>
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {t("login.submitting")}
            </>
          ) : (
            t("login.submit")
          )}
        </Button>
      </form>

      <Button
        type="button"
        variant="ghost"
        className="w-full h-10 mt-3 text-sm text-muted-foreground"
        onClick={() => startDemoMode(returnTo)}
      >
        <FlaskConical className="w-4 h-4 mr-2" />
        {t("auth.demoBtn")}
      </Button>
    </AuthLayout>
  );
}