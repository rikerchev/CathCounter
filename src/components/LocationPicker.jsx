import React, { useState, useMemo } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ChevronDown, ChevronRight, Check, Search, LocateFixed, MapPin, Pencil } from "lucide-react";
import { placeFilterValue, areaFilterValue, spotFilterValue, describeFilter, singleSpotName, NO_PLACE_FILTER, searchPlace, placesNear } from "@/lib/catchPlaces";
import { useLanguage } from "@/lib/i18n";

// v3.119 — two-level location picker: a place (usually a water body) that
// can be expanded to show its sub-locations. Picking the place selects every
// catch in it; picking a sub-location narrows to that one. `value` is the
// filter string produced by catchPlaces.js ("" = everything).
// v7.054 — a search box (by the text of the place and of its sub-locations),
// a "near me" button (places with a catch spot within NEAR_RADIUS_M of the
// current position, nearest first), the single sub-location of a place shown
// under its name, and an entry for catches that belong to no place.
// v7.065 - places around one settlement ("Костанденец") are one entry that opens into them; the list opens WITHOUT
// the keyboard (the search box is not focused by itself, it is one tap away).
const NEAR_RADIUS_M = 5000;
const fmtDay = (iso) => { const d = new Date(`${iso}T12:00:00`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(); };
const fmtDistance = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export default function LocationPicker({
  index,
  value,
  onChange,
  placeholder,
  allLabel,
  className = "",
  triggerClassName = "h-9 text-sm",
  onRenamePlace,
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState({});
  const [query, setQuery] = useState("");
  const [near, setNear] = useState(null); // { lat, lng }
  const [nearState, setNearState] = useState(""); // "" | "loading" | "denied"
  const [editing, setEditing] = useState(null); // v7.067 - { key, text }: the angler names a place (a group)

  const select = (v) => {
    onChange(v);
    setOpen(false);
  };
  const toggle = (key) => setExpanded((e) => ({ ...e, [key]: !e[key] }));
  const label = value === NO_PLACE_FILTER ? t("stats.noPlace") : describeFilter(index, value);
  const searching = query.trim() !== "";

  const onOpenChange = (o) => {
    setOpen(o);
    if (!o) { setQuery(""); setNear(null); setNearState(""); setEditing(null); }
  };

  const toggleNear = () => {
    if (near) { setNear(null); setNearState(""); return; }
    if (typeof navigator === "undefined" || !navigator.geolocation) { setNearState("denied"); return; }
    setNearState("loading");
    navigator.geolocation.getCurrentPosition(
      (pos) => { setNear({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setNearState(""); },
      () => setNearState("denied"),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
    );
  };

  // rows to show: all places (or those near me), narrowed by the search text
  const rows = useMemo(() => {
    const base = near
      ? placesNear(index.places, near.lat, near.lng, NEAR_RADIUS_M)
      : index.places.map((place) => ({ place, distance: null }));
    const out = [];
    for (const r of base) {
      const spots = searchPlace(r.place, query);
      if (spots) out.push({ ...r, spots });
    }
    return out;
  }, [index, near, query]);

  // v7.067 - where the catches whose label contains the text went (also the ones in other places or in none)
  const hits = useMemo(() => (searching && index.labelHits ? index.labelHits(query) : []), [index, query, searching]);

  // settlements whose name matches the search text (their whole group can be chosen)
  const areaRows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q || near) return [];
    return (index.areas || []).filter((a) => a.name.toLocaleLowerCase().includes(q));
  }, [index, near, query]);

  const flat = searching || !!near;
  const lc = (x) => String(x || "").toLocaleLowerCase();

  // a settlement with 2+ places: one entry, opens into its places
  const renderArea = (area, collapsible) => {
    const key = `a:${area.key}`;
    const isOpen = collapsible && !!expanded[key];
    const v = areaFilterValue(area.key);
    return (
      <div key={key} data-testid="place-area-group" data-area={area.key}>
        <div className="flex items-center">
          {collapsible ? (
            <button type="button" onClick={() => toggle(key)} className="flex h-10 w-8 flex-shrink-0 items-center justify-center rounded-sm hover:bg-accent" aria-label={area.name} aria-expanded={isOpen} data-testid="place-area-toggle">
              {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : <span className="w-8 flex-shrink-0" />}
          <button type="button" onClick={() => select(v)} className="flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-sm px-2 py-2 text-left text-sm hover:bg-accent" data-testid="place-area-select">
            <span className="block min-w-0 truncate font-semibold">{area.name}</span>
            <span className="flex flex-shrink-0 items-center gap-1.5">
              <span className="flex items-center gap-0.5 text-xs text-slate-400"><MapPin className="h-3 w-3" />{area.places.length}</span>
              <span className="text-xs text-slate-400">{area.count}</span>
              {value === v && <Check className="h-4 w-4 text-cyan-600" />}
            </span>
          </button>
        </div>
        {isOpen && area.places.map((pl) => renderPlace(pl, pl.spots, null, 16, false))}
      </div>
    );
  };

  const renderPlace = (place, spots, distance, indent, showArea) => {
    const multi = place.spots.length > 1;
    const isOpen = !!expanded[place.key] || (searching && multi);
    const placeSelected = value === placeFilterValue(place.key);
    const areaLine = showArea && place.baseName ? place.baseName : ""; // v7.067 - the name on the map under the settlement name
    return (
      <div key={place.key} style={indent ? { paddingLeft: indent } : undefined}>
        <div className="flex items-center">
          {multi ? (
            <button
              type="button"
              onClick={() => toggle(place.key)}
              className="flex h-10 w-8 flex-shrink-0 items-center justify-center rounded-sm hover:bg-accent"
              aria-label={place.name}
              aria-expanded={isOpen}
            >
              {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : (
            <span className="w-8 flex-shrink-0" />
          )}
          <button
            type="button"
            onClick={() => select(placeFilterValue(place.key))}
            className="flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-sm px-2 py-2 text-left text-sm hover:bg-accent"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{place.name}</span>
              {areaLine && <span className="block truncate text-xs font-normal text-slate-500" data-testid="place-area">{areaLine}</span>}
              {singleSpotName(place) && <span className="block truncate text-xs font-normal text-slate-400" data-testid="place-single-spot">{singleSpotName(place)}</span>}
            </span>
            <span className="flex flex-shrink-0 items-center gap-1.5">
              {distance != null && <span className="text-xs text-cyan-600" data-testid="place-distance">{fmtDistance(distance)}</span>}
              <span className="text-xs text-slate-400">{place.count}</span>
              {placeSelected && <Check className="h-4 w-4 text-cyan-600" />}
            </span>
          </button>
          {onRenamePlace && (
            <button
              type="button"
              onClick={() => setEditing(editing && editing.key === place.key ? null : { key: place.key, text: place.alias ? place.name : (place.areaName || place.name) })}
              className="flex h-10 w-9 flex-shrink-0 items-center justify-center rounded-sm text-slate-400 hover:bg-accent hover:text-slate-700"
              aria-label={t("stats.groupName")}
              title={t("stats.groupName")}
              data-testid="place-edit"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {editing && editing.key === place.key && (
          <div className="mb-1 ml-8 space-y-1 rounded-md border border-input p-2" data-testid="place-editor">
            <label className="block text-xs text-slate-500">{t("stats.groupName")}</label>
            <input
              type="text"
              value={editing.text}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              placeholder={t("stats.groupNamePh")}
              list="place-group-names"
              className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
              data-testid="place-editor-input"
              autoFocus
            />
            <datalist id="place-group-names">
              {(index.areas || []).map((a) => <option key={a.key} value={a.name} />)}
            </datalist>
            <div className="flex gap-2">
              <button type="button" className="h-9 flex-1 rounded-md bg-cyan-600 px-3 text-sm text-white" data-testid="place-editor-save"
                onClick={() => { onRenamePlace(place.key, editing.text); setEditing(null); }}>{t("stats.groupSave")}</button>
              {place.alias && (
                <button type="button" className="h-9 rounded-md border border-input px-3 text-sm" data-testid="place-editor-clear"
                  onClick={() => { onRenamePlace(place.key, ""); setEditing(null); }}>{t("cast.clear")}</button>
              )}
            </div>
          </div>
        )}
        {multi && isOpen && spots.map((spot) => {
          const v = spotFilterValue(place.key, spot.key);
          return (
            <button
              key={spot.key || "__unnamed"}
              type="button"
              onClick={() => select(v)}
              className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-sm py-1.5 pl-10 pr-2 text-left text-sm text-slate-600 hover:bg-accent"
            >
              <span className="truncate">{spot.name}</span>
              <span className="flex flex-shrink-0 items-center gap-1.5">
                <span className="text-xs text-slate-400">{spot.count}</span>
                {value === v && <Check className="h-4 w-4 text-cyan-600" />}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`flex w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left shadow-sm ${triggerClassName} ${className}`}
        >
          <span className={`truncate ${label ? "" : "text-muted-foreground"}`}>{label || placeholder}</span>
          <ChevronDown className="h-4 w-4 flex-shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(20rem,calc(100vw-2rem))] max-h-80 overflow-y-auto p-1"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="sticky top-0 z-10 flex items-center gap-1 bg-popover pb-1">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("stats.searchPlace")}
              className="h-9 w-full rounded-md border border-input bg-transparent pl-8 pr-2 text-sm"
              data-testid="place-search"
            />
          </div>
          <button
            type="button"
            onClick={toggleNear}
            aria-pressed={!!near}
            title={t("stats.nearMe")}
            aria-label={t("stats.nearMe")}
            className={`flex h-9 flex-shrink-0 items-center gap-1 rounded-md border px-2 text-xs ${near ? "border-cyan-500 bg-cyan-50 text-cyan-700 dark:bg-cyan-900/20 dark:text-cyan-300" : "border-input text-slate-600 dark:text-slate-300"}`}
            data-testid="place-near"
          >
            <LocateFixed className="h-4 w-4" />
            {nearState === "loading" ? "…" : t("stats.nearMe")}
          </button>
        </div>
        {nearState === "denied" && <p className="px-2 py-1 text-xs text-rose-500" data-testid="place-near-denied">{t("stats.nearDenied")}</p>}
        {!searching && !near && (
          <button
            type="button"
            onClick={() => select("")}
            className="flex w-full items-center justify-between rounded-sm px-2 py-2 text-sm hover:bg-accent min-h-[40px]"
          >
            <span>{allLabel}</span>
            {!value && <Check className="h-4 w-4 text-cyan-600" />}
          </button>
        )}
        {rows.length === 0 && areaRows.length === 0 && hits.length === 0 && (searching || near) && (
          <p className="px-2 py-3 text-sm text-slate-400" data-testid="place-empty">{near && !searching ? t("stats.nearNone") : t("stats.noMatch")}</p>
        )}
        {hits.length > 0 && (
          <div className="mb-1 rounded-md bg-slate-50 px-2 py-1.5 dark:bg-slate-800/40" data-testid="place-hits">
            <div className="text-xs font-medium text-slate-500">{t("stats.labelHits")}</div>
            {hits.map((h) => (
              <button key={h.placeKey || "__none"} type="button" onClick={() => select(h.placeKey ? placeFilterValue(h.placeKey) : NO_PLACE_FILTER)}
                className="flex min-h-[32px] w-full items-center justify-between gap-2 rounded-sm px-1 py-1 text-left text-sm hover:bg-accent" data-testid="place-hit">
                <span className="truncate">{h.name || t("stats.noPlace")}</span>
                <span className="flex-shrink-0 text-xs text-slate-500">{t("stats.hitsCount").replace("{n}", String(h.count))}</span>
              </button>
            ))}
          </div>
        )}
        {areaRows.map((area) => renderArea(area, false))}
        {flat
          ? rows.map(({ place, spots, distance }) => renderPlace(place, spots, distance, 0, true))
          : (index.items || index.places.map((place) => ({ type: "place", place }))).map((it) => (
            it.type === "area" ? renderArea(it.area, true) : renderPlace(it.place, it.place.spots, null, 0, true)
          ))}
        {index.unplacedCount > 0 && !searching && !near && (
          <button
            type="button"
            onClick={() => select(NO_PLACE_FILTER)}
            className="flex w-full items-center justify-between gap-2 rounded-sm py-2 pl-10 pr-2 text-left text-sm text-slate-600 hover:bg-accent min-h-[40px]"
            data-testid="place-none"
          >
            <span className="min-w-0">
              <span className="block truncate">{t("stats.noPlace")}</span>
              {index.unplacedFrom && (
                <span className="block truncate text-xs text-slate-400" data-testid="place-none-range">
                  {fmtDay(index.unplacedFrom)}{index.unplacedTo && index.unplacedTo !== index.unplacedFrom ? ` – ${fmtDay(index.unplacedTo)}` : ""}
                </span>
              )}
            </span>
            <span className="flex flex-shrink-0 items-center gap-1.5">
              <span className="text-xs text-slate-400">{index.unplacedCount}</span>
              {value === NO_PLACE_FILTER && <Check className="h-4 w-4 text-cyan-600" />}
            </span>
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
