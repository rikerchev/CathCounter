import React from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useLanguage } from "@/lib/i18n";
import { distanceMeters, formatMeters } from "@/lib/castPoint";

// Custom fish marker icon
const fishIcon = L.divIcon({
  className: "catch-map-marker",
  html: `<div style="font-size: 28px; transform: translateY(-4px);">📍</div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 32],
});

// v7.060 - the place where the bait landed (catch.cast_lat / cast_lng): an amber target
const castIcon = L.divIcon({
  className: "cast-target",
  html: '<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;border:3px solid #f59e0b;background:rgba(245,158,11,.25);box-shadow:0 1px 4px rgba(0,0,0,.5)"><div style="position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#f59e0b"></div></div>',
  iconSize: [0, 0],
  iconAnchor: [0, 0],
});

// frames the angler and the cast point together
function FitBoth({ a, b }) {
  const map = useMap();
  React.useEffect(() => {
    map.fitBounds(L.latLngBounds([a, b]), { padding: [30, 30], maxZoom: 18 });
  }, [map, a[0], a[1], b[0], b[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function CatchMap({ latitude, longitude, label, castLat, castLng }) {
  const { t } = useLanguage();
  if (latitude == null || longitude == null) return null;

  const lat = Number(latitude);
  const lng = Number(longitude);
  const hasCast = castLat != null && castLng != null && Number.isFinite(Number(castLat)) && Number.isFinite(Number(castLng));
  const cLat = hasCast ? Number(castLat) : null;
  const cLng = hasCast ? Number(castLng) : null;
  const away = hasCast ? formatMeters(distanceMeters({ lat, lng }, { lat: cLat, lng: cLng })) : "";

  return (
    <div className="rounded-2xl overflow-hidden border border-slate-100 shadow-sm" data-testid="catch-map" data-cast={hasCast ? `${cLat.toFixed(6)},${cLng.toFixed(6)}` : ""}>
      <MapContainer
        center={[lat, lng]}
        zoom={16}
        scrollWheelZoom={false}
        style={{ height: "220px", width: "100%" }}
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
        <Marker position={[lat, lng]} icon={fishIcon}>
          {label && <Popup>{label}</Popup>}
        </Marker>
        {hasCast && (
          <>
            <Polyline positions={[[lat, lng], [cLat, cLng]]} pathOptions={{ color: "#f59e0b", weight: 3, dashArray: "6 6" }} />
            <Marker position={[cLat, cLng]} icon={castIcon}>
              <Popup>{t("cast.target")}{away ? ` · ${away}` : ""}</Popup>
            </Marker>
            <FitBoth a={[lat, lng]} b={[cLat, cLng]} />
          </>
        )}
      </MapContainer>
      <div className="bg-slate-50 px-3 py-2 text-xs text-slate-500 font-mono">
        {lat.toFixed(6)}, {lng.toFixed(6)}
      </div>
      {hasCast && (
        <div className="bg-amber-50 px-3 py-2 text-xs text-amber-700 border-t border-amber-100" data-testid="catch-map-cast">
          {t("cast.target")}: <span className="font-mono">{cLat.toFixed(6)}, {cLng.toFixed(6)}</span>{away ? ` · ≈ ${away}` : ""}
        </div>
      )}
    </div>
  );
}
