// v4.035 — the demo account's content. Nothing here is real account data: the
// 19 catch photos are the owner's own pictures (public/demo/photos), their dates
// and times come from the photo file names; weights, tackle and weather are made
// up. Built once per page load and shared by the in-memory "server"
// (demoServer.js) and the in-memory local database (memoryIdb.js).
// The tackle lists (groundbait, bait, hooks, feeders) are the owner's real inventory.
import { getDemoRole } from "./demoMode";

export const DEMO_USER_ID = "demo-user";
export const DEMO_EMAIL = "demo@catchcount.app";

// Places (coordinates are approximate village centres).
export const PLACES = {
  pisanets: {
    key: "pisanets", name: "Писанец", location: "Рибарник Писанец", lat: 43.6667, lng: 26.1833,
    region: "Русе", phone: "+359 888 100 101",
  },
  nikolovo: {
    key: "nikolovo", name: "Николово", location: "Язовир Николово", lat: 43.7690, lng: 25.9610,
    region: "Русе", phone: "+359 888 100 102",
  },
  kostandenets: {
    key: "kostandenets", name: "Костанденец", location: "Язовир Костанденец", lat: 43.6020, lng: 26.3300,
    region: "Разград", phone: "+359 888 100 103",
  },
};

// One entry per photo (catch-01.jpg ... catch-19.jpg), in the order of the
// file names' timestamps. t = local time written in the file name; the UTC
// offset is +03:00 in summer time, +02:00 from 25.10.
const PHOTO_CATCHES = [
  { t: "2026-11-21T16:27:55+02:00", place: "pisanets", species: "Шаран", w: 2.1, rod: 2 },
  { t: "2026-11-21T15:49:50+02:00", place: "pisanets", species: "Шаран", w: 1.6, rod: 1 },
  { t: "2026-11-21T16:10:46+02:00", place: "pisanets", species: "Шаран", w: 1.2, rod: 3 },
  { t: "2026-11-21T15:24:04+02:00", place: "pisanets", species: "Шаран", w: 2.4, rod: 2 },
  { t: "2026-11-13T14:42:15+02:00", place: "nikolovo", species: "Каракуда", w: 0.5, rod: 1 },
  { t: "2026-11-13T10:11:06+02:00", place: "nikolovo", species: "Шаран", w: 3.2, rod: 3 },
  { t: "2026-11-08T15:14:58+02:00", place: "kostandenets", species: "Каракуда", w: 0.6, rod: 2 },
  { t: "2026-10-25T15:17:51+02:00", place: "kostandenets", species: "Каракуда", w: 0.7, rod: 1 },
  { t: "2026-10-17T17:33:25+03:00", place: "pisanets", species: "Шаран", w: 1.4, rod: 2 },
  { t: "2026-10-17T13:23:03+03:00", place: "pisanets", species: "Шаран", w: 2.8, rod: 1 },
  { t: "2026-10-17T12:09:52+03:00", place: "pisanets", species: "Шаран", w: 1.1, rod: 3 },
  { t: "2026-10-17T12:28:04+03:00", place: "pisanets", species: "Шаран", w: 1.9, rod: 2 },
  { t: "2026-10-04T13:36:23+03:00", place: "nikolovo", species: "Шаран", w: 3.6, rod: 1 },
  { t: "2026-10-04T16:10:35+03:00", place: "nikolovo", species: "Шаран", w: 2.0, rod: 2 },
  { t: "2026-10-04T16:56:56+03:00", place: "nikolovo", species: "Шаран", w: 1.7, rod: 3 },
  { t: "2026-10-04T12:06:21+03:00", place: "nikolovo", species: "Шаран", w: 2.6, rod: 2 },
  { t: "2026-10-04T12:58:51+03:00", place: "nikolovo", species: "Шаран", w: 3.0, rod: 1 },
  { t: "2026-09-27T14:12:40+03:00", place: "kostandenets", species: "Шаран", w: 2.3, rod: 2 },
  { t: "2026-09-27T10:18:57+03:00", place: "kostandenets", species: "Шаран", w: 1.8, rod: 1 },
].map((c, i) => ({ ...c, photo: `/demo/photos/catch-${String(i + 1).padStart(2, "0")}.jpg` }));

