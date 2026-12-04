import React from "react";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/lib/i18n";

const SPECIES_KEYS = [
  "species.carp",
  "species.crucian",
  "species.amur",
  "species.bream",
  "species.sturgeon",
  "species.catfish",
];

// v5.010 — compact (the quick save window of the active session): four buttons in a row, smaller
// text and height, "Други" in the same grid, so the 6 species + "Други" fit in two rows; `leading`
// is one more cell in front of them (the "Кантарна" tick) — 8 cells = exactly two rows.
export default function SpeciesSelector({ value, customValue, onChange, onCustomChange, compact = false, leading = null }) {
  const { t } = useLanguage();
  const isOther = value === "other";
  const cell = compact
    ? "px-1 py-1 rounded-lg text-xs font-medium transition-colors min-h-[36px] truncate"
    : "px-2 py-2 rounded-lg text-sm font-medium transition-colors min-h-[44px]";
  const on = "bg-cyan-600 text-white";
  const off = "bg-slate-100 text-slate-600 hover:bg-slate-200";

  return (
    <div className="space-y-2">
      <div className={`grid ${compact ? "grid-cols-4 gap-1.5" : "grid-cols-3 gap-2"}`}>
        {compact && leading}
        {SPECIES_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(t(key))}
            className={`${cell} ${value === t(key) ? on : off}`}
          >
            {t(key)}
          </button>
        ))}
        {compact && (
          <button type="button" onClick={() => onChange("other")} className={`${cell} ${isOther ? on : off}`}>
            {t("saveCatch.otherSpecies")}
          </button>
        )}
      </div>
      {!compact && (
        <button
          type="button"
          onClick={() => onChange("other")}
          className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors w-full min-h-[44px] ${isOther ? on : off}`}
        >
          {t("saveCatch.otherSpecies")}
        </button>
      )}
      {isOther && (
        <Input
          value={customValue}
          onChange={(e) => onCustomChange(e.target.value)}
          placeholder={t("saveCatch.speciesPlaceholder")}
          className="h-9 text-sm"
        />
      )}
    </div>
  );
}