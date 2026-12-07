import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useLanguage } from "@/lib/i18n";
import { normLabel } from "@/lib/boxMap";
import { mapLayers } from "@/lib/mapLayers";

// v6.002 — the map of the boxes on a REAL map (OpenStreetMap; satellite / terrain only when a licensed source
// is configured, see src/lib/mapLayers.js). The attribution of the layer is always shown in the corner of the
// map, as the licence of the map data requires.
//
//   pins      [{ label, lat, lng }]
//   marks     { [normLabel(label)]: { tone, bubble } }     tone: free | taken | mine | assigned | caught | empty | edit
//   selected  the label of the pin that shows its `bubble` above it
//   view      { center: {lat,lng}, zoom }  where to start (when absent and fit is true, the pins are framed)
//   fit       frame all the pins when the map opens (read-only use)
//   flyTo     { lat, lng, zoom, key }  moves the map there when `key` changes
//   onPinClick(pin) / onMapClick(lat, lng) / onPinMove(label, lat, lng) / onViewChange({center, zoom})
const TONES = {
  free: ["#10b981", "#ffffff"],
  taken: ["#94a3b8", "#ffffff"],
  mine: ["#0891b2", "#ffffff"],
  assigned: ["#0891b2", "#ffffff"],
  caught: ["#f59e0b", "#ffffff"],
  empty: ["#cbd5e1", "#334155"],
  edit: ["#0284c7", "#ffffff"],
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function pinIcon(label, tone, selected) {
  const [bg, fg] = TONES[tone] || TONES.empty;
  const ring = tone === "mine" ? "box-shadow:0 0 0 4px rgba(103,232,249,.85),0 1px 4px rgba(0,0,0,.45);" : "box-shadow:0 1px 4px rgba(0,0,0,.5);";
  const sel = selected ? "transform:translate(-50%,-50%) scale(1.25);outline:3px solid #fcd34d;" : "transform:translate(-50%,-50%);";
  const html = `<div style="position:absolute;left:0;top:0;${sel}min-width:28px;height:28px;padding:0 6px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:14px;border:2px solid #fff;background:${bg};color:${fg};font:700 11px/1 system-ui,sans-serif;white-space:nowrap;${ring}">${esc(label)}</div>`;
  return L.divIcon({ className: "bm-geo-pin", html, iconSize: [0, 0], iconAnchor: [0, 0] });
}

export default function GeoBoxMap({
  pins = [], marks = {}, selected = "", view, fit = false, flyTo, editable = false,
  onPinClick, onMapClick, onPinMove, onViewChange, height = "340px", className = "",
}) {
  const { t } = useLanguage();
  const layers = useRef(mapLayers()).current;
  const [layerId, setLayerId] = useState(layers[0].id);
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const markersRef = useRef(new Map());
  const fittedRef = useRef(false);
  const cb = useRef({});
  cb.current = { onPinClick, onMapClick, onPinMove, onViewChange, editable };

  // the map itself
  useEffect(() => {
    const el = elRef.current;
    if (!el) return undefined;
    const startCenter = view?.center ? [view.center.lat, view.center.lng] : pins[0] ? [pins[0].lat, pins[0].lng] : [42.7, 25.3];
    const startZoom = view?.zoom || (pins.length ? 17 : 7);
    const map = L.map(el, { center: startCenter, zoom: startZoom, maxZoom: 22, scrollWheelZoom: editable,
      // v6.064 — a map that is only LOOKED at (not edited) must not catch the one-finger drag on a phone: that drag
      // scrolls the dialog / page. Two fingers (pinch) still zoom and move it.
      dragging: editable || !L.Browser.mobile, attributionControl: true });
    mapRef.current = map;
    map.on("click", (e) => {
      if (cb.current.editable && cb.current.onMapClick) cb.current.onMapClick(e.latlng.lat, e.latlng.lng);
    });
    map.on("moveend", () => {
      if (cb.current.onViewChange) {
        const c = map.getCenter();
        cb.current.onViewChange({ center: { lat: c.lat, lng: c.lng }, zoom: map.getZoom() });
      }
    });
    // the dialog / page may still be animating or hidden when the map is made
    const timers = [0, 250, 700].map((ms) => setTimeout(() => { if (mapRef.current) mapRef.current.invalidateSize(); }, ms));
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => { if (mapRef.current) mapRef.current.invalidateSize(); });
      ro.observe(el);
    }
    return () => {
      timers.forEach(clearTimeout);
      if (ro) ro.disconnect();
      markersRef.current.clear();
      tileRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // the map is created once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the base layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const def = layers.find((l) => l.id === layerId) || layers[0];
    if (tileRef.current) map.removeLayer(tileRef.current);
    tileRef.current = L.tileLayer(def.url, { attribution: def.attribution, maxZoom: def.maxZoom, maxNativeZoom: def.maxZoom }).addTo(map);
    // zooming past the last picture of a layer is allowed (maxNativeZoom: the pictures just get bigger)
  }, [layerId, layers]);

  // the pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const have = markersRef.current;
    const wanted = new Set();
    for (const pin of pins) {
      const key = normLabel(pin.label);
      wanted.add(key);
      const mark = marks[key] || {};
      const tone = mark.tone || (editable ? "edit" : "empty");
      const isSel = !!selected && normLabel(selected) === key;
      let m = have.get(key);
      if (!m) {
        m = L.marker([pin.lat, pin.lng], { icon: pinIcon(pin.label, tone, isSel), draggable: editable, keyboard: false });
        m.__sig = `${pin.label}|${tone}|${isSel}`;
        m.on("click", (e) => {
          const cur = m.__pin;
          if (cur && cb.current.onPinClick) cb.current.onPinClick(cur);
        });
        m.on("dragend", () => {
          const ll = m.getLatLng();
          const cur = m.__pin;
          if (cur && cb.current.onPinMove) cb.current.onPinMove(cur.label, ll.lat, ll.lng);
        });
        m.addTo(map);
        have.set(key, m);
      } else {
        const ll = m.getLatLng();
        if (Math.abs(ll.lat - pin.lat) > 1e-9 || Math.abs(ll.lng - pin.lng) > 1e-9) m.setLatLng([pin.lat, pin.lng]);
        const sig = `${pin.label}|${tone}|${isSel}`;
        if (m.__sig !== sig) {
          m.__sig = sig;
          m.setIcon(pinIcon(pin.label, tone, isSel));
        }
      }
      m.__pin = pin;
      m.setZIndexOffset(isSel ? 1000 : mark.tone === "mine" ? 500 : 0);
      if (isSel && mark.bubble) {
        if (m.getTooltip()) m.setTooltipContent(esc(mark.bubble));
        else m.bindTooltip(esc(mark.bubble), { permanent: true, direction: "top", offset: [0, -18], opacity: 0.95 });
        m.openTooltip();
      } else if (m.getTooltip()) {
        m.unbindTooltip();
      }
    }
    for (const [key, m] of [...have.entries()]) {
      if (!wanted.has(key)) {
        map.removeLayer(m);
        have.delete(key);
      }
    }
    // frame the pins the first time there are some (read-only use)
    if (fit && !fittedRef.current && pins.length > 0) {
      fittedRef.current = true;
      if (pins.length === 1) map.setView([pins[0].lat, pins[0].lng], 18);
      else map.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng])), { padding: [36, 36], maxZoom: 19 });
    }
  }, [pins, marks, selected, editable, fit]);

  // move the map (search result, my position, back to the water)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyTo || flyTo.key == null) return;
    map.setView([flyTo.lat, flyTo.lng], flyTo.zoom || 17);
  }, [flyTo?.key]);

  return (
    <div className={className}>
      {layers.length > 1 && (
        <div className="flex gap-1.5 mb-1.5">
          {layers.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLayerId(l.id)}
              className={`h-8 px-3 rounded-lg text-xs font-medium border ${layerId === l.id ? "bg-cyan-600 text-white border-cyan-600" : "bg-white text-slate-600 border-slate-200 dark:bg-card dark:text-foreground dark:border-border"}`}
            >
              {t(l.labelKey)}
            </button>
          ))}
        </div>
      )}
      {/* isolation: the panes of Leaflet have their own z-indexes, which must not climb over dialogs / sticky bars */}
      <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-border" style={{ isolation: "isolate" }}>
        <div ref={elRef} data-testid="geo-map" style={{ height, width: "100%" }} />
      </div>
    </div>
  );
}
