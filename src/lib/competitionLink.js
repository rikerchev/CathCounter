// v6.003 — Competition mode (the active session) is LINKED to an announced competition: the angler picks the
// competition he takes part in, the app finds him in the list of the participants (his registration, the
// sector and the box drawn for him) and, from then on, every fish landed in the race is reported to that
// registration by itself ("live catch").
//
// The live catch is stored on CompetitionRegistration.live_catch (TEXT, JSON):
//   {"v":1,"keep":12.4,"scale":3.1,"total":15.5,"fish":7,"big":2.6,"last":1735000000000,"upd":1735000012345}
//   keep  = kg in the keepnet, scale = kg of the "кантарни" fish (put back at once), total = keep + scale
//   last  = the time of the last fish, upd = when the app wrote it
// It is UNOFFICIAL: the official results (catch_results / catch_results_scale) stay with the organizer, the
// live page shows the official kilograms when there are some and the live ones otherwise (marked as live).
import { resolveTimes, COMP_KEYS } from "./competition";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const lower = (s) => String(s ?? "").trim().toLowerCase();

// v6.005 — the times of the race that the organizer sets when he creates the competition:
// Competition.race_times (TEXT, JSON) {"settle":"07:00","heavy":"08:30","start":"09:00","end":"13:00"}.
// They become the timers of every participant who links his session to the competition (hm of the competition
// mode, on the day of Competition.date). An empty value = that time is not set.
const HM = /^(\d{1,2}):(\d{2})$/;
export function cleanHm(v) {
  const m = HM.exec(String(v ?? "").trim());
  if (!m) return "";
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return "";
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

// {settle, heavy, start, end} with every time as "HH:MM" or ""; null when none is set
export function parseRaceTimes(json) {
  if (!json) return null;
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!raw || typeof raw !== "object") return null;
    const out = {};
    for (const k of COMP_KEYS) out[k] = cleanHm(raw[k]);
    return Object.values(out).some(Boolean) ? out : null;
  } catch {
    return null;
  }
}

// the text stored on the competition ("" when no time is set)
export function stringifyRaceTimes(times) {
  const out = {};
  for (const k of COMP_KEYS) out[k] = cleanHm(times && times[k]);
  return Object.values(out).some(Boolean) ? JSON.stringify(out) : "";
}

