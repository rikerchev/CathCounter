// v4.035 — the demo account's content. Nothing here is real account data: the
// 19 catch photos are the owner's own pictures (public/demo/photos); weights and
// weather are made up, the tackle lists are the owner's real inventory. Built once per page load and shared by the in-memory "server"
// (demoServer.js) and the in-memory local database (memoryIdb.js).
// The tackle lists (groundbait, bait, hooks, feeders) are the owner's real inventory.

import { buildDemoCompetitions } from "./demoCompetitions";
import { TEKETO_LAT, TEKETO_LNG } from "./demoTeketoMap";

export const DEMO_USER_ID = "demo-user";
export const DEMO_EMAIL = "demo@catchcount.app";

// Places (coordinates are approximate village centres).
export const PLACES = {
  pisanets: {
    key: "pisanets", name: "Писанец", location: "Рибарник Писанец", lat: 43.6667, lng: 26.1833,
    region: "Русе", phone: "+359 888 100 101",
  },
  nikolovo: {
    // v7.007 - the real water body of the demo ("Текето, Николово", the GPS point of lib/demo/demoTeketoMap.js). The earlier estimated point
    // (43.769, 25.961) lay in the village of Басарбово, 1 km from it, and the app named the place after it.
    key: "nikolovo", name: "Текето, Николово", location: "Текето, Николово", lat: TEKETO_LAT, lng: TEKETO_LNG,
    region: "Русе", phone: "+359 888 100 102",
  },
  kostandenets: {
    key: "kostandenets", name: "Костанденец", location: "Язовир Костанденец", lat: 43.6020, lng: 26.3300,
    region: "Разград", phone: "+359 888 100 103",
  },
};

// The 19 catch pictures (public/demo/photos/catch-01.jpg ... catch-19.jpg), all
// carp ("Шаран") and crucian ("Каракуда"). Every picture also exists as three
// lower-quality variants (-b mirrored, -c zoomed, -d mirrored crop), so EVERY
// demo catch can have its own picture: 76 files, 64 of carp and 12 of crucian.
const PHOTO_SPECIES = [
  "Шаран", "Шаран", "Шаран", "Шаран", "Каракуда", "Шаран", "Каракуда", "Каракуда", "Шаран", "Шаран",
  "Шаран", "Шаран", "Шаран", "Шаран", "Шаран", "Шаран", "Шаран", "Шаран", "Шаран",
];
const PHOTO_FILES = { "Шаран": [], "Каракуда": [] };
PHOTO_SPECIES.forEach((sp, i) => {
  const nn = String(i + 1).padStart(2, "0");
  for (const suffix of ["", "-b", "-c", "-d"]) PHOTO_FILES[sp].push(`/demo/photos/catch-${nn}${suffix}.jpg`);
});

// Fish per session vary by 3-5 around a base of about 8.
const FISH_PER_SESSION = [7, 11, 5, 10, 12, 8, 6, 9];
const PLACE_CYCLE = ["pisanets", "nikolovo", "kostandenets"];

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
  { n: 1, baits: [13, 4, 12], hooks: [5, 2], feeders: [1, 8, 4], ground: [7, 12, 0, 3] },
  { n: 2, baits: [4, 11, 8, 6], hooks: [2, 0], feeders: [10, 11, 2], ground: [12, 14, 9, 5] },
  { n: 3, baits: [12, 9, 2, 13], hooks: [3, 4], feeders: [3, 5, 12], ground: [11, 1, 13, 6] },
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

const randInt = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));

// The demo sessions always fall in the LAST 14 DAYS before today (so the
// "Сесии" calendar is never empty): every Saturday and Sunday, plus Tuesdays
// and Thursdays (1-2 weekday sessions per week). Today itself is skipped.
function sessionDays() {
  const now = new Date();
  const days = [];
  for (let i = 14; i >= 1; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const dow = d.getDay();
    if (dow === 0 || dow === 6 || dow === 2 || dow === 4) days.push({ date: d, weekend: dow === 0 || dow === 6 });
  }
  return days;
}

