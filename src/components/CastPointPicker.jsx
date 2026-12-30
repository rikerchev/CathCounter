import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Button } from "@/components/ui/button";
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Crosshair } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { mapLayers } from "@/lib/mapLayers";
import { distanceMeters, nearestPoint, formatMeters, moveMeters } from "@/lib/castPoint";
import { spotLook, spotDivIcon } from "@/lib/spotMarker";

// v7.060 - the map on which the place of the cast is marked: tap the map (or drag the target) to put it there.
// v7.062 - and the place where the angler stands: the GPS is often 5-10 m off, so the angler marks it by hand.
//   gps     [{lat,lng}]  the GPS of the catches (grey dots)
//   stand   {lat,lng}|null  the place marked as "where I stand" (cyan ring);  onStand(p|null)
//   cast    {lat,lng}|null  the place where the bait landed (the spot: its shape, colour and number);   onCast(p|null)
// Two modes choose what a tap puts on the map; the arrows move the chosen point by 1 m; "на GPS" starts from the GPS.
// A dashed line joins the angler (the marked place, else the nearest GPS point) with the target and says how far it is.
const ring = (color, size, fill) => L.divIcon({
  className: "cast-target",
  html: `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:${size}px;height:${size}px;border-radius:50%;border:3px solid ${color};background:${fill};box-shadow:0 1px 4px rgba(0,0,0,.5)"><div style="position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:${color}"></div></div>`,
  iconSize: [0, 0], iconAnchor: [0, 0],
});
// v7.064 - the cast point is the spot: its shape, colour and number are the same as during the session
const standIcon = () => ring("#0891b2", 22, "rgba(8,145,178,.25)");

