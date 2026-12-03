import React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLanguage } from "@/lib/i18n";

// v3.152 — clearLabel (optional): adds an empty choice at the top of the list so
// an already chosen value can be taken back (e.g. no second groundbait). Radix
// Select cannot hold an empty item value, hence the sentinel.
// v5.007 — every list has the empty choice (the default label is "— Празно —"); an item
// that is hidden from the session lists (see tacklePrefs.js) but is still the chosen value
// stays in the list, so the field never goes blank by itself; the brand, when the item
// has one, is shown after the name.
const NONE_VALUE = "__none__";

export default function TackleSelect({ icon: Icon, label, placeholder, items, value, onChange, clearLabel }) {
  const { t } = useLanguage();
  const list = value && !items.some((b) => b.name === value) ? [...items, { id: `cur_${value}`, name: value }] : items;
  return (
    <div className="space-y-1">
      <Label className="text-xs text-white flex items-center gap-1">
        <Icon className="w-3 h-3" /> {label}
      </Label>
      <Select value={value || ""} onValueChange={(v) => onChange(v === NONE_VALUE ? "" : v)}>
        <SelectTrigger className="h-9 text-sm min-h-[40px]">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE_VALUE} className="text-slate-400">{clearLabel || t("rod.emptyOption")}</SelectItem>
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
        </SelectContent>
      </Select>
    </div>
  );
}