// A few more catches without a picture, so statistics and sessions look alive.
const EXTRA_CATCHES = [
  { t: "2026-11-28T09:40:00+02:00", place: "pisanets", species: "Платика", w: 0.9, rod: 1 },
  { t: "2026-11-28T10:25:00+02:00", place: "pisanets", species: "Шаран", w: 1.5, rod: 2 },
  { t: "2026-11-28T11:05:00+02:00", place: "pisanets", species: "Каракуда", w: 0.4, rod: 3 },
  { t: "2026-11-13T11:30:00+02:00", place: "nikolovo", species: "Амур", w: 4.1, rod: 2 },
  { t: "2026-10-25T14:05:00+02:00", place: "kostandenets", species: "Платика", w: 0.8, rod: 3 },
  { t: "2026-10-17T14:10:00+03:00", place: "pisanets", species: "Каракуда", w: 0.5, rod: 3 },
  { t: "2026-10-04T14:20:00+03:00", place: "nikolovo", species: "Каракуда", w: 0.6, rod: 3 },
  { t: "2026-09-27T11:45:00+03:00", place: "kostandenets", species: "Платика", w: 1.0, rod: 3 },
  { t: "2026-09-12T08:15:00+03:00", place: "pisanets", species: "Шаран", w: 2.2, rod: 1 },
  { t: "2026-09-12T09:30:00+03:00", place: "pisanets", species: "Шаран", w: 1.3, rod: 2 },
  { t: "2026-09-12T10:50:00+03:00", place: "pisanets", species: "Амур", w: 3.4, rod: 1 },
  { t: "2026-08-23T07:50:00+03:00", place: "nikolovo", species: "Шаран", w: 4.5, rod: 2 },
  { t: "2026-08-23T09:15:00+03:00", place: "nikolovo", species: "Шаран", w: 2.9, rod: 1 },
  { t: "2026-08-09T06:40:00+03:00", place: "kostandenets", species: "Каракуда", w: 0.5, rod: 3 },
  { t: "2026-08-09T08:05:00+03:00", place: "kostandenets", species: "Шаран", w: 3.3, rod: 1 },
];

// The owner's real tackle lists (Bait entity, "Инвентар"): groundbait, bait,
// hooks and feeders. Each demo rod draws from its own handful of them.
const GROUNDBAITS = [
  "SMAX Fish & Betain", "RMF ALLROUND PELLETS 2MM MIX", "MF 2mm fish bomb", "TF Krill", "Miterson Halibut 2+4mm",
  "TF 4mm orange+chocolate", "Miterson Green", "RMF PrimeMIX Groundbait Brown", "RMF ALLROUND PELLETS 2&4MM",
  "VTBFishing Pro Win, 2/3mm Ефективен", "VTBFishing Pro Win, 2mm Черно и червено на Халибут", "MF Fish bomb",
  "VTBFishing Exploziv Green", "VTBFishing Premium Dominant White", "RMF PrimeMIX Groundbait White",
];
const BAIT_ITEMS = [
  "Уафтъри VTBFishing Critic Green Seaweed 6/8 mm", "Garlic & Krill 8x10mm", "Spicy Fish 7mm", "Spicy Fish 8x10mm",
  "PopUP 10mm Corn", "PopUP 10mm mango", "Плуващи пелети за стръв СРК Фидер, 6mm Calamar & Frankfurter",
  "Papaya & Mango 8x10mm", "Wafters VTBFishing Fifty-Fifty, 5/7/9mm Scopex Оранжево", "Mini Wafters Люта Риба 6x4mm",
  "Уафтър RIBOLEND Wafter Dumb. 5x8mm Sweet Corn", "Уафтъри RMF WAFTERS HONEY-POP 6mm", "Mini Wafters Манго 6x4mm",
  "Sweet Corn 7mm",
];
const HOOKS = ["QM1 10 Guru", "QM1 18 Guru", "QM1 12 Guru", "QM1 16 Guru", "Kamasan T360 14", "QM1 14 Guru"];
const FEEDERS = [
  "PRESTON ICS In-Line Dura Flat Method - L 30gr.", "PRESTON ICS In-Line Dura Flat Method - L 60gr.",
  "PRESTON ICS In-Line Dura Flat Method - M 60gr.", "PRESTON ICS In-Line Dura Flat Method - S 30gr.",
  "PRESTON ICS In-Line Dura Flat Method - M 75gr.", "PRESTON ICS In-Line Dura Flat Method - XL 30gr.",
  "PRESTON ICS In-Line Dura Flat Method - L 75gr.", "PRESTON ICS In-Line Dura Flat Method - XL 60gr.",
  "NUFISH Silo Feeder - M 45gr.", "PRESTON ICS In-Line Dura Flat Method - XL 80gr.", "NUFISH Silo Feeder - L 30gr.",
  "NUFISH Silo Feeder - L 60gr.", "PRESTON ICS In-Line Dura Flat Method - S 45gr.",
];

