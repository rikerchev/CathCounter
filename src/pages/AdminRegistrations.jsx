import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { hasRole } from "@/lib/roles";
import { useLanguage } from "@/lib/i18n";
import { Loader2, RefreshCw, Globe, Phone, Mail } from "lucide-react";

// v7.038 - Администрация -> "Опити за регистрация": every attempt to register, also the refused ones, with time, IP address,
// country, e-mail, name, phone and the result. Data from GET /api/auth/registration-attempts (server/lib/registrationAttempts.ts).
// Kept 90 days on the server. Only the administrator sees this page and the data.

const PERIODS = [
  { value: 1, label: "24 часа" },
  { value: 7, label: "7 дни" },
  { value: 30, label: "30 дни" },
  { value: 90, label: "90 дни" },
];

const RESULTS = {
  created: { label: "Създаден акаунт", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300" },
  resent: { label: "Нов код (непотвърден акаунт)", cls: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300" },
  exists: { label: "Вече регистриран", cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  blocked_disposable: { label: "Отказан: еднократна поща", cls: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300" },
  invalid: { label: "Отказан: невалидни данни", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
};
const ORDER = ["created", "resent", "exists", "blocked_disposable", "invalid"];

function whenText(iso) {
  try {
    return new Date(iso).toLocaleString("bg-BG", { timeZone: "Europe/Sofia", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return String(iso);
  }
}

function countryName(c) {
  if (!c) return "";
  try {
    return new Intl.DisplayNames(["bg"], { type: "region" }).of(c) || c;
  } catch {
    return c;
  }
}

export default function AdminRegistrations() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [days, setDays] = useState(7);
  const [result, setResult] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const isAdmin = !user || hasRole(user, "admin");

  useEffect(() => {
    if (!isAdmin) return undefined;
    let cancelled = false;
    setLoading(true);
    setError("");
    base44.registrationAttempts
      .list(days, result)
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e) => { if (!cancelled) { setData(null); setError(e?.message || "Грешка при зареждане"); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [days, result, tick, isAdmin]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 text-center">
        <p className="text-slate-400 text-sm">{t("menuGroup.noAccess")}</p>
      </div>
    );
  }

  const counts = data?.counts || {};
  const rows = data?.rows || [];

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4" data-testid="admin-registrations">
      <div>
        <h1 className="text-lg font-bold text-slate-800 dark:text-slate-100">Опити за регистрация</h1>
        <p className="text-xs text-slate-500 mt-1">
          Всеки опит за регистрация, и отказаните (например с еднократна поща): час, IP адрес, държава, имейл, име,
          телефон и резултат. Пази се {data?.retention_days || 90} дни, после се изтрива. IP адресът е лична информация:
          ползвайте го само за защита на платформата. Опитите с грешна парола и от блокиран IP (твърде много опити) не се записват.
        </p>
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            onClick={() => setDays(p.value)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
              days === p.value
                ? "bg-sky-600 text-white border-sky-600"
                : "bg-white dark:bg-card text-slate-600 dark:text-slate-300 border-slate-200 dark:border-border"
            }`}
          >
            {p.label}
          </button>
        ))}
        <button
          onClick={() => setTick((n) => n + 1)}
          className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border bg-white dark:bg-card text-slate-600 dark:text-slate-300 border-slate-200 dark:border-border"
          aria-label="Обнови"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Обнови
        </button>
      </div>

      <div className="flex gap-2 flex-wrap">
        <button
          onClick={() => setResult("")}
          className={`px-3 py-1 rounded-full text-xs border ${result === "" ? "bg-slate-800 text-white border-slate-800 dark:bg-slate-100 dark:text-slate-900" : "bg-white dark:bg-card border-slate-200 dark:border-border text-slate-600 dark:text-slate-300"}`}
        >
          Всички ({data?.total ?? 0})
        </button>
        {ORDER.map((k) => (
          <button
            key={k}
            onClick={() => setResult(k)}
            className={`px-3 py-1 rounded-full text-xs border ${result === k ? "bg-slate-800 text-white border-slate-800 dark:bg-slate-100 dark:text-slate-900" : "bg-white dark:bg-card border-slate-200 dark:border-border text-slate-600 dark:text-slate-300"}`}
          >
            {RESULTS[k].label} ({counts[k] || 0})
          </button>
        ))}
      </div>

      {loading && (
        <div className="flex justify-center py-10 text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
      )}
      {error && !loading && <p className="text-sm text-red-500">{error}</p>}

      {data && !loading && rows.length === 0 && (
        <p className="text-sm text-slate-400 py-6 text-center">Няма опити за този период. Записът започва от внедряването на тази версия.</p>
      )}

      {data && !loading && rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((r) => {
            const meta = RESULTS[r.result] || { label: r.result, cls: "bg-slate-100 text-slate-700" };
            return (
              <div key={r.id} data-testid="attempt-row" className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-3 shadow-sm space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs text-slate-500">{whenText(r.created_at)}</span>
                  <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${meta.cls}`}>{meta.label}</span>
                </div>
                <div className="flex items-center gap-1.5 text-sm text-slate-800 dark:text-slate-100 break-all">
                  <Mail className="w-3.5 h-3.5 shrink-0 text-slate-400" /> {r.email || "—"}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>{r.full_name || "без име"}</span>
                  <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3 text-slate-400" /> {r.phone || "без телефон"}</span>
                  <span className="inline-flex items-center gap-1 font-mono"><Globe className="w-3 h-3 text-slate-400" /> {r.ip || "неизвестен"}{r.country ? ` · ${countryName(r.country)}` : ""}</span>
                </div>
                {(r.ip_attempts > 1 || r.phone_accounts > 1 || r.detail) && (
                  <div className="text-[11px] flex flex-wrap gap-x-3 gap-y-0.5 text-amber-700 dark:text-amber-300">
                    {r.ip_attempts > 1 && <span>От този IP: {r.ip_attempts} опита за периода</span>}
                    {r.phone_accounts > 1 && <span>Този телефон: {r.phone_accounts} различни имейла</span>}
                    {r.detail && <span className="text-slate-500 dark:text-slate-400">{r.detail}</span>}
                  </div>
                )}
              </div>
            );
          })}
          {data.total > rows.length && result === "" && (
            <p className="text-[11px] text-slate-400 text-center">Показани са последните {rows.length} от {data.total}.</p>
          )}
        </div>
      )}
    </div>
  );
}