function buildCatches() {
  const r = rng(42);
  const out = [];
  // each picture is used once before any is used again (shuffled per species)
  const pools = {};
  const nextPhoto = (species) => {
    if (!pools[species] || pools[species].length === 0) {
      const list = [...PHOTO_FILES[species]];
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      pools[species] = list;
    }
    return pools[species].pop();
  };
  sessionDays().forEach(({ date, weekend }, si) => {
    const place = PLACES[PLACE_CYCLE[si % PLACE_CYCLE.length]];
    const total = FISH_PER_SESSION[si % FISH_PER_SESSION.length];
    // weekends start in the morning, weekdays after work
    let t = new Date(date.getFullYear(), date.getMonth(), date.getDate(), weekend ? randInt(r, 6, 8) : randInt(r, 14, 15), randInt(r, 0, 50)).getTime();
    t += randInt(r, 20, 35) * 60000;
    for (let k = 0; k < total; k++) {
      const carp = r() > 0.2;
      const species = carp ? "Шаран" : "Каракуда";
      const weight = carp ? Math.round((1 + r() * 3.2) * 10) / 10 : Math.round((0.3 + r() * 0.6) * 10) / 10;
      const rod = RODS[randInt(r, 0, 2)];
      const when = new Date(t).toISOString();
      out.push({
        id: `demo_c_${String(out.length + 1).padStart(3, "0")}`,
        rod: rod.n,
        bait: pick(rod.baits, BAIT_ITEMS, r),
        hook_size: pick(rod.hooks, HOOKS, r),
        feeder: pick(rod.ground, GROUNDBAITS, r),
        feeder2: r() > 0.5 ? pick(rod.ground, GROUNDBAITS, r) : undefined,
        feeder_basket: pick(rod.feeders, FEEDERS, r),
        distance: `${randInt(r, 35, 60)} м`,
        location: place.location,
        latitude: Math.round((place.lat + (r() - 0.5) * 0.002) * 1e6) / 1e6,
        longitude: Math.round((place.lng + (r() - 0.5) * 0.002) * 1e6) / 1e6,
        water_name: place.name,
        duration: randInt(r, 180, 420), // waiting time 3-7 min (seconds)
        weight,
        species,
        photo_url: nextPhoto(species),
        ...weatherFor(new Date(when), r),
        notes: "",
        date: when,
        created_date: when,
        updated_date: when,
        created_by_id: DEMO_USER_ID,
        created_by: DEMO_EMAIL,
        _synced: true,
      });
      t += randInt(r, 9, 28) * 60000;
    }
  });
  return out;
}

// One "Старт" per catch (it started `duration` before the fish) plus 1-2
// earlier presses on the same rod that landed nothing, all tagged with the
// start of their live session.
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
    const sessionStart = new Date(new Date(list[0].date).getTime() - 40 * 60000).toISOString();
    for (const c of list) {
      let t = new Date(c.date).getTime() - c.duration * 1000;
      casts.push({ id: `demo_cast_${++n}`, rod: c.rod, date: new Date(t).toISOString(), session_start: sessionStart, created_by_id: DEMO_USER_ID, _synced: true });
      const empty = randInt(r, 1, 2);
      for (let k = 0; k < empty; k++) {
        t -= randInt(r, 3, 7) * 60000;
        casts.push({ id: `demo_cast_${++n}`, rod: c.rod, date: new Date(t).toISOString(), session_start: sessionStart, created_by_id: DEMO_USER_ID, _synced: true });
      }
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
  // "Текето, Николово" is added with the competitions (demoCompetitions.js): not twice
  return Object.values(PLACES).filter((p) => p.key !== "nikolovo").map((p, i) => ({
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
  const role = "user"; // the demo is only ever a plain angler
  const user = {
    id: DEMO_USER_ID,
    email: DEMO_EMAIL,
    full_name: "Демо Риболов",
    role,
    roles: [role],
    phone: "+359 888 000 000",
    country: "BG",
    language: "bg",
    terms_accepted_at: now, // v7.006 — the demo account has always accepted the CURRENT text (a fixed older date made the terms gate appear in the demo)
    premium_until: new Date(Date.now() + 365 * 86400000).toISOString(),
    menu_group_id: null,
    created_date: "2026-08-01T08:00:00.000Z",
    updated_date: now,
  };
  const comps = buildDemoCompetitions(new Date());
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
    waterBodies: [...buildWaterBodies(), comps.waterBody],
    // v6.114 - "Текето, Николово": two past competitions (last Saturday - French, last Sunday - classic) and one announced (next Saturday), 2 sectors x 10 boxes
    competitions: comps.competitions,
    registrations: comps.registrations,
    availabilities: [comps.availability],
  };
  return cache;
}
