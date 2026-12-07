import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trash2, LayoutGrid, Search, LocateFixed, Loader2, MapPin, Plus, EyeOff } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import GeoBoxMap from "@/components/GeoBoxMap";
import { searchPlaces } from "@/lib/placeSearch";
import { normLabel, autoLayoutGeo } from "@/lib/boxMap";
import { formBoxes, setBoxPos, setBoxLabel, removeBox, addBox, duplicateLabels } from "@/lib/reservationBoxes";

// v6.063 — the boxes of a reservation period are added ON THE MAP, in the dialog "Места" itself: a tap puts the next box of the
// list on the map (or, when every box is already on it, adds a NEW box with the next number to the chosen sector); a pin is dragged
// to move it, tapped to rename or remove it. The list of numbers above and the map are one and the same thing (the rows of the form).
// The pins of everything else on that water (other periods, competitions) are shown grey and are not edited here.
//
//   sectors     the rows of the form (see lib/reservationBoxes.js)      onChange(rows)
//   extraPins   [{label,lat,lng}] pins of the water that are not boxes of this period
//   startView   { center, zoom }  where the map opens                  onViewChange(view) the view when the owner saves
export default function ReservationBoxMapEditor({ waterBody, sectors, onChange, extraPins = [], startView, onViewChange, oldScheme = false }) {
  const { t, lang } = useLanguage();
  const { toast } = useToast();
  const [active, setActive] = useState(0);
  const [target, setTarget] = useState(""); // "" = automatic, "__new" = a new box, otherwise the label of an unplaced box
  const [selected, setSelected] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [flyTo, setFlyTo] = useState(null);
  const [query, setQuery] = useState(waterBody?.location || waterBody?.name || "");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [zoom, setZoom] = useState(startView?.zoom || 17);
  const [nonce, setNonce] = useState(0);
  const viewRef = useRef(startView);

  const list = useMemo(() => formBoxes(sectors), [sectors]);
  const extraByKey = useMemo(() => new Map(extraPins.map((p) => [normLabel(p.label), p])), [extraPins]);
  const posOf = (b) => b.pos || extraByKey.get(normLabel(b.label)) || null;
  const unplaced = list.filter((b) => !posOf(b));
  const placedKeys = new Set(list.filter((b) => posOf(b)).map((b) => normLabel(b.label)));
  const rows = useMemo(() => {
    const anyNamed = sectors.some((r) => String(r.name ?? "").trim());
    return sectors.map((r, i) => ({ i, name: String(r.name ?? "").trim() })).filter((r) => !anyNamed || r.name);
  }, [sectors]);
  const activeRow = rows.find((r) => r.i === active) || rows[0];

  const pins = useMemo(() => {
    const own = list.map((b) => ({ b, p: posOf(b) })).filter((x) => x.p).map((x) => ({ label: x.b.label, lat: x.p.lat, lng: x.p.lng }));
    const own2 = new Set(own.map((p) => normLabel(p.label)));
    const rest = extraPins.filter((p) => !own2.has(normLabel(p.label)));
    return [...own, ...rest];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, extraPins, nonce]);
  const marks = useMemo(() => {
    const m = {};
    for (const p of pins) m[normLabel(p.label)] = { tone: placedKeys.has(normLabel(p.label)) ? "edit" : "empty" };
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins]);

  const boxByLabel = (label) => list.find((b) => normLabel(b.label) === normLabel(label));
  const selBox = selected ? boxByLabel(selected) : null;
  useEffect(() => { setRenameTo(selBox ? selBox.box : ""); }, [selected, selBox?.box]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (selected && !selBox) setSelected(""); }, [selBox, selected]);

  const placeAt = (lat, lng) => {
    const pos = { lat, lng };
    const wanted = target && target !== "__new" ? unplaced.find((b) => normLabel(b.label) === normLabel(target)) : null;
    const next = target === "__new" ? null : wanted || unplaced[0] || null;
    if (next) {
      onChange(setBoxPos(sectors, next.si, next.bi, pos));
      setSelected(next.label);
      setTarget("");
      return;
    }
    if (!activeRow) return;
    const res = addBox(sectors, activeRow.i, pos);
    onChange(res);
    const added = formBoxes(res).filter((b) => b.si === activeRow.i).pop();
    if (added) setSelected(added.label);
    setTarget("");
  };

  const movePin = (label, lat, lng) => {
    const b = boxByLabel(label);
    if (!b) { setNonce((n) => n + 1); return; } // a pin of something else: back to its place
    onChange(setBoxPos(sectors, b.si, b.bi, { lat, lng }));
  };

  const commitRename = () => {
    if (!selBox) return;
    const to = renameTo.trim();
    if (!to || to === selBox.box) { setRenameTo(selBox.box); return; }
    const probe = setBoxLabel(sectors, selBox.si, selBox.bi, to);
    if (duplicateLabels(formBoxes(probe)).length > 0) {
      toast({ title: t("rb.duplicate"), variant: "destructive" });
      setRenameTo(selBox.box);
      return;
    }
    // a rename keeps the place of the box: the pin stays under the new number
    const keep = posOf(selBox);
    let res = probe;
    if (keep && !selBox.pos) res = setBoxPos(res, selBox.si, selBox.bi, keep);
    onChange(res);
    const nb = formBoxes(res).find((b) => b.si === selBox.si && b.bi === selBox.bi);
    if (nb) setSelected(nb.label);
  };

  const removeSelected = () => {
    if (!selBox) return;
    onChange(removeBox(sectors, selBox.si, selBox.bi));
    setSelected("");
  };

  const unplaceSelected = () => {
    if (!selBox || !selBox.pos) return;
    onChange(setBoxPos(sectors, selBox.si, selBox.bi, null));
  };

  const layoutAuto = () => {
    const v = viewRef.current || startView || { center: { lat: 42.7, lng: 25.3 }, zoom: 17 };
    const m = autoLayoutGeo({ v: 2, center: v.center, zoom: v.zoom, pins: [] }, unplaced.map((b) => b.label), v);
    let res = sectors;
    for (const p of m.pins) {
      const b = unplaced.find((x) => normLabel(x.label) === normLabel(p.label));
      if (b) res = setBoxPos(res, b.si, b.bi, { lat: p.lat, lng: p.lng });
    }
    onChange(res);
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
    if (!navigator.geolocation) { toast({ title: t("bm.locFailed"), variant: "destructive" }); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); goTo(pos.coords.latitude, pos.coords.longitude, 18); },
      () => { setLocating(false); toast({ title: t("bm.locFailed"), variant: "destructive" }); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  };

  const hasCoords = waterBody && waterBody.latitude != null && waterBody.longitude != null && Number.isFinite(Number(waterBody.latitude)) && Number.isFinite(Number(waterBody.longitude));
  const nextHint = target === "__new" || unplaced.length === 0
    ? `${t("rb.tapNew")}${activeRow && activeRow.name ? ` · ${activeRow.name}` : ""}`
    : `${t("rb.tapPlace")}: ${target && unplaced.some((b) => normLabel(b.label) === normLabel(target)) ? target : unplaced[0].label}`;

  return (
    <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-border p-2.5" data-testid="rb-editor">
      <div>
        <Label className="text-sm">{t("rb.mapTitle")}</Label>
        <p className="text-xs text-slate-500 dark:text-muted-foreground mt-0.5">{t("rb.hint")}</p>
        {oldScheme && <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{t("bm.oldScheme")}</p>}
      </div>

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
              <button key={i} type="button" onClick={() => { goTo(r.lat, r.lng, 17); setResults(null); }} className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-accent min-h-[40px]">
                <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0 text-cyan-600" />
                <span>{r.name}</span>
              </button>
            ))
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9 text-xs" disabled={locating} onClick={myPosition}>
          {locating ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <LocateFixed className="w-4 h-4 mr-1" />}
          {t("bm.myPosition")}
        </Button>
        {hasCoords && (
          <Button type="button" variant="outline" className="h-9 text-xs" onClick={() => goTo(Number(waterBody.latitude), Number(waterBody.longitude), 17)}>
            <MapPin className="w-4 h-4 mr-1" /> {t("bm.centerWb")}
          </Button>
        )}
        {unplaced.length > 0 && (
          <Button type="button" variant="outline" className="h-9 text-xs" onClick={layoutAuto}>
            <LayoutGrid className="w-4 h-4 mr-1" /> {t("bm.autoLayout")}
          </Button>
        )}
      </div>

      {rows.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500 dark:text-muted-foreground">{t("rb.newIn")}:</span>
          {rows.map((r) => (
            <button
              key={r.i}
              type="button"
              onClick={() => setActive(r.i)}
              className={`h-8 px-3 rounded-full text-xs font-semibold border ${activeRow && activeRow.i === r.i ? "bg-cyan-600 text-white border-cyan-600" : "bg-white dark:bg-card text-slate-600 dark:text-foreground border-slate-300 dark:border-border"}`}
            >
              {r.name || r.i + 1}
            </button>
          ))}
        </div>
      )}

      <GeoBoxMap
        pins={pins}
        marks={marks}
        selected={selected}
        view={startView}
        flyTo={flyTo}
        editable
        height="360px"
        onMapClick={placeAt}
        onPinMove={movePin}
        onPinClick={(p) => { if (boxByLabel(p.label)) setSelected(p.label); }}
        onViewChange={(v) => { viewRef.current = v; setZoom(v.zoom); if (onViewChange) onViewChange(v); }}
      />

      <p className="text-xs font-medium text-cyan-700 dark:text-cyan-400" data-testid="rb-next">{nextHint}</p>
      <p className="text-xs text-slate-500 dark:text-muted-foreground">
        {t("bm.boxesOnMap")}: {list.length - unplaced.length}/{list.length}
        {zoom < 15 ? ` · ${t("bm.zoomHint")}` : ""}
      </p>

      {(unplaced.length > 0 || list.length > 0) && (
        <div className="space-y-1.5">
          {unplaced.length > 0 && <Label className="text-xs">{t("bm.unplaced")}</Label>}
          <div className="flex flex-wrap gap-1.5">
            {unplaced.map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={() => setTarget((cur) => (normLabel(cur) === normLabel(b.label) ? "" : b.label))}
                className={`min-w-[2.25rem] h-8 px-2 rounded-full text-xs font-semibold border ${target && normLabel(target) === normLabel(b.label) ? "bg-cyan-600 text-white border-cyan-600" : "bg-white dark:bg-card text-slate-600 dark:text-foreground border-slate-300 dark:border-border"}`}
              >
                {b.label}
              </button>
            ))}
            {unplaced.length > 0 && (
              <button
                type="button"
                onClick={() => setTarget((cur) => (cur === "__new" ? "" : "__new"))}
                className={`h-8 px-2.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1 ${target === "__new" ? "bg-emerald-600 text-white border-emerald-600" : "bg-white dark:bg-card text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800"}`}
              >
                <Plus className="w-3.5 h-3.5" /> {t("rb.newBox")}
              </button>
            )}
          </div>
        </div>
      )}

      {selBox && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 dark:bg-accent p-3" data-testid="rb-selected">
          <div className="space-y-1">
            <Label className="text-xs">{t("bm.selectedBox")}{selBox.sector ? ` (${selBox.sector})` : ""}</Label>
            <Input
              value={renameTo}
              onChange={(e) => setRenameTo(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitRename(); } }}
              className="h-10 w-28"
            />
          </div>
          {selBox.pos && (
            <Button type="button" variant="outline" className="h-10 text-xs" onClick={unplaceSelected}>
              <EyeOff className="w-4 h-4 mr-1" /> {t("rb.offMap")}
            </Button>
          )}
          <Button type="button" variant="outline" className="h-10 text-red-600 border-red-200" onClick={removeSelected}>
            <Trash2 className="w-4 h-4 mr-1" /> {t("bm.remove")}
          </Button>
        </div>
      )}
    </div>
  );
}
