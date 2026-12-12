// v6.114 — the competitions of the demo: three simulated competitions at "Текето, Николово" with made-up Bulgarian participants and made-up results.
//   - last Saturday  : French system (1 round), finished;
//   - last Sunday    : classic points system (1 round), finished;
//   - next Saturday  : classic system (1 round), announced, 20 participants (the list is full), the draw is not made yet.
// All of them have 2 sectors x 10 boxes. The dates are counted from TODAY every time the demo is opened, so the "last weekend" and "next Saturday" are always right.
// Nothing here is real data (names, numbers and results are invented); everything stays in the memory of the tab (see demoServer.js).
import { TEKETO_BOX_MAP, TEKETO_SECTORS, TEKETO_LAT, TEKETO_LNG } from "./demoTeketoMap";

export const DEMO_ORGANIZER_ID = "demo-organizer";
export const DEMO_TEKETO_ID = "demo_wb_teketo";
const WB_NAME = "Текето, Николово";

const NAMES = [
  "Георги Димитров", "Иван Петков", "Стефан Тодоров", "Николай Василев", "Димитър Колев", "Пламен Стоянов", "Красимир Ангелов", "Александър Георгиев",
  "Христо Маринов", "Борислав Николов", "Венцислав Йорданов", "Данаил Костов", "Теодор Илиев", "Мартин Атанасов", "Радослав Попов", "Калоян Иванов",
  "Любомир Данчев", "Светослав Петров", "Живко Недев", "Атанас Бойчев",
];