// Per rod: indexes into the lists above (picked per catch, so the statistics
// by bait / groundbait / feeder are not all one value).
const RODS = [
  { n: 1, baits: [13, 4, 12], hooks: [5, 2], feeders: [1, 8, 4], ground: [7, 12, 0, 3], distance: "40 м" },
  { n: 2, baits: [4, 11, 8, 6], hooks: [2, 0], feeders: [10, 11, 2], ground: [12, 14, 9, 5], distance: "55 м" },
  { n: 3, baits: [12, 9, 2, 13], hooks: [3, 4], feeders: [3, 5, 12], ground: [11, 1, 13, 6], distance: "30 м" },
];
const CLOUDS = ["clear", "partly_cloudy", "cloudy", "overcast"];

function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function pick(idx, list, r) {
  return list[idx[Math.floor(r() * idx.length)]];
}

function iso(t) {
  return new Date(t).toISOString();
}

function weatherFor(date, r) {
  const month = date.getUTCMonth(); // 0-11
  const base = [2, 4, 9, 14, 19, 24, 27, 27, 22, 16, 9, 4][month];
  const temp = Math.round((base + (r() * 6 - 3)) * 10) / 10;
  return {
    air_temperature: temp,
    cloudiness: CLOUDS[Math.floor(r() * 4)],
    wind_speed: Math.round((1 + r() * 7) * 10) / 10,
    wind_direction: Math.round(r() * 359),
    air_pressure: Math.round(1008 + r() * 18),
    pressure_trend: Math.round((r() * 6 - 3) * 10) / 10,
    water_temperature: Math.round((base - 2 + r() * 2) * 10) / 10,
  };
}

function buildCatches() {
  const r = rng(42);
  const all = [...PHOTO_CATCHES, ...EXTRA_CATCHES].sort((a, b) => new Date(a.t) - new Date(b.t));
  return all.map((c, i) => {
    const place = PLACES[c.place];
    const rod = RODS[(c.rod || 1) - 1];
    const when = iso(c.t);
    const dateObj = new Date(when);
    return {
      id: `demo_c_${String(i + 1).padStart(3, "0")}`,
      rod: rod.n,
      bait: pick(rod.baits, BAIT_ITEMS, r),
      hook_size: pick(rod.hooks, HOOKS, r),
      feeder: pick(rod.ground, GROUNDBAITS, r),
      feeder2: r() > 0.5 ? pick(rod.ground, GROUNDBAITS, r) : undefined,
      feeder_basket: pick(rod.feeders, FEEDERS, r),
      distance: rod.distance,
      location: place.location,
      latitude: Math.round((place.lat + (r() - 0.5) * 0.002) * 1e6) / 1e6,
      longitude: Math.round((place.lng + (r() - 0.5) * 0.002) * 1e6) / 1e6,
      water_name: place.name,
      duration: Math.round(600 + r() * 3000),
      weight: c.w,
      species: c.species,
      photo_url: c.photo || undefined,
      ...weatherFor(dateObj, r),
      notes: "",
      date: when,
      created_date: when,
      updated_date: when,
      created_by_id: DEMO_USER_ID,
      created_by: DEMO_EMAIL,
      _synced: true,
    };
  });
}

