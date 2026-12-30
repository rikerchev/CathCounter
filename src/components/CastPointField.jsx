import React, { useState } from "react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { MapPin, X } from "lucide-react";
import CastPointPicker from "@/components/CastPointPicker";
import { CHANGED_TEXT } from "@/components/TackleField";
import { useLanguage } from "@/lib/i18n";

// v7.060 - "Място на хвърляне": shows whether a place is marked, opens the map to mark / move it, clears it.
// value {lat,lng}|null; angler = where the angler stood; changed = shown in the "changed" colour (session dialog)
export default function CastPointField({ value, onChange, angler = [], changed = false, idPrefix = "cp" }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-1.5" data-testid={`${idPrefix}-cast`}>
      <Label className="text-sm">{t("cast.field")}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-sm font-mono ${value ? (changed ? CHANGED_TEXT : "text-slate-700 dark:text-foreground") : "text-slate-400"}`} data-testid={`${idPrefix}-cast-status`} data-changed={changed ? "1" : undefined}>
          {value ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : t("cast.none")}
        </span>
        <Button type="button" variant="outline" className="h-9 min-h-[40px] px-3 text-xs" onClick={() => setOpen((o) => !o)} data-testid={`${idPrefix}-cast-toggle`}>
          <MapPin className="w-3.5 h-3.5 mr-1" /> {open ? t("cast.close") : t("cast.open")}
        </Button>
        {value && (
          <Button type="button" variant="ghost" className="h-9 min-h-[40px] px-2 text-xs text-slate-500" onClick={() => onChange(null)} data-testid={`${idPrefix}-cast-clear`}>
            <X className="w-3.5 h-3.5 mr-1" /> {t("cast.clear")}
          </Button>
        )}
      </div>
      {open && <CastPointPicker angler={angler} value={value} onChange={onChange} testId={`${idPrefix}-cast-map`} />}
    </div>
  );
}
