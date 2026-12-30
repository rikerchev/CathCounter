import React from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, CircleMarker, LayersControl, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useLanguage } from "@/lib/i18n";
import { distanceMeters, formatMeters } from "@/lib/castPoint";
import { mapLayers } from "@/lib/mapLayers";
import { spotLook, spotDivIcon } from "@/lib/spotMarker";

// Custom fish marker icon
const fishIcon = L.divIcon({
  className: "catch-map-marker",
  html: `<div style="font-size: 28px; transform: translateY(-4px);">📍</div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 32],
});

// v7.060 - the place where the bait landed (catch.cast_lat / cast_lng).
// v7.064 - it is the spot: marked with the shape, colour and number the spot has during the session (spotDivIcon).

// v7.062 - the place the angler marked as his own (more exact than the GPS): a cyan ring
const standIcon = L.divIcon({
  className: "stand-point",
  html: '<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:22px;height:22px;border-radius:50%;border:3px solid #0891b2;background:rgba(8,145,178,.25);box-shadow:0 1px 4px rgba(0,0,0,.5)"><div style="position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#0891b2"></div></div>',
  iconSize: [0, 0],
  iconAnchor: [0, 0],
});

const finite = (v) => v != null && v !== "" && Number.isFinite(Number(v));

// frames the angler and the cast point together
function FitBoth({ a, b }) {
  const map = useMap();
  React.useEffect(() => {
    map.fitBounds(L.latLngBounds([a, b]), { padding: [30, 30], maxZoom: 18 });
  }, [map, a[0], a[1], b[0], b[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function CatchMap({ latitude, longitude, label, castLat, castLng, standLat, standLng, rod }) {
  const { t } = useLanguage();
  const hasGps = finite(latitude) && finite(longitude);
  const hasStand = finite(standLat) && finite(standLng);
  if (!hasGps && !hasStand) return null;

  // the marked place (v7.062) is the place of the angler when there is one, otherwise the GPS of the catch
  const lat = hasStand ? Number(standLat) : Number(latitude);
  const lng = hasStand ? Number(standLng) : Number(longitude);
  const gpsOff = hasStand && hasGps ? formatMeters(distanceMeters({ lat: Number(latitude), lng: Number(longitude) }, { lat, lng })) : "";
  const hasCast = finite(castLat) && finite(castLng);
  const cLat = hasCast ? Number(castLat) : null;
  const cLng = hasCast ? Number(castLng) : null;
  const away = hasCast ? formatMeters(distanceMeters({ lat, lng }, { lat: cLat, lng: cLng })) : "";
  const layers = mapLayers();
  const look = spotLook(rod);

  return (
    <div className="rounded-2xl overflow-hidden border border-slate-100 shadow-sm" data-testid="catch-map" data-cast={hasCast ? `${cLat.toFixed(6)},${cLng.toFixed(6)}` : ""}>
      <MapContainer
        center={[lat, lng]}
        zoom={16}
        scrollWheelZoom={false}
        style={{ height: "220px", width: "100%" }}
      >
        {layers.length > 1 ? (
          <LayersControl position="topright">
            {layers.map((l, i) => (
              <LayersControl.BaseLayer key={l.id} checked={i === 0} name={t(l.labelKey)}>
                <TileLayer url={l.url} attribution={l.attribution} maxZoom={l.maxZoom} />
              </LayersControl.BaseLayer>
            ))}
          </LayersControl>
        ) : (
          <TileLayer url={layers[0].url} attribution={layers[0].attribution} maxZoom={layers[0].maxZoom} />
        )}
        {/* with a cast point the spot is marked there; without one the only place of the catch is marked with the spot */}
        <Marker position={[lat, lng]} icon={hasStand ? standIcon : hasCast ? fishIcon : spotDivIcon(L, rod, 30, "spot-marker")}>
          {label && <Popup>{label}</Popup>}
        </Marker>
        {hasStand && hasGps && (
          <CircleMarker center={[Number(latitude), Number(longitude)]} radius={5} pathOptions={{ color: "#fff", weight: 2, fillColor: "#64748b", fillOpacity: 1 }}>
            <Popup>GPS{gpsOff ? ` · ${gpsOff}` : ""}</Popup>
          </CircleMarker>
        )}
        {hasCast && (
          <>
            <Polyline positions={[[lat, lng], [cLat, cLng]]} pathOptions={{ color: look.color, weight: 3, dashArray: "6 6" }} />
            <Marker position={[cLat, cLng]} icon={spotDivIcon(L, rod, 30, "cast-target")}>
              <Popup>{t("cast.target")}{away ? ` · ${away}` : ""}</Popup>
            </Marker>
            <FitBoth a={[lat, lng]} b={[cLat, cLng]} />
          </>
        )}
      </MapContainer>
      <div className="bg-slate-50 px-3 py-2 text-xs text-slate-500 font-mono" data-testid="catch-map-origin" data-stand={hasStand ? "1" : ""}>
        {hasStand && <span className="font-sans text-cyan-700">{t("stand.mine")}: </span>}
        {lat.toFixed(6)}, {lng.toFixed(6)}
        {hasStand && gpsOff ? <span className="font-sans"> · {t("stand.gpsOff").replace("{m}", gpsOff)}</span> : null}
      </div>
      {hasCast && (
        <div className="bg-slate-50 px-3 py-2 text-xs border-t border-slate-100" style={{ color: look.color }} data-testid="catch-map-cast" data-spot={look.id} data-shape={look.shape}>
          <span className="font-semibold">{t("spot.spot")} {look.id} · {t("cast.target")}</span>: <span className="font-mono">{cLat.toFixed(6)}, {cLng.toFixed(6)}</span>{away ? ` · ≈ ${away}` : ""}
        </div>
      )}
    </div>
  );
}
