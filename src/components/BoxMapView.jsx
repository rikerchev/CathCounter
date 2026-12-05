import React, { useRef, useState } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import GeoBoxMap from "@/components/GeoBoxMap";
import { normLabel, DEFAULT_RATIO, isGeoMap } from "@/lib/boxMap";

// v6.001 — the interactive map of the boxes: the picture of the water with a round number on every box.
//
// Read-only use (reservation, live competition):
//   marks  - { [normLabel(label)]: { tone, bubble } }   tone: free | taken | mine | assigned | caught | empty | edit
//   selected / onPinClick(pin)                          a tapped box shows its `bubble` text above it
// Editing (BoxMapEditorDialog):
//   onMapClick(x, y)         a tap on the empty map
//   onPinMove(label, x, y)   a pin dragged to a new place
// The map can be enlarged (+ / −) and scrolled with a finger.
const ZOOMS = [1, 1.5, 2, 3, 4];

const TONES = {
  free: "bg-emerald-500 text-white",
  taken: "bg-slate-400 text-white",
  mine: "bg-cyan-600 text-white ring-4 ring-cyan-300/80 animate-pulse",
  assigned: "bg-cyan-600 text-white",
  caught: "bg-amber-500 text-white",
  empty: "bg-slate-300 text-slate-700",
  edit: "bg-sky-600 text-white",
};

// v6.002 — a map made on the real map (v2) is drawn by GeoBoxMap (OpenStreetMap); the older picture maps (v1)
// keep their own drawing below.
export default function BoxMapView(props) {
  if (isGeoMap(props.map)) {
    return (
      <GeoBoxMap
        className={props.className}
        pins={props.map.pins}
        marks={props.marks}
        selected={props.selected}
        fit
        onPinClick={props.onPinClick}
        height={props.height || "340px"}
      />
    );
  }
  return <ImageBoxMapView {...props} />;
}

function ImageBoxMapView({
  map, imageUrl, marks = {}, selected = "", onPinClick, onMapClick, onPinMove,
  ratio, className = "", maxHeight = "65vh", showZoom = true, children,
}) {
  const { t } = useLanguage();
  const [zoom, setZoom] = useState(1);
  const boxRef = useRef(null);
  const dragRef = useRef(null);
  const r = ratio || map?.ratio || DEFAULT_RATIO;
  const selKey = normLabel(selected);

  const toXY = (clientX, clientY) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return {
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
  };

  const onBackgroundClick = (e) => {
    if (!onMapClick) return;
    if (e.target.closest("[data-pin]")) return;
    const p = toXY(e.clientX, e.clientY);
    if (p) onMapClick(p.x, p.y);
  };

  const onPinPointerDown = (e, pin) => {
    if (!onPinMove) return;
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
    dragRef.current = { label: pin.label, sx: e.clientX, sy: e.clientY, moved: false };
  };
  const onPinPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    d.moved = true;
    const p = toXY(e.clientX, e.clientY);
    if (p) onPinMove(d.label, p.x, p.y);
  };
  const onPinPointerUp = () => {
    // a tap (no drag) is handled by the click event that follows
    setTimeout(() => { dragRef.current = null; }, 0);
  };

  const pinClick = (e, pin) => {
    e.stopPropagation();
    if (dragRef.current?.moved) return;
    if (onPinClick) onPinClick(pin);
  };

  return (
    <div className={className}>
      {showZoom && (
        <div className="flex items-center justify-end gap-1 mb-1.5">
          <Button type="button" variant="outline" size="sm" className="h-8 w-8 p-0" disabled={zoom <= ZOOMS[0]}
            onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])} aria-label={t("bm.zoomOut")} title={t("bm.zoomOut")}>
            <ZoomOut className="w-4 h-4" />
          </Button>
          <span className="text-xs text-slate-500 w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <Button type="button" variant="outline" size="sm" className="h-8 w-8 p-0" disabled={zoom >= ZOOMS[ZOOMS.length - 1]}
            onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])} aria-label={t("bm.zoomIn")} title={t("bm.zoomIn")}>
            <ZoomIn className="w-4 h-4" />
          </Button>
        </div>
      )}
      <div className="overflow-auto rounded-xl border border-slate-200 dark:border-border bg-slate-100 dark:bg-slate-900" style={{ maxHeight }}>
        <div
          ref={boxRef}
          data-testid="box-map"
          onClick={onBackgroundClick}
          className={`relative select-none ${onMapClick ? "cursor-crosshair" : ""}`}
          style={{ width: `${zoom * 100}%`, aspectRatio: String(r) }}
        >
          {imageUrl ? (
            <img src={imageUrl} alt="" draggable={false} className="absolute inset-0 w-full h-full object-fill pointer-events-none" />
          ) : (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage: "linear-gradient(135deg, rgba(14,165,233,.18), rgba(6,182,212,.30)), linear-gradient(rgba(100,116,139,.18) 1px, transparent 1px), linear-gradient(90deg, rgba(100,116,139,.18) 1px, transparent 1px)",
                backgroundSize: "100% 100%, 10% 10%, 10% 10%",
              }}
            />
          )}
          {(map?.pins || []).map((pin) => {
            const key = normLabel(pin.label);
            const mark = marks[key] || {};
            const isSel = selKey && key === selKey;
            const tone = TONES[mark.tone] || (onPinMove ? TONES.edit : TONES.empty);
            const alignRight = pin.x > 0.7;
            const alignLeft = pin.x < 0.3;
            return (
              <div
                key={key}
                className={`absolute ${isSel ? "z-30" : "z-10"}`}
                style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%`, transform: "translate(-50%, -50%)" }}
              >
                <button
                  type="button"
                  data-pin={pin.label}
                  onClick={(e) => pinClick(e, pin)}
                  onPointerDown={(e) => onPinPointerDown(e, pin)}
                  onPointerMove={onPinPointerMove}
                  onPointerUp={onPinPointerUp}
                  onPointerCancel={onPinPointerUp}
                  style={onPinMove ? { touchAction: "none" } : undefined}
                  aria-label={pin.label}
                  className={`flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-full text-[11px] font-bold leading-none shadow-md border-2 border-white dark:border-slate-800 ${tone} ${isSel ? "scale-125 ring-4 ring-amber-300" : ""}`}
                >
                  {pin.label}
                </button>
                {isSel && mark.bubble && (
                  <div
                    className={`absolute bottom-full mb-2 w-max max-w-[11rem] rounded-lg bg-slate-900/95 text-white text-xs px-2.5 py-1.5 shadow-lg pointer-events-none ${alignRight ? "right-0" : alignLeft ? "left-0" : "left-1/2 -translate-x-1/2"}`}
                  >
                    {mark.bubble}
                  </div>
                )}
              </div>
            );
          })}
          {children}
        </div>
      </div>
    </div>
  );
}