// the local midnight of the day of the competition (null when the date is missing / wrong)
export function dayOfCompetition(dateIso) {
  if (!dateIso) return null;
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// the active registrations the user may report for: the ones he made himself (his own, or for a family
// member) - the same rule the server uses to let a registration be changed
export function matchRegistrations(regs, competitionId, user) {
  if (!user) return [];
  const email = lower(user.email);
  return (regs || [])
    .filter((r) => r.competition_id === competitionId && r.status !== "cancelled")
    .filter((r) => (user.id && r.created_by_id === user.id) || (email && lower(r.registered_by_email) === email))
    .sort((a, b) => (a.slot_type === "reserve" ? 1 : 0) - (b.slot_type === "reserve" ? 1 : 0));
}

// the competitions that can be picked: announced or closed for registration, from a few days ago on
export function pickableCompetitions(list, now = Date.now()) {
  const from = now - 3 * 86400000;
  return (list || [])
    .filter((c) => (c.status === "open" || c.status === "closed") && (!c.date || new Date(c.date).getTime() >= from))
    .sort((a, b) => {
      const da = a.date ? Math.abs(new Date(a.date).getTime() - now) : Number.MAX_SAFE_INTEGER;
      const db = b.date ? Math.abs(new Date(b.date).getTime() - now) : Number.MAX_SAFE_INTEGER;
      return da - db;
    });
}

// v6.007 — the session links itself: the registrations of the user in the competitions of TODAY (the day of
// Competition.date). When there is exactly one, Competition mode takes it (and with it the times of the organizer)
// without asking; with several the angler picks one in the dialog.
export function autoCandidates(comps, regs, user, now = Date.now()) {
  const sameDay = (iso) => {
    if (!iso) return false;
    const d = new Date(iso);
    const n = new Date(now);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  };
  const out = [];
  for (const comp of pickableCompetitions(comps, now)) {
    if (!sameDay(comp.date)) continue;
    for (const reg of matchRegistrations(regs, comp.id, user)) out.push({ comp, reg });
  }
  return out;
}

// what the link keeps about the registration (shown in the session, refreshed from the server)
export function makeLink(comp, reg) {
  return {
    competitionId: comp.id,
    title: comp.title || "",
    date: comp.date || "",
    regId: reg.id,
    name: String(reg.participant_name || "").trim(),
    sector: String(reg.assigned_sector || "").trim(),
    box: reg.assigned_box == null ? "" : String(reg.assigned_box).trim(),
    reserve: reg.slot_type === "reserve",
    waterBodyId: comp.water_body_id || "",
    syncedSig: "",
    syncedAt: null,
    invalid: false,
    // v6.005 — the times of the organizer that are applied as the timers (null = none: the angler types them)
    timers: parseRaceTimes(comp.race_times),
  };
}

// the same link with the sector / box / status of a fresh copy of the registration
export function refreshLink(link, reg) {
  if (!link || !reg) return link;
  return {
    ...link,
    name: String(reg.participant_name || link.name || "").trim(),
    sector: String(reg.assigned_sector || "").trim(),
    box: reg.assigned_box == null ? "" : String(reg.assigned_box).trim(),
    reserve: reg.slot_type === "reserve",
    invalid: reg.status === "cancelled",
  };
}

// the catch of the race from the casts of the competition mode: only the fish after the start of the race
// (when the times are set) and the casts made before its end
export function computeLiveCatch(comp) {
  // outside = fish landed outside the hours of the race (before the start / after the end): they are not counted
  const out = { keep: 0, scale: 0, total: 0, fish: 0, big: 0, last: null, outside: 0 };
  if (!comp || !Array.isArray(comp.casts)) return out;
  const times = resolveTimes(comp);
  for (const c of comp.casts) {
    if (c.r !== 1) continue;
    if ((times.start != null && c.t < times.start) || (times.end != null && c.t > times.end)) {
      out.outside += 1;
      continue;
    }
    const w = Number(c.w) || 0;
    out.fish += 1;
    if (c.sf) out.scale += w;
    else out.keep += w;
    if (w > out.big) out.big = w;
    if (out.last == null || c.t > out.last) out.last = c.t;
  }
  out.keep = r2(out.keep);
  out.scale = r2(out.scale);
  out.big = r2(out.big);
  out.total = r2(out.keep + out.scale);
  return out;
}

// the part that tells whether the stored value is still current (the time of writing is not in it)
export function liveSig(live) {
  return `${live.keep}|${live.scale}|${live.fish}|${live.big}|${live.last || 0}`;
}

export function stringifyLive(live, now = Date.now()) {
  return JSON.stringify({ v: 1, keep: live.keep, scale: live.scale, total: live.total, fish: live.fish, big: live.big, last: live.last, upd: now });
}

export function parseLiveCatch(json) {
  if (!json) return null;
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!raw || typeof raw !== "object") return null;
    const num = (x) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? r2(x) : 0);
    const keep = num(raw.keep);
    const scale = num(raw.scale);
    const fish = Math.max(0, Math.round(Number(raw.fish) || 0));
    return {
      keep,
      scale,
      total: r2(keep + scale),
      fish,
      big: num(raw.big),
      last: Number.isFinite(Number(raw.last)) && raw.last != null ? Number(raw.last) : null,
      upd: Number.isFinite(Number(raw.upd)) && raw.upd != null ? Number(raw.upd) : null,
    };
  } catch {
    return null;
  }
}

// does the link still need a write? (a new fish, or the first write after linking)
export function needsSync(comp) {
  const link = comp && comp.link;
  if (!comp || !comp.enabled || !link || link.invalid) return false;
  return liveSig(computeLiveCatch(comp)) !== link.syncedSig;
}
