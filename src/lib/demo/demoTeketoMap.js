// v6.114 — the map of the boxes of "Текето, Николово" that the demo uses: 2 sectors (А and Б) x 10 boxes on the two banks, labels "А-1" ... "Б-10".
// The demo keeps its OWN copy (frozen on purpose): it must not change when the real water body is edited later.
// To use the exact map of the real water body, replace TEKETO_BOX_MAP with the JSON of WaterBody.box_map (format: src/lib/boxMap.js, {"v":2,"center":..,"zoom":..,"pins":[{"label","lat","lng"}]})
// and keep TEKETO_SECTORS in step with its labels.
const NAME_A = "А";
const NAME_B = "Б";
const boxes = () => Array.from({ length: 10 }, (_, i) => String(i + 1));

export const TEKETO_SECTORS = [
  { name: NAME_A, boxes: boxes() },
  { name: NAME_B, boxes: boxes() },
];

// two straight rows of 10 boxes about 12 m apart, on the north bank (А) and the south bank (Б)
const LAT_A = 43.76935;
const LAT_B = 43.76855;
const LNG0 = 25.96040;
const STEP = 0.00015;

export const TEKETO_BOX_MAP = {
  v: 2,
  center: { lat: 43.76895, lng: LNG0 + STEP * 4.5 },
  zoom: 18,
  pins: [
    ...boxes().map((b, i) => ({ label: `${NAME_A}-${b}`, lat: LAT_A + (i % 2 ? 0.00001 : 0), lng: Math.round((LNG0 + STEP * i) * 1e6) / 1e6 })),
    ...boxes().map((b, i) => ({ label: `${NAME_B}-${b}`, lat: LAT_B - (i % 2 ? 0.00001 : 0), lng: Math.round((LNG0 + STEP * i) * 1e6) / 1e6 })),
  ],
};
