import React, { useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import BoxMapView from "@/components/BoxMapView";
import { findPin, normLabel, parseBoxMap } from "@/lib/boxMap";

// v6.097 — the interactive map of the boxes of a water body, FOR LOOKING AND CHOOSING ONLY: the points cannot be moved or added. A tap on a free
// box chooses / unchooses it (the same as the buttons of the form). `scheme` = [{ name, boxes }] of the water, `picked` = Set of "<sector>|<box>".
export default function RoundBoxMapDialog({ open, onClose, water, scheme, picked, isTaken, onToggle }) {
  const { t } = useLanguage();
  const map = useMemo(() => parseBoxMap(water && water.box_map), [water]);
  const { marks, byPin } = useMemo(() => {
    const m = {};
    const idx = {};
    if (map) {
      (scheme || []).forEach((s) => s.boxes.forEach((b) => {
        const pin = findPin(map, s.name, b);
        if (!pin) return;
        const k = normLabel(pin.label);
        idx[k] = { sector: s.name, box: b };
        m[k] = { tone: isTaken(s.name, b) ? "taken" : picked.has(`${s.name}|${b}`) ? "mine" : "free", bubble: `${s.name} · ${b}` };
      }));
    }
    return { marks: m, byPin: idx };
  }, [map, scheme, picked, isTaken]);
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[92vh] overflow-y-auto" data-testid="round-map-dialog">
        <DialogHeader><DialogTitle>{t("rr.map.title").replace("{name}", (water && water.name) || "")}</DialogTitle></DialogHeader>
        {map ? (
          <>
            <p className="text-[11px] text-slate-500">{t("rr.map.hint")}</p>
            <BoxMapView
              map={map}
              imageUrl={water && water.scheme_image_url}
              marks={marks}
              onPinClick={(p) => { const hit = byPin[normLabel(p.label)]; if (hit && !isTaken(hit.sector, hit.box)) onToggle(hit.sector, hit.box); }}
            />
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />{t("rr.map.free")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-cyan-600" />{t("rr.map.picked")}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-slate-400" />{t("rr.map.taken")}</span>
            </div>
          </>
        ) : <p className="text-sm text-slate-500" data-testid="round-map-none">{t("rr.map.none")}</p>}
        <Button variant="outline" onClick={onClose} className="min-h-[40px]" data-testid="round-map-close">{t("rr.map.close")}</Button>
      </DialogContent>
    </Dialog>
  );
}
