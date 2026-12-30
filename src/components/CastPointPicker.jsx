import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useLanguage } from "@/lib/i18n";
import { OSM_LAYER } from "@/lib/mapLayers";
import { distanceMeters, nearestPoint, formatMeters } from "@/lib/castPoint";

// v7.060 - the map on which the place of the cast is marked: tap the map (or drag the target) to put it there.
//   angler  [{lat,lng}]  where the angler stood (blue dots, from the GPS of the catches)
//   value   {lat,lng}|null  the marked place;  onChange({lat,lng})
// A dashed line joins the target with the nearest place the angler stood on and says how far it is.
const targetIcon = () => L.divIcon({
  className: "cast-target",
  html: '<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;border:3px solid #f59e0b;background:rgba(245,158,11,.25);box-shadow:0 1px 4px rgba(0,0,0,.5)"><div style="position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#f59e0b"></div></div>',
  iconSize: [0, 0], iconAnchor: [0, 0],
});

export default function CastPointPicker({ angler = [], value = null, onChange, height = 260, testId = "cast-map" }) {
  const { t } = useLanguage();
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const fittedRef = useRef(false);
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    const el = elRef.current;
    if (!el) return undefined;
    const start = value ? [value.lat, value.lng] : angler[0] ? [angler[0].lat, angler[0].lng] : [42.7, 25.3];
    const map = L.map(el, { center: start, zoom: value || angler.length ? 17 : 7, maxZoom: 19, scrollWheelZoom: true,
      // a phone: one finger scrolls the dialog / page, two fingers move the map
      dragging: !L.Browser.mobile, attributionControl: true });
    L.tileLayer(OSM_LAYER.url, { attribution: OSM_LAYER.attribution, maxZoom: OSM_LAYER.maxZoom }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on("click", (e) => cb.current && cb.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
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
    for (const a of angler) L.circleMarker([a.lat, a.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#0891b2", fillOpacity: 1 }).bindTooltip(t("cast.you")).addTo(group);
    if (value) {
      const mk = L.marker([value.lat, value.lng], { icon: targetIcon(), draggable: true }).addTo(group);
      mk.on("dragend", () => { const p = mk.getLatLng(); cb.current && cb.current({ lat: p.lat, lng: p.lng }); });
      const from = nearestPoint(angler, value);
      if (from) {
        const d = distanceMeters(from, value);
        L.polyline([[from.lat, from.lng], [value.lat, value.lng]], { color: "#f59e0b", weight: 3, dashArray: "6 6" })
          .bindTooltip(formatMeters(d), { permanent: true, direction: "center", className: "cast-dist" }).addTo(group);
      }
    }
    if (!fittedRef.current && value && angler.length) {
      fittedRef.current = true;
      map.fitBounds(L.latLngBounds([[value.lat, value.lng], ...angler.map((a) => [a.lat, a.lng])]), { padding: [30, 30], maxZoom: 18 });
    }
  }, [angler, value, t]);

  const from = value ? nearestPoint(angler, value) : null;
  const away = from ? formatMeters(distanceMeters(from, value)) : "";
  return (
    <div className="space-y-1.5" data-testid={testId} data-cast={value ? `${value.lat.toFixed(6)},${value.lng.toFixed(6)}` : ""}>
      <div ref={elRef} style={{ height, width: "100%" }} className="rounded-xl overflow-hidden border border-slate-200 z-0" data-testid={`${testId}-canvas`} />
      <p className="text-xs text-slate-500" data-testid={`${testId}-info`}>
        {value ? (away ? t("cast.away").replace("{m}", away) : `${value.lat.toFixed(6)}, ${value.lng.toFixed(6)}`) : t("cast.hint")}
      </p>
    </div>
  );
}
