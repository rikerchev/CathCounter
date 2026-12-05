import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trash2, Upload, Loader2, LayoutGrid, Eraser } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import DialogSaveBar from "@/components/DialogSaveBar";
import BoxMapView from "@/components/BoxMapView";
import { parseSectorsConfig } from "@/lib/competitionSectors";
import { sectorGroupsFor } from "@/lib/sectorLabels";
import {
  parseBoxMap, stringifyBoxMap, emptyBoxMap, normLabel, nextLabel, autoLayout, suggestedLabels, DEFAULT_RATIO,
} from "@/lib/boxMap";

// v6.001 — the editor of the map of the boxes of a water body. Opened from "Админ. Водоеми" by the owner of
// the water body or by the administrator. The picture is the scheme image of the water body (uploaded here or
// in the reservations form); a tap on the map puts the box with the number from the field on that place, a
// pin can be dragged to another place, tapped to change its number or to remove it.
export default function BoxMapEditorDialog({ waterBody, availabilities = [], competitions = [], onClose, onSaved }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const open = !!waterBody;
  const [map, setMap] = useState(emptyBoxMap());
  const [imageUrl, setImageUrl] = useState("");
  const [ratio, setRatio] = useState(DEFAULT_RATIO);
  const [label, setLabel] = useState("1");
  const [selected, setSelected] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  const suggestions = useMemo(
    () => (waterBody ? suggestedLabels(waterBody, availabilities, sectorGroupsFor, parseSectorsConfig, competitions) : []),
    [waterBody, availabilities, competitions],
  );
  const placed = useMemo(() => new Set(map.pins.map((p) => normLabel(p.label))), [map]);
  const unplaced = suggestions.filter((l) => !placed.has(normLabel(l)));

  // (re)start from the saved map every time the dialog is opened
  useEffect(() => {
    if (!waterBody) return;
    const saved = parseBoxMap(waterBody.box_map);
    const m = saved || emptyBoxMap();
    setMap(m);
    setRatio(m.ratio || DEFAULT_RATIO);
    setImageUrl(waterBody.scheme_image_url || "");
    setSelected("");
    const sugg = suggestedLabels(waterBody, availabilities, sectorGroupsFor, parseSectorsConfig, competitions);
    const have = new Set(m.pins.map((p) => normLabel(p.label)));
    setLabel(sugg.find((l) => !have.has(normLabel(l))) || (m.pins.length ? nextLabel(m.pins[m.pins.length - 1].label) : "1"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waterBody?.id]);

  // the map takes the shape of the picture
  useEffect(() => {
    if (!imageUrl) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (alive && img.naturalWidth && img.naturalHeight) setRatio(img.naturalWidth / img.naturalHeight);
    };
    img.src = imageUrl;
    return () => { alive = false; };
  }, [imageUrl]);

  useEffect(() => { setRenameTo(selected); }, [selected]);

  const afterPlace = (placedLabel, pins) => {
    const have = new Set(pins.map((p) => normLabel(p.label)));
    const next = suggestions.find((l) => !have.has(normLabel(l))) || nextLabel(placedLabel);
    setLabel(next);
  };

  const placeAt = (x, y) => {
    const l = label.trim();
    if (!l) return;
    const key = normLabel(l);
    setMap((m) => {
      const exists = m.pins.some((p) => normLabel(p.label) === key);
      const pins = exists
        ? m.pins.map((p) => (normLabel(p.label) === key ? { ...p, x, y } : p))
        : [...m.pins, { label: l, x, y }];
      afterPlace(l, pins);
      return { ...m, pins };
    });
    setSelected(l);
  };

  const movePin = (lbl, x, y) => {
    const key = normLabel(lbl);
    setMap((m) => ({ ...m, pins: m.pins.map((p) => (normLabel(p.label) === key ? { ...p, x, y } : p)) }));
  };

  const removeSelected = () => {
    const key = normLabel(selected);
    setMap((m) => ({ ...m, pins: m.pins.filter((p) => normLabel(p.label) !== key) }));
    setLabel(selected);
    setSelected("");
  };

  const renameSelected = () => {
    const to = renameTo.trim();
    if (!to || normLabel(to) === normLabel(selected)) return;
    if (map.pins.some((p) => normLabel(p.label) === normLabel(to))) {
      toast({ title: t("bm.exists"), variant: "destructive" });
      return;
    }
    const key = normLabel(selected);
    setMap((m) => ({ ...m, pins: m.pins.map((p) => (normLabel(p.label) === key ? { ...p, label: to } : p)) }));
    setSelected(to);
  };

  const clearAll = () => {
    if (!window.confirm(t("bm.clearConfirm"))) return;
    setMap((m) => ({ ...m, pins: [] }));
    setSelected("");
  };

  const layoutAuto = () => {
    setMap((m) => autoLayout({ ...m, ratio }, unplaced));
  };

  const uploadImage = async (file) => {
    if (!file || !waterBody) return;
    setUploading(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      await base44.entities.WaterBody.update(waterBody.id, { scheme_image_url: file_url });
      setImageUrl(file_url);
      if (onSaved) onSaved({ scheme_image_url: file_url }, true);
    } catch (err) {
      toast({ title: t("wb.errorSaving"), description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async () => {
    if (!waterBody) return;
    setSaving(true);
    try {
      const value = stringifyBoxMap({ ...map, ratio });
      await base44.entities.WaterBody.update(waterBody.id, { box_map: value });
      toast({ title: t("bm.saved") });
      if (onSaved) onSaved({ box_map: value });
      onClose();
    } catch (err) {
      toast({ title: t("wb.errorSaving"), description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const marks = {};
  for (const p of map.pins) marks[normLabel(p.label)] = { tone: "edit" };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogSaveBar title={`${t("bm.title")} — ${waterBody?.name || ""}`} onSave={save} onCancel={onClose} saving={saving} />
        <div className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("bm.hint")}</p>

          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label className="text-xs">{t("bm.nextLabel")}</Label>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} className="h-10 w-28" />
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => uploadImage(e.target.files?.[0])} />
            <Button type="button" variant="outline" className="h-10" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}
              {imageUrl ? t("bm.changeImage") : t("bm.uploadImage")}
            </Button>
            {unplaced.length > 0 && (
              <Button type="button" variant="outline" className="h-10" onClick={layoutAuto}>
                <LayoutGrid className="w-4 h-4 mr-1" /> {t("bm.autoLayout")}
              </Button>
            )}
            {map.pins.length > 0 && (
              <Button type="button" variant="outline" className="h-10 text-red-600 border-red-200" onClick={clearAll}>
                <Eraser className="w-4 h-4 mr-1" /> {t("bm.clearAll")}
              </Button>
            )}
          </div>

          {!imageUrl && <p className="text-xs text-amber-600 dark:text-amber-400">{t("bm.noImage")}</p>}

          <BoxMapView
            map={map}
            imageUrl={imageUrl}
            ratio={ratio}
            marks={marks}
            selected={selected}
            onMapClick={placeAt}
            onPinMove={movePin}
            onPinClick={(p) => setSelected(p.label)}
            maxHeight="55vh"
          />

          <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("bm.boxesOnMap")}: {map.pins.length}</p>

          {selected && (
            <div className="flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 dark:bg-accent p-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("bm.selectedBox")}</Label>
                <Input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} onBlur={renameSelected} className="h-10 w-28" />
              </div>
              <Button type="button" variant="outline" className="h-10 text-red-600 border-red-200" onClick={removeSelected}>
                <Trash2 className="w-4 h-4 mr-1" /> {t("bm.remove")}
              </Button>
            </div>
          )}

          {unplaced.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs">{t("bm.unplaced")}</Label>
              <div className="flex flex-wrap gap-1.5">
                {unplaced.map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLabel(l)}
                    className={`min-w-[2.25rem] h-8 px-2 rounded-full text-xs font-semibold border ${normLabel(l) === normLabel(label) ? "bg-cyan-600 text-white border-cyan-600" : "bg-white dark:bg-card text-slate-600 dark:text-foreground border-slate-300 dark:border-border"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
