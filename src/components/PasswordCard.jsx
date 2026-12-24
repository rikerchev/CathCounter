import React from "react";
import { KeyRound, CheckCircle2, AlertTriangle } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import SetPasswordForm from "@/components/SetPasswordForm";

// v7.039 - Настройки и известия -> "Парола за вход с имейл": says whether the account has a password (it is made with Google when it has none).
// Normally the one-time window (SetPasswordGate.jsx) has set it already; this card stays as the permanent place that shows the state.
// Hidden when the server does not say (an older answer without has_password). A change of a password goes through "Забравена парола".
export default function PasswordCard({ Card, Row }) {
  const { user } = useAuth();
  const { t } = useLanguage();
  if (!user || typeof user.has_password !== "boolean") return null;
  return (
    <Card icon={KeyRound} title={t("pw.card.title")}>
      {user.has_password ? (
        <Row testId="pw-card-row" tone="ok" title={t("pw.card.setTitle")} text={t("pw.card.set")} />
      ) : (
        <>
          <Row testId="pw-card-row" tone="warn" title={t("pw.card.unsetTitle")} text={t("pw.card.unset")} />
          <div className="pt-2"><SetPasswordForm /></div>
        </>
      )}
    </Card>
  );
}
