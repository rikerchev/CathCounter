import React from "react";
import { ArrowDownAZ } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/lib/i18n";
import { SORT_MODES } from "@/lib/tacklePrefs";

// v5.007 — the little "sort by" menu of the inventory pages: latest added / alphabetical /
// by brand (and, where a page has its own order, "default").
export default function SortSelect({ value, onChange, withDefault = false, className = "" }) {
  const { t } = useLanguage();
  const modes = withDefault ? ["default", ...SORT_MODES] : SORT_MODES;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={`h-8 w-auto min-w-[8.5rem] gap-1.5 text-xs px-2 ${className}`} aria-label={t("inv.sortBy")}>
        <ArrowDownAZ className="w-3.5 h-3.5 flex-shrink-0 text-slate-400" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {modes.map((m) => (
          <SelectItem key={m} value={m}>{t(`inv.sort.${m}`)}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