// A "Старт" press per catch plus a few that landed nothing, tagged with the
// start of their live session (the earliest catch of that day and place).
function buildCasts(catches) {
  const r = rng(7);
  const casts = [];
  let n = 0;
  const byDay = new Map();
  for (const c of catches) {
    const key = `${c.date.slice(0, 10)}|${c.water_name}`;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(c);
  }
  for (const list of byDay.values()) {
    const first = new Date(list[0].date).getTime();
    const sessionStart = new Date(first - 25 * 60000).toISOString();
    for (const c of list) {
      const t = new Date(c.date).getTime();
      for (let k = 0; k < 2; k++) {
        casts.push({
          id: `demo_cast_${++n}`,
          rod: c.rod,
          date: new Date(t - (k + 1) * (8 + Math.floor(r() * 20)) * 60000).toISOString(),
          session_start: sessionStart,
          created_by_id: DEMO_USER_ID,
          _synced: true,
        });
      }
      casts.push({
        id: `demo_cast_${++n}`, rod: c.rod, date: c.date, session_start: sessionStart,
        created_by_id: DEMO_USER_ID, _synced: true,
      });
    }
  }
  return casts;
}

// Tackle lists shown in the log-catch selectors and "Инвентар" (Bait entity) ...
const BAITS = [
  ...GROUNDBAITS.map((n) => [n, "groundbait"]),
  ...BAIT_ITEMS.map((n) => [n, "bait"]),
  ...HOOKS.map((n) => [n, "hook"]),
  ...FEEDERS.map((n) => [n, "feeder"]),
];

// ... and a part of them as stock with quantities (UserInventory entity).
const brandOf = (name) => name.split(/[\s,]/)[0];
const INVENTORY = [
  ...GROUNDBAITS.slice(0, 8).map((n, i) => ({ item_name: n, category: "groundbait", brand: brandOf(n), quantity: [1, 2, 0.8, 1.5][i % 4], unit: "kg" })),
  ...BAIT_ITEMS.slice(0, 7).map((n, i) => ({ item_name: n, category: "bait", brand: brandOf(n), quantity: [1, 2, 3][i % 3], unit: "pcs" })),
  ...HOOKS.map((n, i) => ({ item_name: n, category: "hook", brand: brandOf(n), quantity: [10, 20, 15][i % 3], unit: "pcs" })),
  ...FEEDERS.slice(0, 6).map((n) => ({ item_name: n, category: "feeder", brand: brandOf(n), quantity: 2, unit: "pcs" })),
];

function buildWaterBodies() {
  return Object.values(PLACES).map((p, i) => ({
    id: `demo_wb_${i + 1}`,
    name: p.location,
    owner_name: "Демо собственик",
    contact_phone: p.phone,
    location: `${p.name}, ${p.region}`,
    country: "BG",
    region: p.region,
    latitude: p.lat,
    longitude: p.lng,
    usage_conditions: "Примерни условия: риболов със спортен билет, до 3 въдици.",
    fish_population: "Шаран, каракуда, амур, платика",
    fee_per_person: 10,
    status: "approved",
    working_hours: "Денонощно",
    created_date: "2026-08-01T08:00:00.000Z",
    updated_date: "2026-08-01T08:00:00.000Z",
    created_by_id: "demo-owner",
  }));
}

let cache = null;

export function getDemoSeed() {
  if (cache) return cache;
  const catches = buildCatches();
  const now = new Date().toISOString();
  const role = getDemoRole();
  const user = {
    id: DEMO_USER_ID,
    email: DEMO_EMAIL,
    full_name: "Демо Риболов",
    role,
    roles: [role],
    phone: "+359 888 000 000",
    country: "BG",
    language: "bg",
    terms_accepted_at: "2026-08-01T08:00:00.000Z",
    premium_until: new Date(Date.now() + 365 * 86400000).toISOString(),
    menu_group_id: null,
    created_date: "2026-08-01T08:00:00.000Z",
    updated_date: now,
  };
  cache = {
    user,
    catches,
    casts: buildCasts(catches),
    baits: BAITS.map(([name, category], i) => ({
      id: `demo_bait_${i + 1}`, name, category, created_by_id: DEMO_USER_ID,
      created_date: "2026-08-01T08:00:00.000Z", updated_date: "2026-08-01T08:00:00.000Z", _synced: true,
    })),
    inventory: INVENTORY.map((it, i) => ({
      id: `demo_inv_${i + 1}`, ...it, created_by_id: DEMO_USER_ID,
      created_date: "2026-08-01T08:00:00.000Z", updated_date: "2026-08-01T08:00:00.000Z",
    })),
    waterBodies: buildWaterBodies(),
  };
  return cache;
}
