import React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import TackleField, { CHANGED_TEXT } from "@/components/TackleField";
import { useLanguage } from "@/lib/i18n";
import { TACKLE_FIELDS, tackleItems } from "@/lib/catchTackle";

// v7.055 — the tackle block of a catch (edit a catch, log a catch, fill a session): groundbait 1,
// groundbait 2, bait, hook, line, feeder, rod model and the distance — every drop-down only from
// its own inventory category. `values` = { feeder, feeder2, bait, hook_size, line, feeder_basket,
// rod_model, distance }; `onChange(key, value)`.
// baseline (optional): the values the form started from - a field that differs from it is shown in another colour (v7.058)
export default function CatchTackleFields({ tackle, values, onChange, idPrefix = "tk", baseline = null }) {
  const { t } = useLanguage();
  // an emptied field is not a change that gets written (a session fill never clears a value), so it is not marked either
  const isChanged = (k) => !!baseline && String(values[k] || "").trim() !== "" && String(values[k] || "").trim() !== String(baseline[k] || "").trim();
  const field = (f) => (
    <TackleField
      key={f.key}
      testId={`${idPrefix}-${f.key}`}
      label={t(f.labelKey)}
      placeholder={t(f.placeholderKey)}
      clearLabel={f.clearKey ? t(f.clearKey) : undefined}
      items={tackleItems(tackle, f.cat)}
      value={values[f.key] || ""}
      onChange={(v) => onChange(f.key, v)}
      changed={isChanged(f.key)}
    />
  );
  const byKey = Object.fromEntries(TACKLE_FIELDS.map((f) => [f.key, f]));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">{field(byKey.feeder)}{field(byKey.feeder2)}</div>
      <div className="grid grid-cols-2 gap-3">{field(byKey.bait)}{field(byKey.hook_size)}</div>
      <div className="grid grid-cols-2 gap-3">{field(byKey.line)}{field(byKey.feeder_basket)}</div>
      <div className="grid grid-cols-2 gap-3">
        {field(byKey.rod_model)}
        <div className="space-y-1.5">
          <Label className="text-sm">{t("logCatch.castDistance")}</Label>
          <Input
            value={values.distance || ""}
            onChange={(e) => onChange("distance", e.target.value)}
            placeholder="30m"
            className={`h-9 text-sm min-h-[40px] ${isChanged("distance") ? CHANGED_TEXT : ""}`}
            data-testid={`${idPrefix}-distance`}
            data-changed={isChanged("distance") ? "1" : undefined}
          />
        </div>
      </div>
    </div>
  );
}
