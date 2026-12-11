// v6.117 — the map of the boxes of "Текето, Николово" that the demo uses: the REAL layout of the water body (2 sectors x 10 boxes: А-1 ... А-10 on the north-west bank,
// Б-11 ... Б-20 on the south-east bank next to the spillway, about 28 m between the boxes). The positions were measured from the picture of the real map of the boxes
// (zoom 17) and tied to the OpenStreetMap layer by matching the picture with a render of the same layer, so the boxes sit on the banks, not in the water.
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
  center: { lat: 43.849657, lng: 26.083735 },
  zoom: 17,
  pins: [
    { label: "А-1", lat: 43.851104, lng: 26.084395 },
    { label: "А-2", lat: 43.850919, lng: 26.084105 },
    { label: "А-3", lat: 43.850733, lng: 26.083815 },
    { label: "А-4", lat: 43.850478, lng: 26.083451 },
    { label: "А-5", lat: 43.8503, lng: 26.083161 },
    { label: "А-6", lat: 43.850137, lng: 26.08286 },
    { label: "А-7", lat: 43.849975, lng: 26.08256 },
    { label: "А-8", lat: 43.849812, lng: 26.082249 },
    { label: "А-9", lat: 43.849657, lng: 26.081959 },
    { label: "А-10", lat: 43.849472, lng: 26.081648 },
    { label: "Б-11", lat: 43.849541, lng: 26.085822 },
    { label: "Б-12", lat: 43.849402, lng: 26.085478 },
    { label: "Б-13", lat: 43.84924, lng: 26.085135 },
    { label: "Б-14", lat: 43.849093, lng: 26.084824 },
    { label: "Б-15", lat: 43.848922, lng: 26.084513 },
    { label: "Б-16", lat: 43.848752, lng: 26.084223 },
    { label: "Б-17", lat: 43.84859, lng: 26.083912 },
    { label: "Б-18", lat: 43.848427, lng: 26.083612 },
    { label: "Б-19", lat: 43.848327, lng: 26.083236 },
    { label: "Б-20", lat: 43.848211, lng: 26.08286 },
  ],
};
