import React, { useState } from "react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { MapPin, X } from "lucide-react";
import CastPointPicker from "@/components/CastPointPicker";
import { CHANGED_TEXT } from "@/components/TackleField";
import SpotShape from "@/components/SpotShape";
import { spotLook } from "@/lib/spotMarker";
import { useLanguage } from "@/lib/i18n";

// v7.060 - "Място на хвърляне": shows whether a place is marked, opens the map to mark / move it, clears it.
// v7.062 - and "Къде стоя": the place of the angler marked by hand (the GPS is often 5-10 m off).
// cast / stand {lat,lng}|null with onCast / onStand; gps = the GPS of the catches; changedCast / changedStand = the "changed" colour (session dialog)
export default function CastPointField({ cast = null, onCast, stand = null, onStand, gps = [], spot = 1, changedCast = false, changedStand = false, idPrefix = "cp" }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const look = spotLook(spot);
  const row = (key, label, value, changed, onClear) => (
    <div className="flex flex-wrap items-center gap-2" data-testid={`${idPrefix}-${key}`}>
      <span className="text-sm text-slate-600 dark:text-muted-foreground min-w-[7.5rem] inline-flex items-center gap-1.5">
        {key === "cast" && <SpotShape shape={look.shape} color={look.color} size={16} />}{label}
      </span>
      <span className={`text-sm font-mono ${value ? (changed ? CHANGED_TEXT : "text-slate-700 dark:text-foreground") : "text-slate-400"}`} data-testid={`${idPrefix}-${key}-status`} data-changed={changed ? "1" : undefined}>
        {value ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : t(key === "stand" ? "stand.none" : "cast.none")}
      </span>
      {value && (
        <Button type="button" variant="ghost" className="h-8 min-h-[36px] px-2 text-xs text-slate-500" onClick={() => onClear(null)} data-testid={`${idPrefix}-${key}-clear`}>
          <X className="w-3.5 h-3.5 mr-1" /> {t("cast.clear")}
        </Button>
      )}
    </div>
  );
  return (
    <div className="space-y-1.5" data-testid={`${idPrefix}-cast`}>
      <Label className="text-sm">{t("stand.group")}</Label>
      {row("stand", t("stand.field"), stand, changedStand, onStand)}
      {row("cast", t("cast.target"), cast, changedCast, onCast)}
      <Button type="button" variant="outline" className="h-9 min-h-[40px] px-3 text-xs" onClick={() => setOpen((o) => !o)} data-testid={`${idPrefix}-cast-toggle`}>
        <MapPin className="w-3.5 h-3.5 mr-1" /> {open ? t("cast.close") : t("cast.open")}
      </Button>
      {open && <CastPointPicker gps={gps} stand={stand} cast={cast} onStand={onStand} onCast={onCast} spot={spot} testId={`${idPrefix}-cast-map`} />}
    </div>
  );
}
