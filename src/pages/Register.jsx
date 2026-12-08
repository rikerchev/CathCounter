import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useLanguage } from "@/lib/i18n";
import { translateAuthError } from "@/lib/authErrors";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Fish, Mail, Lock, Loader2, WifiOff } from "lucide-react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import AuthLayout from "@/components/AuthLayout";
import GoogleIcon from "@/components/GoogleIcon";
import { toast } from "@/components/ui/use-toast";
import { safeReturnTo } from "@/lib/authReturnTo";
import { passwordOk } from "@/lib/passwordRules";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
// v3.117 — any pending peer-invite (?ref=) or merchant-brochure (?merchant=)
// code sitting in sessionStorage (captured on first page load — see
// AuthContext.jsx's app-wide capture calls), sent along with registration
// purely so the admin's "new user" email can say who/what the account came
// in through. Actual redemption is unrelated and still happens after login.
import { getPendingReferralCode, getPendingMerchantCode } from "@/lib/referral";
import { checkPhoneText, serverPhoneText } from "@/lib/phoneText";

// v3.60 — this page (unlike Login.jsx) doesn't go through the translation
// system at all — every string here is already hardcoded Bulgarian — so
// the network-error message below matches that existing style rather than
// introducing a lone translated string. See base44Client.js's apiFetch()
// for where isNetworkError actually gets set.
// v4.039 — every string on this page now goes through t() ("auth.*" keys, all
// 17 languages — see translations/authTranslations.js).

export default function Register() {
  const { t } = useLanguage();
  const NETWORK_ERROR_MESSAGE = t("common.networkError");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  // v3.03 — collected right after the terms checkbox (see the conditional
  // block below): Name so the account isn't just an email address, Phone so
  // whoever later registers this account for a competition already gives
  // its organizer a direct-contact option (see Competitions.jsx's handleRegister).
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showOtp, setShowOtp] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  // v3.60 — see the matching comment/hook use in Login.jsx.
  const isOnline = useOnlineStatus();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError(t("auth.errMismatch"));
      return;
    }
    if (!passwordOk(password)) {
      setError(t("auth.passwordRules"));
      return;
    }
    if (!acceptedTerms) {
      setError(t("auth.errTerms"));
      return;
    }
    if (!fullName.trim() || !phone.trim()) {
      setError(t("auth.errFields"));
      return;
    }
    // v6.083 — the phone must look like a real one (with the country code); the same check is done again by the server
    const phoneCheck = checkPhoneText(phone, t);
    if (!phoneCheck.ok) {
      setError(phoneCheck.message);
      return;
    }
    setLoading(true);
    try {
      const result = await base44.auth.register({
        email, password, acceptedTerms,
        full_name: fullName.trim(),
        phone: phoneCheck.e164,
        ref: getPendingReferralCode(),
        merchant: getPendingMerchantCode(),
      });
      if (result?.access_token) {
        // First account on a freshly set up database — created as admin
        // and already verified, so log straight in instead of asking for
        // an email confirmation code.
        base44.auth.setToken(result.access_token);
        window.location.href = safeReturnTo();
        return;
      }
      setShowOtp(true);
    } catch (err) {
      setError(err.isNetworkError ? NETWORK_ERROR_MESSAGE : (serverPhoneText(err, t) || translateAuthError(err.message, t) || t("auth.errRegFailed")));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setError("");
    setLoading(true);
    try {
      const result = await base44.auth.verifyOtp({ email, otpCode });
      if (result?.access_token) {
        base44.auth.setToken(result.access_token);
      }
      window.location.href = safeReturnTo();
    } catch (err) {
      setError(err.isNetworkError ? NETWORK_ERROR_MESSAGE : (translateAuthError(err.message, t) || t("auth.errCode")));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError("");
    try {
      await base44.auth.resendOtp(email);
      toast({
        title: t("auth.codeSent"),
        description: t("auth.codeSentDesc"),
      });
    } catch (err) {
      setError(err.isNetworkError ? NETWORK_ERROR_MESSAGE : (translateAuthError(err.message, t) || t("auth.resendFailed")));
    }
  };

  const handleGoogle = () => {
    base44.auth.loginWithProvider("google", safeReturnTo());
  };

  if (showOtp) {
    return (
      <AuthLayout
        icon={Mail}
        title={t("auth.verifyTitle")}
        subtitle={`${t("auth.codeSentTo")} ${email}`}
      >
        {!isOnline && (
          <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            {NETWORK_ERROR_MESSAGE}
          </div>
        )}
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
            {error}
          </div>
        )}
        <div className="flex justify-center mb-6">
          <InputOTP
            maxLength={6}
            value={otpCode}
            onChange={setOtpCode}
            autoFocus
            autoComplete="one-time-code"
          >
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
              <InputOTPSlot index={3} />
              <InputOTPSlot index={4} />
              <InputOTPSlot index={5} />
            </InputOTPGroup>
          </InputOTP>
        </div>
        <Button
          className="w-full h-12 font-medium"
          onClick={handleVerify}
          disabled={loading || otpCode.length < 6}
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {t("auth.verifying")}
            </>
          ) : (
            t("auth.verify")
          )}
        </Button>
        <p className="text-center text-sm text-muted-foreground mt-4">
          {t("auth.noCode")}{" "}
          <button onClick={handleResend} className="text-primary font-medium hover:underline">
            {t("auth.resend")}
          </button>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      icon={Fish}
      useLogo
      appName="CatchCount"
      title={t("auth.regTitle")}
      subtitle={t("auth.regSubtitle")}
      footer={
        <>
          {t("auth.haveAccount")}{" "}
          <Link
            to={"/login" + (safeReturnTo() !== "/" ? "?returnTo=" + encodeURIComponent(safeReturnTo()) : "")}
            className="text-primary font-medium hover:underline"
          >
            {t("auth.logIn")}
          </Link>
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
          {NETWORK_ERROR_MESSAGE}
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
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
          <Label htmlFor="password">{t("login.password")}</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("auth.passwordRules")}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">{t("auth.confirmPassword")}</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="confirm"
              type="password"
              autoComplete="new-password"
              placeholder="••••••••"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-cyan-600 flex-shrink-0"
          />
          <span className="text-sm text-muted-foreground">
            {t("auth.termsPre")}{" "}
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              {t("auth.termsLink")}
            </a>{" "}
            {t("auth.termsPost")}
          </span>
        </label>
        {/* v3.03 — shown right after accepting the terms, per the site
            owner's request: Name so the account isn't just an email, Phone
            so an organizer always has a direct-contact option for whoever
            this account later registers for a competition. */}
        {acceptedTerms && (
          <>
            <div className="space-y-2">
              <Label htmlFor="fullName">{t("auth.name")}</Label>
              <Input
                id="fullName"
                autoComplete="name"
                placeholder={t("auth.namePh")}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="h-12"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">{t("auth.phone")}</Label>
              <Input
                id="phone"
                type="tel"
                autoComplete="tel"
                placeholder="+49 171 4826059"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="h-12"
                required
              />
              <p className="text-xs text-muted-foreground">{t("ph.hint")}</p>
            </div>
          </>
        )}
        <Button
          type="submit"
          className="w-full h-12 font-medium"
          disabled={loading || !acceptedTerms || !fullName.trim() || !phone.trim()}
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {t("auth.creating")}
            </>
          ) : (
            t("auth.createAccount")
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}