export default function CastPointPicker({ gps = [], stand = null, cast = null, onStand, onCast, spot = 1, height = 280, testId = "cast-map" }) {
  const { t } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const modeRef = useRef("stand");
  const cbs = useRef({});
  cbs.current = { onStand, onCast };
  // what a tap puts on the map: the place where I stand first, then the place of the cast
  const [mode, setMode] = useState(stand && !cast ? "cast" : "stand");
  modeRef.current = mode;
  const layers = useRef(mapLayers()).current;
  const look = spotLook(spot);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return undefined;
    const first = stand || gps[0] || cast;
    const map = L.map(el, { center: first ? [first.lat, first.lng] : [42.7, 25.3], zoom: first ? 18 : 7, maxZoom: 22, scrollWheelZoom: true,
      // a phone: one finger scrolls the dialog / page, two fingers move the map
      dragging: !L.Browser.mobile, attributionControl: true });
    const base = {};
    layers.forEach((l, i) => {
      // the tiles of a layer are magnified beyond its own native zoom, so the marking stays possible at the finest zoom
      const tl = L.tileLayer(l.url, { attribution: l.attribution, maxNativeZoom: l.maxZoom, maxZoom: 22 });
      base[t(l.labelKey)] = tl;
      if (i === 0) tl.addTo(map);
    });
    if (layers.length > 1) L.control.layers(base, null, { position: "topright" }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on("click", (e) => {
      const p = { lat: e.latlng.lat, lng: e.latlng.lng };
      const f = modeRef.current === "stand" ? cbs.current.onStand : cbs.current.onCast;
      if (f) f(p);
    });
    mapRef.current = map;
    // opened with something already marked: frame the GPS and the marks together (never later, so the map does not jump under the finger)
    const known = [...gps, stand, cast].filter(Boolean);
    if ((stand || cast) && known.length > 1) map.fitBounds(L.latLngBounds(known.map((a) => [a.lat, a.lng])), { padding: [30, 30], maxZoom: 20 });
    const timers = [0, 250, 700].map((ms) => setTimeout(() => { if (mapRef.current) mapRef.current.invalidateSize(); }, ms));
    let ro = null;
    if (typeof ResizeObserver !== "undefined") { ro = new ResizeObserver(() => { if (mapRef.current) mapRef.current.invalidateSize(); }); ro.observe(el); }
    return () => { timers.forEach(clearTimeout); if (ro) ro.disconnect(); map.remove(); mapRef.current = null; layerRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the markers follow the data
  useEffect(() => {
    const map = mapRef.current, group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    for (const a of gps) L.circleMarker([a.lat, a.lng], { radius: 6, color: "#fff", weight: 2, fillColor: "#64748b", fillOpacity: 1 }).bindTooltip("GPS").addTo(group);
    if (stand) {
      const mk = L.marker([stand.lat, stand.lng], { icon: standIcon(), draggable: true }).bindTooltip(t("stand.you")).addTo(group);
      mk.on("dragend", () => { const p = mk.getLatLng(); cbs.current.onStand && cbs.current.onStand({ lat: p.lat, lng: p.lng }); });
    }
    if (cast) {
      const mk = L.marker([cast.lat, cast.lng], { icon: spotDivIcon(L, spot, 32, "cast-target"), draggable: true }).bindTooltip(`${t("spot.spot")} ${look.id}`).addTo(group);
      mk.on("dragend", () => { const p = mk.getLatLng(); cbs.current.onCast && cbs.current.onCast({ lat: p.lat, lng: p.lng }); });
      const from = stand || nearestPoint(gps, cast);
      if (from) {
        L.polyline([[from.lat, from.lng], [cast.lat, cast.lng]], { color: look.color, weight: 3, dashArray: "6 6" })
          .bindTooltip(formatMeters(distanceMeters(from, cast)), { permanent: true, direction: "center", className: "cast-dist" }).addTo(group);
      }
    }
  }, [gps, stand, cast, spot, t]);

  const active = mode === "stand" ? stand : cast;
  const setActive = mode === "stand" ? onStand : onCast;
  const nudge = (n, e) => { if (active && setActive) setActive(moveMeters(active, n, e)); };
  const gpsFrom = gps[0] || null;
  const standOff = stand && gpsFrom ? formatMeters(distanceMeters(nearestPoint(gps, stand), stand)) : "";
  const from = cast ? stand || nearestPoint(gps, cast) : null;
  const away = from ? formatMeters(distanceMeters(from, cast)) : "";
  const modeBtn = (m, label, color, hex) => (
    <button type="button" onClick={() => setMode(m)} data-testid={`${testId}-mode-${m}`} aria-pressed={mode === m}
      style={mode === m && hex ? { backgroundColor: hex } : undefined}
      className={`flex-1 h-9 min-h-[40px] rounded-lg border text-xs font-medium px-2 ${mode === m ? `${color} text-white border-transparent` : "bg-white dark:bg-card text-slate-600 dark:text-foreground border-slate-200 dark:border-border"}`}>
      {label}
    </button>
  );
  return (
    <div className="space-y-1.5" data-testid={testId}
      data-spot={look.id} data-shape={look.shape} data-cast={cast ? `${cast.lat.toFixed(6)},${cast.lng.toFixed(6)}` : ""} data-stand={stand ? `${stand.lat.toFixed(6)},${stand.lng.toFixed(6)}` : ""} data-mode={mode}>
      <div className="flex gap-2">
        {modeBtn("stand", t("stand.modeStand"), "bg-cyan-600")}
        {modeBtn("cast", t("stand.modeCast"), "", look.color)}
      </div>
      <div ref={elRef} style={{ height, width: "100%" }} className="rounded-xl overflow-hidden border border-slate-200 z-0" data-testid={`${testId}-canvas`} />
      <div className="flex flex-wrap items-center gap-1.5" data-testid={`${testId}-tools`}>
        <span className="text-xs text-slate-500 mr-1">{t("stand.nudge")}</span>
        {[["n", ArrowUp, 1, 0], ["s", ArrowDown, -1, 0], ["w", ArrowLeft, 0, -1], ["e", ArrowRight, 0, 1]].map(([k, Icon, n, e]) => (
          <Button key={k} type="button" variant="outline" disabled={!active} className="h-9 w-9 min-h-[40px] min-w-[40px] p-0" onClick={() => nudge(n, e)} data-testid={`${testId}-nudge-${k}`} aria-label={`${k} 1 m`}>
            <Icon className="w-4 h-4" />
          </Button>
        ))}
        {mode === "stand" && gpsFrom && (
          <Button type="button" variant="outline" className="h-9 min-h-[40px] px-3 text-xs" onClick={() => onStand && onStand({ lat: gpsFrom.lat, lng: gpsFrom.lng })} data-testid={`${testId}-from-gps`}>
            <Crosshair className="w-3.5 h-3.5 mr-1" /> {t("stand.fromGps")}
          </Button>
        )}
      </div>
      <p className="text-xs text-slate-500" data-testid={`${testId}-info`}>
        {stand ? `${t("stand.mine")}: ${stand.lat.toFixed(6)}, ${stand.lng.toFixed(6)}${standOff ? ` · ${t("stand.gpsOff").replace("{m}", standOff)}` : ""}` : t(gps.length ? "stand.hintGps" : "stand.hintNoGps")}
        {cast ? ` · ${away ? t("cast.away").replace("{m}", away) : `${t("cast.target")}: ${cast.lat.toFixed(6)}, ${cast.lng.toFixed(6)}`}` : ""}
      </p>
    </div>
  );
}
