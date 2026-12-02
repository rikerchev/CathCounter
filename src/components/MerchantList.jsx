import { Search, Image as ImageIcon, Globe } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { COUNTRY_GROUPS } from "@/lib/countries";

// v4.026 — shared search + list for every merchant menu (Търговски обекти,
// Водоеми, and the two management menus under "Одобрени търговци"): a search
// box (by name) and rows with the logo and the name; a tap opens the details.

export function matchesSearch(item, query, extraFields = []) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return [item.name, ...extraFields.map((f) => item[f])]
    .filter(Boolean)
    .some((v) => String(v).toLowerCase().includes(q));
}

// Merchants waiting for approval first, then the rest (the original order is kept).
export function sortPendingFirst(items) {
  const rank = (x) => (x.status === "pending" ? 0 : 1);
  return items
    .map((x, i) => [x, i])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(([x]) => x);
}

// Small status chip for a merchant row: pending / rejected / inactive.
export function MerchantStatusBadge({ status, isActive = true }) {
  const { t } = useLanguage();
  if (status === "pending") {
    return <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 shrink-0">{t("awb.pending")}</span>;
  }
  if (status === "rejected") {
    return <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 shrink-0">{t("awb.statusRejected")}</span>;
  }
  if (!isActive) {
    return <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 dark:bg-accent dark:text-muted-foreground shrink-0">{t("tv.inactive")}</span>;
  }
  return null;
}

export function MerchantSearchInput({ value, onChange }) {
  const { t } = useLanguage();
  return (
    <div className="relative">
      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("mbe.search")}
        className="flex h-11 w-full rounded-md border border-input bg-transparent pl-9 pr-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm dark:bg-card dark:text-foreground"
      />
    </div>
  );
}

export function MerchantRow({ name, logoUrl, subtitle, badges, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border px-3 py-2.5 shadow-sm text-left hover:bg-slate-50 dark:hover:bg-accent transition-colors"
    >
      {logoUrl ? (
        <div className="w-11 h-11 rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border flex items-center justify-center overflow-hidden shrink-0">
          <img src={logoUrl} alt={name} className="w-full h-full object-contain p-1" />
        </div>
      ) : (
        <div className="w-11 h-11 rounded-xl bg-slate-50 dark:bg-accent flex items-center justify-center shrink-0">
          <ImageIcon className="w-5 h-5 text-slate-300" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-sm text-slate-800 dark:text-foreground truncate">{name}</p>
        {subtitle ? <p className="text-xs text-slate-400 truncate">{subtitle}</p> : null}
      </div>
      {badges}
    </button>
  );
}

// v4.030 — the "Държава" filter, same look as in the public Водоеми / Търговски
// обекти lists; used by the three "Търговци" pages. "" = all countries.
export function CountryFilterSelect({ value, onChange }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-1.5">
      <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-muted-foreground">
        <Globe className="w-3.5 h-3.5" /> {t("wbd.country")}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm dark:bg-card dark:text-foreground"
      >
        <option value="">{t("common.allCountries")}</option>
        {COUNTRY_GROUPS.map((group) => (
          <optgroup key={group.language} label={group.label}>
            {group.countries.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
