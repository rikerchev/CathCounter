import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/lib/i18n";

// v7.055 — one tackle field of a catch: the drop-down lists ONLY the items of its own inventory
// category (the caller passes them), plus an empty choice and "Друго — въведи ръчно" for a value that
// is not in the inventory and is written once (it is NOT added to the inventory). A value that is not
// in the list (typed once, or an item removed since) stays selected and shown.
const NONE_VALUE = "__none__";
const MANUAL_VALUE = "__manual__";

// v7.058 - changed: the value differs from what the form started from (the session dialog) -> shown in another colour
export const CHANGED_TEXT = "text-amber-600 dark:text-amber-400 font-medium";

export default function TackleField({ label, placeholder, items, value, onChange, clearLabel, testId, changed = false }) {
  const { t } = useLanguage();
  const [manual, setManual] = useState(false);
  const list = value && !items.some((b) => b.name === value) ? [...items, { id: `cur_${value}`, name: value }] : items;

  if (manual) {
    return (
      <div className="space-y-1.5" data-testid={testId ? `${testId}-manual` : undefined}>
        <Label className="text-sm">{label}</Label>
        <div className="flex gap-1">
          <Input
            autoFocus
            value={value || ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder={t("tk.manualPlaceholder")}
            className={`h-9 text-sm min-h-[40px] ${changed ? CHANGED_TEXT : ""}`}
            data-testid={testId ? `${testId}-input` : undefined}
            data-changed={changed ? "1" : undefined}
          />
          <Button type="button" variant="outline" className="h-9 min-h-[40px] flex-shrink-0 px-2 text-xs" onClick={() => setManual(false)}>
            {t("tk.fromInventory")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5" data-testid={testId}>
      <Label className="text-sm">{label}</Label>
      <Select
        value={value || ""}
        onValueChange={(v) => {
          if (v === MANUAL_VALUE) setManual(true);
          else onChange(v === NONE_VALUE ? "" : v);
        }}
      >
        <SelectTrigger className={`h-9 text-sm min-h-[40px] ${changed ? CHANGED_TEXT : ""}`} data-changed={changed ? "1" : undefined}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE_VALUE} className="text-slate-400">{clearLabel || t("tk.empty")}</SelectItem>
          {list.length > 0 ? (
            list.map((b) => (
              <SelectItem key={b.id} value={b.name}>
                {b.name}
                {b.brand ? <span className="text-slate-400"> · {b.brand}</span> : null}
              </SelectItem>
            ))
          ) : (
            <div className="px-2 py-1.5 text-xs text-slate-400">{t("rod.noTackle")}</div>
          )}
          <SelectItem value={MANUAL_VALUE} className="text-cyan-700">{t("tk.manualOption")}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
