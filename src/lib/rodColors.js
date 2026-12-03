// Rod card colors — shared by RodTimer and the competition panel (v3.158).
// v4.001 — `hex` for the shapes (SVG) of the spots.
// v4.005 — the `hex` colours are calm (muted), not bright: they dominate the competition screen.
export const ROD_COLORS = [
  { bar: "bg-blue-500", text: "text-blue-600", nameKey: "rod.colorBlue", hex: "#4f77ad" },
  { bar: "bg-rose-500", text: "text-rose-600", nameKey: "rod.colorRed", hex: "#b9524f" },
  { bar: "bg-emerald-500", text: "text-emerald-600", nameKey: "rod.colorGreen", hex: "#4a8a60" },
  { bar: "bg-amber-500", text: "text-amber-600", nameKey: "rod.colorOrange", hex: "#c27a2c" },
  { bar: "bg-violet-500", text: "text-violet-600", nameKey: "rod.colorPurple", hex: "#7b6aa8" },
  { bar: "bg-cyan-500", text: "text-cyan-600", nameKey: "rod.colorCyan", hex: "#3f8b97" },
];

// Same rule RodTimer uses: the angler's own pick, else by rod number.
export function rodColorIndex(rod) {
  return rod?.config?.rodColor ?? ((rod?.id || 1) - 1) % ROD_COLORS.length;
}

// v4.001 — the shape of a spot: 1 = circle, 2 = triangle, 3 = square.
// v5.001 — the normal session has up to 5 spots: 4 = diamond, 5 = star.
export const SPOT_SHAPES = ["circle", "triangle", "square", "diamond", "star"];
export function spotShape(spotId) {
  return SPOT_SHAPES[(((Number(spotId) || 1) - 1) % SPOT_SHAPES.length + SPOT_SHAPES.length) % SPOT_SHAPES.length];
}

// v4.005 — the default colours of the spots: green, orange, red, blue, then the rest.
// (Indexes into ROD_COLORS; the order of that list stays as it is, because the
// angler's own pick is stored as an index.) The angler's own pick still wins.
export const SPOT_COLOR_ORDER = [2, 3, 1, 0, 4, 5];
export function spotColorIndex(rod) {
  const own = rod?.config?.rodColor;
  if (own != null) return own;
  const n = Math.max(1, Number(rod?.id) || 1) - 1;
  return SPOT_COLOR_ORDER[n % SPOT_COLOR_ORDER.length];
}
