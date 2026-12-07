import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trash2, LayoutGrid, Eraser, Search, LocateFixed, Loader2, MapPin } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { base44 } from "@/api/base44Client";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import DialogSaveBar from "@/components/DialogSaveBar";
import GeoBoxMap from "@/components/GeoBoxMap";
import { parseSectorsConfig } from "@/lib/competitionSectors";
import { sectorGroupsFor } from "@/lib/sectorLabels";
import { todayLocal } from "@/lib/reservationBoxes";
import { searchPlaces } from "@/lib/placeSearch";
import {
  parseBoxMap, stringifyBoxMap, isGeoMap, normLabel, nextLabel, autoLayoutGeo, suggestedLabels,
} from "@/lib/boxMap";

// v6.002 — the editor of the map of the boxes of a water body, on a real map (OpenStreetMap; the attribution
// "© OpenStreetMap contributors" is on the map). Opened from "Админ. Водоеми" by the owner of the water body or
// by the administrator: find the water (the coordinates of the water body, a search, or "Моята позиция"),
// zoom in and tap the place of every box. A pin can be dragged, tapped to rename or remove it.
const DEFAULT_VIEW = { center: { lat: 42.7, lng: 25.3 }, zoom: 7 }; // Bulgaria, until the water is found

export default function BoxMapEditorDialog({ waterBody, availabilities = [], competitions = [], onClose, onSaved }) {
  const { t, lang } = useLanguage();
  const { toast } = useToast();
  const open = !!waterBody;
  const [readyFor, setReadyFor] = useState("");
  const [pins, setPins] = useState([]);
  const [startView, setStartView] = useState(DEFAULT_VIEW);
  const [zoom, setZoom] = useState(DEFAULT_VIEW.zoom);
  const [oldScheme, setOldScheme] = useState(false);
  const [label, setLabel] = useState("1");
  const [selected, setSelected] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [flyTo, setFlyTo] = useState(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const viewRef = useRef(DEFAULT_VIEW);

  const suggestions = useMemo(
    () => (waterBody ? suggestedLabels(waterBody, availabilities, sectorGroupsFor, parseSectorsConfig, competitions) : []),
    [waterBody, availabilities, competitions],
  );
  const placed = useMemo(() => new Set(pins.map((p) => normLabel(p.label))), [pins]);
  const unplaced = suggestions.filter((l) => !placed.has(normLabel(l)));

  // (re)start from the saved map every time the dialog is opened
  useEffect(() => {
    if (!waterBody) { setReadyFor(""); return; }
    const saved = parseBoxMap(waterBody.box_map);
    const geo = isGeoMap(saved) ? saved : null;
    const lat = Number(waterBody.latitude);
    const lng = Number(waterBody.longitude);
    const hasCoords = waterBody.latitude != null && waterBody.longitude != null && Number.isFinite(lat) && Number.isFinite(lng);
    const v = geo ? { center: geo.center, zoom: geo.zoom } : hasCoords ? { center: { lat, lng }, zoom: 17 } : DEFAULT_VIEW;
    const startPins = geo ? geo.pins : [];
    viewRef.current = v;
    setStartView(v);
    setZoom(v.zoom);
    setPins(startPins);
    setOldScheme(!!saved && !geo);
    setSelected("");
    setResults(null);
    setFlyTo(null);
    setQuery(waterBody.location || waterBody.name || "");
    const have = new Set(startPins.map((p) => normLabel(p.label)));
    setLabel(suggestions.find((l) => !have.has(normLabel(l))) || (startPins.length ? nextLabel(startPins[startPins.length - 1].label) : "1"));
    setReadyFor(waterBody.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waterBody?.id]);

  useEffect(() => { setRenameTo(selected); }, [selected]);

  const nextAfter = (placedLabel, list) => {
    const have = new Set(list.map((p) => normLabel(p.label)));
    return suggestions.find((l) => !have.has(normLabel(l))) || nextLabel(placedLabel);
  };

  const placeAt = (lat, lng) => {
    const l = label.trim();
    if (!l) return;
    const key = normLabel(l);
    const exists = pins.some((p) => normLabel(p.label) === key);
    const list = exists ? pins.map((p) => (normLabel(p.label) === key ? { ...p, lat, lng } : p)) : [...pins, { label: l, lat, lng }];
    setPins(list);
    setLabel(nextAfter(l, list));
    setSelected(l);
  };

  const movePin = (lbl, lat, lng) => {
    const key = normLabel(lbl);
    setPins((list) => list.map((p) => (normLabel(p.label) === key ? { ...p, lat, lng } : p)));
  };

  const removeSelected = () => {
    const key = normLabel(selected);
    setPins((list) => list.filter((p) => normLabel(p.label) !== key));
    setLabel(selected);
    setSelected("");
  };

  const renameSelected = () => {
    const to = renameTo.trim();
    if (!to || normLabel(to) === normLabel(selected)) return;
    if (pins.some((p) => normLabel(p.label) === normLabel(to))) {
      toast({ title: t("bm.exists"), variant: "destructive" });
      return;
    }
    const key = normLabel(selected);
    setPins((list) => list.map((p) => (normLabel(p.label) === key ? { ...p, label: to } : p)));
    setSelected(to);
  };

  const clearAll = () => {
    if (!window.confirm(t("bm.clearConfirm"))) return;
    setPins([]);
    setSelected("");
  };

  const layoutAuto = () => {
    const v = viewRef.current;
    const m = autoLayoutGeo({ v: 2, center: v.center, zoom: v.zoom, pins }, unplaced, v);
    setPins(m.pins);
  };

  const goTo = (lat, lng, z) => setFlyTo({ lat, lng, zoom: z, key: Date.now() });

  const doSearch = async (e) => {
    if (e) e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      setResults(await searchPlaces(query, lang));
    } catch {
      setResults(null);
      toast({ title: t("bm.searchFailed"), variant: "destructive" });
    } finally {
      setSearching(false);
    }
  };

  const myPosition = () => {
    if (!navigator.geolocation) {
      toast({ title: t("bm.locFailed"), variant: "destructive" });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); goTo(pos.coords.latitude, pos.coords.longitude, 18); },
      () => { setLocating(false); toast({ title: t("bm.locFailed"), variant: "destructive" }); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  };

  const save = async () => {
    if (!waterBody) return;
    setSaving(true);
    try {
      const v = viewRef.current;
      const value = stringifyBoxMap({ v: 2, center: v.center, zoom: v.zoom, pins });
      // v6.063 — through the server: the people who reserved a box that was moved on the map are told. Without the server function
      // (an old deployment) the map is saved the old way.
      try {
        await base44.functions.invoke("save-reservation-period", { water_body_id: waterBody.id, today: todayLocal(), box_map: value });
      } catch (e) {
        if (e && (e.status === 403 || e.status === 401)) throw e;
        await base44.entities.WaterBody.update(waterBody.id, { box_map: value });
      }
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
  for (const p of pins) marks[normLabel(p.label)] = { tone: "edit" };
  const hasCoords = waterBody && waterBody.latitude != null && waterBody.longitude != null && Number.isFinite(Number(waterBody.latitude)) && Number.isFinite(Number(waterBody.longitude));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogSaveBar title={`${t("bm.title")} — ${waterBody?.name || ""}`} onSave={save} onCancel={onClose} saving={saving} />
        <div className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("bm.hint")}</p>
          {oldScheme && <p className="text-xs text-amber-600 dark:text-amber-400">{t("bm.oldScheme")}</p>}

          <form onSubmit={doSearch} className="flex gap-2">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("bm.searchPlaceholder")} className="h-10 flex-1 min-w-0" />
            <Button type="submit" variant="outline" className="h-10 shrink-0" disabled={searching || query.trim().length < 2}>
              {searching ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Search className="w-4 h-4 mr-1" />}
              {t("bm.searchBtn")}
            </Button>
          </form>
          {results && (
            <div className="rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card divide-y divide-slate-100 dark:divide-border">
              {results.length === 0 ? (
                <p className="px-3 py-2 text-sm text-slate-500 dark:text-muted-foreground">{t("bm.noResults")}</p>
              ) : (
                results.map((r, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => { goTo(r.lat, r.lng, 17); setResults(null); }}
                    className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-accent min-h-[40px]"
                  >
                    <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0 text-cyan-600" />
                    <span>{r.name}</span>
                  </button>
                ))
              )}
            </div>
          )}

          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label className="text-xs">{t("bm.nextLabel")}</Label>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} className="h-10 w-28" />
            </div>
            <Button type="button" variant="outline" className="h-10" disabled={locating} onClick={myPosition}>
              {locating ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <LocateFixed className="w-4 h-4 mr-1" />}
              {t("bm.myPosition")}
            </Button>
            {hasCoords && (
              <Button type="button" variant="outline" className="h-10" onClick={() => goTo(Number(waterBody.latitude), Number(waterBody.longitude), 17)}>
                <MapPin className="w-4 h-4 mr-1" /> {t("bm.centerWb")}
              </Button>
            )}
            {unplaced.length > 0 && (
              <Button type="button" variant="outline" className="h-10" onClick={layoutAuto}>
                <LayoutGrid className="w-4 h-4 mr-1" /> {t("bm.autoLayout")}
              </Button>
            )}
            {pins.length > 0 && (
              <Button type="button" variant="outline" className="h-10 text-red-600 border-red-200" onClick={clearAll}>
                <Eraser className="w-4 h-4 mr-1" /> {t("bm.clearAll")}
              </Button>
            )}
          </div>

          {readyFor === waterBody?.id && (
            <GeoBoxMap
              key={waterBody.id}
              pins={pins}
              marks={marks}
              selected={selected}
              view={startView}
              flyTo={flyTo}
              editable
              height="380px"
              onMapClick={placeAt}
              onPinMove={movePin}
              onPinClick={(p) => setSelected(p.label)}
              onViewChange={(v) => { viewRef.current = v; setZoom(v.zoom); }}
            />
          )}

          <p className="text-xs text-slate-500 dark:text-muted-foreground">
            {t("bm.boxesOnMap")}: {pins.length}
            {zoom < 15 ? ` · ${t("bm.zoomHint")}` : ""}
          </p>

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