// a small fixed generator: the same demo every time
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, "0");
const dayAt = (d, hm) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm}:00`;
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };

/** The last Saturday + Sunday that are both before today, and the next Saturday after today. */
export function demoDates(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let sat = addDays(today, -1);
  while (sat.getDay() !== 6) sat = addDays(sat, -1); // the last Saturday before today
  if (addDays(sat, 1) >= today) sat = addDays(sat, -7); // today is Sunday: the Sunday of that weekend is not "past" yet
  let next = addDays(today, 1);
  while (next.getDay() !== 6) next = addDays(next, 1);
  return { sat, sun: addDays(sat, 1), next };
}

function permutation(n, rand) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const SLOTS = TEKETO_SECTORS.flatMap((s) => s.boxes.map((b) => ({ sector: s.name, box: b })));

// the strength of an angler (1 = average) and of a box (the corners and the open water fish differently)
function build(kind, now) {
  const { sat, sun, next } = demoDates(now);
  const day = kind === "french" ? sat : kind === "classic" ? sun : next;
  const past = kind !== "future";
  const rand = rng(kind === "french" ? 1101 : kind === "classic" ? 2202 : 3303);
  const skill = NAMES.map((_, i) => 0.72 + ((i * 37) % 17) / 17 * 0.7);
  const order = permutation(20, rng(kind === "french" ? 7 : kind === "classic" ? 11 : 13)); // participant i -> slot order[i]
  const rounds = 1; // one round (манш) in every demo competition - easier to follow
  const id = kind === "french" ? "demo_comp_teketo_sat" : kind === "classic" ? "demo_comp_teketo_sun" : "demo_comp_teketo_next";
  const title = kind === "french" ? "Купа Текето — френска система" : kind === "classic" ? "Купа Текето — класическа система" : "Зимен турнир Текето";
  const comp = {
    id,
    water_body_id: DEMO_TEKETO_ID,
    water_body_name: WB_NAME,
    title,
    fishing_type: "Фидер",
    max_participants: 20,
    max_reserves: 3,
    conditions: kind === "french"
      ? "Френска система: точките се дават по съседни боксове в сектора. 1 манш. Живата стръв е забранена. (Примерно състезание за демото.)"
      : "Класическа точкова система: мястото в сектора дава точките. 1 манш. Хранилки с фуражна смес. (Примерно състезание за демото.)",
    prize_fund: kind === "future" ? "600 лв." : "500 лв.",
    fee: 30,
    date: dayAt(day, "08:00"),
    registration_deadline: dayAt(addDays(day, -1), "20:00"),
    status: past ? "closed" : "open",
    sectors_config: JSON.stringify(TEKETO_SECTORS),
    rounds_count: rounds,
    race_times: JSON.stringify({ settle: "07:30", heavy: "08:15", start: "08:30", end: "13:30" }),
    visible_all: true,
    live_all: true,
    scoring_system: kind === "french" ? "french" : "classic",
    approval_mode: "",
    created_by_id: DEMO_ORGANIZER_ID,
    created_date: dayAt(addDays(day, -21), "10:00"),
    updated_date: dayAt(addDays(day, past ? 1 : -1), "10:00"),
  };
  const usedWeights = Array.from({ length: rounds }, () => new Set());
  const regs = NAMES.map((name, i) => {
    const slot = SLOTS[order[i]];
    // the weights of the rounds (kg): the skill of the angler x the luck of the round, a few poor / empty rounds
    // v6.121 - no two anglers have the same weight in a round (an exact tie would give both the same points and make the demo look like an error)
    const weights = past
      ? Array.from({ length: rounds }, (_, ri) => {
          const w = skill[i] * (2.2 + rand() * 7.5) * (rand() < 0.07 ? 0.15 : 1);
          let r = Math.round(w * 100) / 100;
          while (usedWeights[ri].has(r)) r = Math.round((r + 0.01) * 100) / 100;
          usedWeights[ri].add(r);
          return r;
        })
      : null;
    const mine = i === 6; // the demo user is one of the 20
    return {
      id: `${id}_r${pad(i + 1)}`,
      competition_id: id,
      participant_name: mine ? "Демо Риболов" : name,
      participant_phone: null,
      slot_type: "main",
      payment_status: "pending",
      status: "active",
      approval: "approved",
      assigned_sector: past ? slot.sector : null,
      assigned_box: past ? slot.box : null,
      box_manual: false,
      catch_results: past ? JSON.stringify(weights) : null,
      created_by_id: mine ? "demo-user" : `demo-anglers-${pad(i + 1)}`,
      created_date: dayAt(addDays(day, -14 + Math.floor(i / 2)), pad(8 + (i % 9)) + ":00"),
      updated_date: dayAt(addDays(day, past ? 1 : -1), "09:00"),
    };
  });
  return { comp, regs };
}

export function buildDemoCompetitions(now = new Date()) {
  const kinds = ["french", "classic", "future"].map((k) => build(k, now));
  const waterBody = {
    id: DEMO_TEKETO_ID,
    name: "Текето, Николово",
    owner_name: "Демо собственик",
    contact_phone: "+359 888 100 104",
    location: "с. Николово, ул. Лозенец 22, 7057 Русе",
    country: "BG",
    region: "Русе",
    latitude: TEKETO_LAT,
    longitude: TEKETO_LNG,
    usage_conditions: "Такса 1,53€. Дневен риболов.",
    fish_population: "Каракуда, Платика, Шаран",
    fee_per_person: 1.53,
    status: "approved",
    working_hours: "Денонощно",
    box_map: JSON.stringify(TEKETO_BOX_MAP),
    created_date: "2026-08-01T08:00:00.000Z",
    updated_date: "2026-08-01T08:00:00.000Z",
    created_by_id: "demo-owner",
  };
  // the opening for reservations of the period 04.01.2027 - 30.04.2027 (the same boxes as the map)
  const availability = {
    id: "demo_avail_teketo_2027",
    water_body_id: DEMO_TEKETO_ID,
    water_body_name: WB_NAME,
    date: "2027-01-04",
    end_date: "2027-04-30",
    total_sectors: 20,
    sectors_config: JSON.stringify(TEKETO_SECTORS),
    fee_per_person: 1.53,
    status: "open",
    working_hours: "Денонощно",
    created_by_id: "demo-owner",
    created_date: "2026-08-01T08:00:00.000Z",
    updated_date: "2026-08-01T08:00:00.000Z",
  };
  return {
    waterBody,
    availability,
    competitions: kinds.map((k) => k.comp),
    registrations: kinds.flatMap((k) => k.regs),
  };
}
