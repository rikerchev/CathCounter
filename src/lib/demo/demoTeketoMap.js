// v6.115 — the map of the boxes of "Текето, Николово" that the demo uses: the REAL layout of the water body (2 sectors x 10 boxes: А-1 ... А-10 on the west bank,
// Б-11 ... Б-20 on the east bank, about 15 m between the boxes). The positions were taken from the map of the water body (zoom 18, centered on the GPS point of the water body).
// The demo keeps its OWN copy (frozen on purpose): it does not change when the real water body is edited later.
// To use the exact stored JSON instead, replace TEKETO_BOX_MAP with WaterBody.box_map (format: src/lib/boxMap.js) and keep TEKETO_SECTORS in step with its labels.
export const TEKETO_LAT = 43.849429;
export const TEKETO_LNG = 26.082124;

export const TEKETO_SECTORS = [
  { name: "А", boxes: Array.from({ length: 10 }, (_, i) => String(i + 1)) },
  { name: "Б", boxes: Array.from({ length: 10 }, (_, i) => String(i + 11)) },
];

export const TEKETO_BOX_MAP = {
  v: 2,
  center: { lat: TEKETO_LAT, lng: TEKETO_LNG },
  zoom: 18,
  pins: [
    { label: "А-1", lat: 43.850162, lng: 26.082429 },
    { label: "А-2", lat: 43.850088, lng: 26.082284 },
    { label: "А-3", lat: 43.849996, lng: 26.08214 },
    { label: "А-4", lat: 43.849868, lng: 26.081957 },
    { label: "А-5", lat: 43.849779, lng: 26.081812 },
    { label: "А-6", lat: 43.849698, lng: 26.081662 },
    { label: "А-7", lat: 43.849616, lng: 26.081512 },
    { label: "А-8", lat: 43.849535, lng: 26.081356 },
    { label: "А-9", lat: 43.849458, lng: 26.081212 },
    { label: "А-10", lat: 43.849365, lng: 26.081072 },
    { label: "Б-11", lat: 43.8494, lng: 26.083156 },
    { label: "Б-12", lat: 43.84933, lng: 26.082985 },
    { label: "Б-13", lat: 43.849249, lng: 26.082813 },
    { label: "Б-14", lat: 43.849175, lng: 26.082657 },
    { label: "Б-15", lat: 43.84909, lng: 26.082502 },
    { label: "Б-16", lat: 43.849005, lng: 26.082357 },
    { label: "Б-17", lat: 43.848924, lng: 26.082201 },
    { label: "Б-18", lat: 43.848843, lng: 26.082051 },
    { label: "Б-19", lat: 43.848792, lng: 26.081863 },
    { label: "Б-20", lat: 43.848738, lng: 26.081676 },
  ],
};
