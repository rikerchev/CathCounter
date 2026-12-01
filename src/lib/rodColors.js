// Rod card colors — shared by RodTimer and the competition panel (v3.158).
// v4.001 — `hex` for the shapes (SVG) of the spots.
export const ROD_COLORS = [
  { bar: "bg-blue-500", text: "text-blue-600", nameKey: "rod.colorBlue", hex: "#3b82f6" },
  { bar: "bg-rose-500", text: "text-rose-600", nameKey: "rod.colorRed", hex: "#f43f5e" },
  { bar: "bg-emerald-500", text: "text-emerald-600", nameKey: "rod.colorGreen", hex: "#10b981" },
  { bar: "bg-amber-500", text: "text-amber-600", nameKey: "rod.colorOrange", hex: "#f59e0b" },
  { bar: "bg-violet-500", text: "text-violet-600", nameKey: "rod.colorPurple", hex: "#8b5cf6" },
  { bar: "bg-cyan-500", text: "text-cyan-600", nameKey: "rod.colorCyan", hex: "#06b6d4" },
];

// Same rule RodTimer uses: the angler's own pick, else by rod number.
export function rodColorIndex(rod) {
  return rod?.config?.rodColor ?? ((rod?.id || 1) - 1) % ROD_COLORS.length;
}

// v4.001 — the shape of a spot: 1 = circle, 2 = triangle, 3 = square.
export const SPOT_SHAPES = ["circle", "triangle", "square"];
export function spotShape(spotId) {
  return SPOT_SHAPES[(((Number(spotId) || 1) - 1) % SPOT_SHAPES.length + SPOT_SHAPES.length) % SPOT_SHAPES.length];
}
