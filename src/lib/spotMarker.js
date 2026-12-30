import { ROD_COLORS, spotColorIndex, spotShape } from "@/lib/rodColors";

// v7.064 - the mark of a spot on a MAP: the same shape and colour the spot has during the session
// (circle 1, triangle 2, square 3, diamond 4, star 5) with its number inside. The place where the bait landed is the spot.
export function spotLook(spot) {
  const id = Math.max(1, Number(spot) || 1);
  return { id, shape: spotShape(id), color: ROD_COLORS[spotColorIndex({ id })].hex };
}

const POINTS = {
  triangle: "12,3 22,21 2,21",
  diamond: "12,2 22,12 12,22 2,12",
  star: "12,2.5 14.9,9 22,9.6 16.6,14.3 18.3,21.3 12,17.6 5.7,21.3 7.4,14.3 2,9.6 9.1,9",
};

/** the SVG (a string for a Leaflet divIcon) of the shape with the number of the spot inside it */
export function spotMarkerSvg(spot, size = 30) {
  const { id, shape, color } = spotLook(spot);
  const common = `fill="${color}" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"`;
  const body = shape === "square" ? `<rect x="4" y="4" width="16" height="16" rx="2" ${common}/>`
    : shape === "circle" ? `<circle cx="12" cy="12" r="9" ${common}/>`
    : `<polygon points="${POINTS[shape]}" ${common}/>`;
  const fs = shape === "star" || shape === "diamond" ? 8 : 10;
  const y = shape === "triangle" ? 17.2 : 15.4;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" data-spot="${id}" data-shape="${shape}" data-color="${color}" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.55))">${body}<text x="12" y="${y}" text-anchor="middle" font-size="${fs}" font-weight="700" font-family="sans-serif" fill="#fff">${id}</text></svg>`;
}

/** a Leaflet divIcon centred on the point */
export function spotDivIcon(L, spot, size = 30, className = "cast-target") {
  return L.divIcon({
    className,
    html: `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:${size}px;height:${size}px">${spotMarkerSvg(spot, size)}</div>`,
    iconSize: [0, 0], iconAnchor: [0, 0],
  });
}
