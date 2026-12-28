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
import { COMP_KEYS, resolveTimes } from "./competition";
import { parseMsgs, msgsFor } from "./compInbox";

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

// ---- v6.011 — the timer of the race and its PAUSE -------------------------------------------------------------
// Competition.race_pause (TEXT, JSON) is written by the organizer / administrator:
//   {"paused":true,"since":1735000000000,"reason":"гръмотевична буря","segments":[{"from":..,"to":..}],"upd":..}
// paused = the race is stopped right now (every participant sees the message and stops fishing), since = when it was
// stopped, segments = the pauses that are over. The END of the race is NOT moved by a pause: the organizer sets the
// end time himself (race_times.end), e.g. right after the end of the pause.
export function parsePause(json) {
  if (!json) return null;
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!raw || typeof raw !== "object") return null;
    const ts = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : null);
    const segments = (Array.isArray(raw.segments) ? raw.segments : [])
      .map((g) => ({ from: ts(g && g.from), to: ts(g && g.to) }))
      .filter((g) => g.from && g.to && g.to >= g.from)
      .slice(-20);
    const paused = raw.paused === true && !!ts(raw.since);
    if (!paused && segments.length === 0) return null;
    return { paused, since: paused ? ts(raw.since) : null, reason: String(raw.reason || "").slice(0, 200), segments, upd: ts(raw.upd) };
  } catch {
    return null;
  }
}

export function stringifyPause(p) {
  if (!p) return "";
  return JSON.stringify({ paused: !!p.paused, since: p.paused ? p.since : null, reason: p.reason || "", segments: (p.segments || []).slice(-20), upd: p.upd || Date.now() });
}

// v6.013 — the pop-up message of the organizer / administrator to the participants (Competition.race_notice):
//   {"id":"n1735000000000","text":"...","at":1735000000000}
// every message has its own id; the device shows it until the angler confirms it ("Разбрах").
export function parseNotice(json) {
  if (!json) return null;
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!raw || typeof raw !== "object") return null;
    const text = String(raw.text || "").trim().slice(0, 500);
    const id = String(raw.id || "").slice(0, 40);
    if (!text || !id) return null;
    const at = Number(raw.at);
    const out = { id, text, at: Number.isFinite(at) && at > 0 ? at : null };
    // v6.018 — kind "times": the organizer changed the times of the race (shown in the language of the reader from
    // the times themselves, the text is for the push notification)
    if (raw.kind === "times") {
      const times = parseRaceTimes(raw.times);
      if (times) { out.kind = "times"; out.times = times; }
    }
    return out;
  } catch {
    return null;
  }
}

export function makeNotice(text, now = Date.now(), extra = null) {
  const t = String(text || "").trim().slice(0, 500);
  if (!t) return null;
  const n = { id: `n${now}`, text: t, at: now };
  if (extra && extra.kind === "times" && parseRaceTimes(extra.times)) { n.kind = "times"; n.times = parseRaceTimes(extra.times); }
  return n;
}

export function stringifyNotice(n) {
  if (!n) return "";
  const o = { id: n.id, text: n.text, at: n.at };
  if (n.kind === "times" && n.times) { o.kind = "times"; o.times = n.times; }
  return JSON.stringify(o);
}

// ---- v6.018 — "Разбрах": who has confirmed what ---------------------------------------------------------------
// Every message of the organizer is an EVENT with an id: a pause "p<since>", its end "r<to>", a message / a change of
// the times "n<time>". The participant confirms it with "Разбрах"; the confirmation is written to HIS registration
// (CompetitionRegistration.ack_state = {"v":1,"acks":{"<event id>": <time>}}, the last 12), so the organizer sees on
// "Състезание в реално време" who has read it.
export function parseAck(json) {
  if (!json) return {};
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    const acks = raw && typeof raw === "object" && raw.acks && typeof raw.acks === "object" ? raw.acks : {};
    const out = {};
    for (const [id, ts] of Object.entries(acks)) {
      const n = Number(ts);
      if (/^[a-z][0-9]{6,15}$/.test(id) && Number.isFinite(n) && n > 0) out[id] = n;
    }
    return out;
  } catch {
    return {};
  }
}

// v6.027 — the organizer can mark a message as read when he passed it PERSONALLY (the participant has not pressed
// "Разбрах"): ack_state = {"v":1,"acks":{...},"man":{"<event id>":1}} — "man" tells that it was marked by the organizer
export function parseAckMan(json) {
  if (!json) return {};
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    const man = raw && typeof raw === "object" && raw.man && typeof raw.man === "object" ? raw.man : {};
    const out = {};
    for (const [id, v] of Object.entries(man)) if (v && /^[a-z][0-9]{6,15}$/.test(id)) out[id] = 1;
    return out;
  } catch {
    return {};
  }
}

// the confirmations of the server plus new ones ({id: time}); the last 12 by time. `manIds` = the ids the organizer
// marked as read in person (the time is `add[id]`); an earlier confirmation of the participant himself stays.
export function mergeAck(serverJson, add, manIds = []) {
  const all = { ...parseAck(serverJson) };
  const man = { ...parseAckMan(serverJson) };
  for (const [id, ts] of Object.entries(add || {})) if (!all[id] || ts < all[id]) all[id] = ts; // the first confirmation counts
  for (const id of manIds || []) man[id] = 1;
  const keep = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const kept = Object.fromEntries(keep);
  const manKept = Object.fromEntries(Object.keys(man).filter((id) => id in kept).map((id) => [id, 1]));
  return JSON.stringify(Object.keys(manKept).length > 0 ? { v: 1, acks: kept, man: manKept } : { v: 1, acks: kept });
}

// the events of the race, newest last: pauses ("p"), their ends ("r") and messages ("n")
export function competitionEvents(comp) {
  const out = [];
  if (!comp) return out;
  const pause = parsePause(comp.race_pause);
  if (pause) {
    const last = (pause.segments || [])[(pause.segments || []).length - 1];
    if (last) {
      out.push({ id: `p${last.from}`, kind: "pause", at: last.from });
      out.push({ id: `r${last.to}`, kind: "resume", at: last.to });
    }
    if (pause.paused) out.push({ id: `p${pause.since}`, kind: "pause", at: pause.since });
  }
  const notice = parseNotice(comp.race_notice);
  if (notice && notice.at) out.push({ id: notice.id, kind: notice.kind === "times" ? "times" : "notice", at: notice.at, text: notice.kind === "times" ? "" : notice.text });
  // v6.020 — the private messages: only the registrations in `to` have to confirm them
  for (const m of parseMsgs(comp.race_msgs)) out.push({ id: m.id, kind: "private", at: m.at, to: m.to, text: m.text });
  return out.sort((a, b) => a.at - b.at);
}

// the latest event that is not older than `maxAgeMs` (null when there is none)
export function latestEvent(comp, now = Date.now(), maxAgeMs = 6 * 3600 * 1000) {
  const ev = competitionEvents(comp);
  const last = ev[ev.length - 1];
  return last && now - last.at <= maxAgeMs ? last : null;
}

// the signal of a pause: 10 beeps of 1.2 s (src/lib/beep.js scheduleBeeps) and the same 10 x 1.2 s of vibration
// (the service worker, public/sw.js, uses the same pattern for the push notification)
export const PAUSE_BEEPS = 10;
export const PAUSE_BEEP_SEC = 1.2;
export const PAUSE_VIBRATE = Array.from({ length: PAUSE_BEEPS }, () => [1200, 300]).flat();
// v6.017 — the signal when the race is resumed: 3 beeps of 1.2 s and 3 vibrations of 1.2 s (shorter than the pause, so
// that the two can be told apart without looking)
export const RESUME_BEEPS = 3;
export const RESUME_VIBRATE = Array.from({ length: RESUME_BEEPS }, () => [1200, 300]).flat();

// the pause started now (a second press does not move the start)
export function startPause(prev, reason, now = Date.now()) {
  const cur = parsePause(prev);
  if (cur && cur.paused) return { ...cur, reason: String(reason || cur.reason || "").slice(0, 200), upd: now };
  return { paused: true, since: now, reason: String(reason || "").slice(0, 200), segments: (cur && cur.segments) || [], upd: now };
}

// the pause is over: it goes to the finished ones
export function endPause(prev, now = Date.now()) {
  const cur = parsePause(prev);
  if (!cur) return null;
  const segments = cur.paused ? [...cur.segments, { from: cur.since, to: now }] : cur.segments;
  return { paused: false, since: null, reason: "", segments: segments.slice(-20), upd: now };
}

// was the moment ts inside a pause?
export function inPause(pause, ts) {
  if (!pause) return false;
  if (pause.paused && ts >= pause.since) return true;
  return (pause.segments || []).some((g) => ts >= g.from && ts < g.to);
}

// the time spent in pauses so far (ms)
export function pausedTotal(pause, now = Date.now()) {
  if (!pause) return 0;
  const done = (pause.segments || []).reduce((s, g) => s + (g.to - g.from), 0);
  return done + (pause.paused ? Math.max(0, now - pause.since) : 0);
}

// where the race is now. phase: "none" (no times set) | "before" | "settle" | "heavy" | "race" | "ended";
// nextKey/nextTs = the next time (settle | heavy | start | end) and ms = what is left to it; paused tells that the
// race is stopped by the organizer whatever the phase is.
export function raceStatus(times, dateIso, pause, now = Date.now()) {
  const t = parseRaceTimes(times);
  const baseDay = dayOfCompetition(dateIso);
  const out = { phase: "none", nextKey: null, nextTs: null, ms: null, paused: !!(pause && pause.paused), times: { settle: null, heavy: null, start: null, end: null } };
  if (!t || !baseDay) return out;
  const ts = resolveTimes({ baseDay, hm: t });
  out.times = ts;
  const events = COMP_KEYS.filter((k) => ts[k] != null).map((k) => ({ key: k, ts: ts[k] }));
  if (events.length === 0) return out;
  const passed = events.filter((e) => e.ts <= now);
  const next = events.find((e) => e.ts > now) || null;
  if (passed.length === 0) out.phase = "before";
  else {
    const last = passed[passed.length - 1].key;
    out.phase = last === "end" ? "ended" : last === "start" ? "race" : last;
  }
  if (next) {
    out.nextKey = next.key;
    out.nextTs = next.ts;
    out.ms = next.ts - now;
  }
  return out;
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
export function makeLink(comp, reg, sid = "v1") {
  const others = { ...partsOf(parseLiveCatch(reg && reg.live_catch)) };
  delete others[sid];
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
    // v6.010 — what the other sessions of this registration have already sent (see sumParts)
    others,
    // v6.011 — is the race paused by the organizer (Competition.race_pause)
    pause: parsePause(comp.race_pause),
    // v6.013 — the last pop-up message of the organizer (see parseNotice) and the provisional place of the angler
    notice: parseNotice(comp.race_notice),
    // v6.020 — the private messages of the organizer for THIS registration
    msgs: msgsFor(parseMsgs(comp.race_msgs), reg.id),
    standing: null,
    // v7.051 — the organizer switched on "the device by the rules of FIPS" (Competition.fips_device): see lib/fipsDevice.js
    fips: comp.fips_device === true,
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

// v6.010 — EVERY fish landed in Competition mode counts for the live catch (no hours of the race, no
// exceptions): none may be missing from the overall ranking. The totals are kept apart from the log of the casts
// (competition.liveTotals, see sessionStore.commitCompetitionFish) because the log keeps only the last casts.
export function castTotals(casts) {
  const out = { keep: 0, scale: 0, fish: 0, big: 0, last: null, pf: 0, pw: 0, bf: 0, bw: 0, af: 0, aw: 0 };
  for (const c of casts || []) {
    // v6.118 - x = the organizer deleted the catch that was reported up to then: that fish no longer counts
    if (!c || c.r !== 1 || c.x) continue;
    const w = Number(c.w) || 0;
    out.fish += 1;
    // v6.011 — a fish landed while the organizer had paused the race is counted and marked (pf = fish, pw = kg)
    if (c.p) { out.pf += 1; out.pw += w; }
    // v6.025 — a fish landed before the start (o "b") or after the end (o "a") of the organizer's race: counted and marked
    if (c.o === "b") { out.bf += 1; out.bw += w; }
    if (c.o === "a") { out.af += 1; out.aw += w; }
    if (c.sf) out.scale += w;
    else out.keep += w;
    if (w > out.big) out.big = w;
    if (out.last == null || c.t > out.last) out.last = c.t;
  }
  return out;
}

export function computeOwnCatch(comp) {
  const fromCasts = castTotals(comp && comp.casts);
  const lt = comp && comp.liveTotals;
  // the kept totals, unless the log (which can only have the same or fewer fish) shows more
  const base = lt && Number(lt.fish) >= fromCasts.fish ? lt : fromCasts;
  const keep = r2(base.keep);
  const scale = r2(base.scale);
  return {
    keep,
    scale,
    total: r2(keep + scale),
    fish: Math.max(0, Math.round(Number(base.fish) || 0)),
    big: r2(base.big),
    last: base.last == null ? null : Number(base.last),
    ...marksOf(base),
  };
}

// v6.010 — one registration can be fished in more than one session (a session closed and another one started, two
// devices): the live catch on the server is made of PARTS, one per session (parts[sessionKey]), and its totals are
// their sum - so a new session adds to what the earlier ones sent and never replaces it. A session writes only its own
// part; the parts of the others are taken when the link is made (link.others).
export const sessionKey = (comp) => (comp && comp.sid) || "v1";

const numOr0 = (x) => (Number.isFinite(Number(x)) && Number(x) >= 0 ? Number(x) : 0);

// v6.025 — the marked fish: during a pause (pf / pw), before the start (bf / bw) and after the end (af / aw) = fish / kg
export const MARK_KEYS = ["pf", "pw", "bf", "bw", "af", "aw"];
export function marksOf(p) {
  const o = {};
  for (const k of MARK_KEYS) o[k] = k.endsWith("f") ? Math.max(0, Math.round(numOr0(p && p[k]))) : r2(numOr0(p && p[k]));
  return o;
}

// v6.025 — is the moment `now` outside the race of the organizer: "b" = before the start, "a" = after the end, null =
// inside (or the session is not linked to an organized competition / the organizer has set no times)
export function outsideRace(comp, now = Date.now()) {
  if (!comp || !comp.link || comp.link.invalid || !comp.link.timers) return null;
  const baseDay = comp.baseDay != null ? comp.baseDay : dayOfCompetition(comp.link.date);
  if (baseDay == null) return null;
  const ts = resolveTimes({ baseDay, hm: comp.link.timers });
  if (ts.start != null && now < ts.start) return "b";
  if (ts.end != null && now >= ts.end) return "a";
  return null;
}

// v6.118 - the race has NOT started yet: no fish may be landed (and so none recorded) for the competition the session is linked to.
// The start is the "start" time the organizer set (on the day of the competition); when there is none, the race has not started
// until the day of the competition begins. Not linked / the link is invalid = false (the angler's own timers are not ours to judge).
export function beforeRaceStart(comp, now = Date.now()) {
  if (!comp || !comp.link || comp.link.invalid) return false;
  const baseDay = comp.baseDay != null ? comp.baseDay : dayOfCompetition(comp.link.date);
  if (baseDay == null) return false;
  if (comp.link.timers) {
    const ts = resolveTimes({ baseDay, hm: comp.link.timers });
    if (ts.start != null) return now < ts.start;
  }
  return now < baseDay;
}

// v6.129 / v6.130 - the race is far away: it ended long ago, or it starts in more than an hour. The device then looks at the competition only
// every few minutes. NEVER while the race is paused (a resume must reach everybody at once), and never right after the end: the organizer
// can move the end of the race later (the pause does not move it, he sets it himself), so "after the end" counts only 3 hours later.
// A session without times set by the organizer is never "far".
export function raceIsFarAway(comp, now = Date.now(), beforeMs = 60 * 60 * 1000, afterMs = 3 * 60 * 60 * 1000) {
  const o = outsideRace(comp, now);
  if (!o) return false;
  if (comp.link && comp.link.pause && comp.link.pause.paused) return false;
  const baseDay = comp.baseDay != null ? comp.baseDay : dayOfCompetition(comp.link.date);
  const ts = resolveTimes({ baseDay, hm: comp.link.timers });
  if (o === "a") return ts.end != null && now - ts.end > afterMs;
  return ts.start != null && ts.start - now > beforeMs;
}

export function sumParts(parts) {
  const out = { keep: 0, scale: 0, fish: 0, big: 0, last: null, pf: 0, pw: 0, bf: 0, bw: 0, af: 0, aw: 0 };
  for (const p of Object.values(parts || {})) {
    if (!p) continue;
    for (const k of MARK_KEYS) out[k] += k.endsWith("f") ? Math.round(numOr0(p[k])) : numOr0(p[k]);
    out.keep += numOr0(p.keep);
    out.scale += numOr0(p.scale);
    out.fish += Math.round(numOr0(p.fish));
    out.big = Math.max(out.big, numOr0(p.big));
    if (p.last != null && (out.last == null || Number(p.last) > out.last)) out.last = Number(p.last);
  }
  out.keep = r2(out.keep);
  out.scale = r2(out.scale);
  out.big = r2(out.big);
  for (const k of MARK_KEYS) if (k.endsWith("w")) out[k] = r2(out[k]);
  return out;
}

// the parts of a parsed live catch (a value written before v6.010 has no parts: it is one part, "v1")
export function partsOf(parsed) {
  if (!parsed) return {};
  if (parsed.parts && Object.keys(parsed.parts).length > 0) return parsed.parts;
  return parsed.fish > 0 ? { v1: { keep: parsed.keep, scale: parsed.scale, fish: parsed.fish, big: parsed.big, last: parsed.last, ...marksOf(parsed) } } : {};
}

// the live catch of the registration as this session sees it: its own fish and the parts of the other sessions
export function computeLiveCatch(comp) {
  const own = computeOwnCatch(comp);
  const others = comp && comp.link && comp.link.others;
  if (!others || Object.keys(others).length === 0) return own;
  const sum = sumParts({ ...others, [sessionKey(comp)]: own });
  return { keep: sum.keep, scale: sum.scale, total: r2(sum.keep + sum.scale), fish: sum.fish, big: sum.big, last: sum.last, ...marksOf(sum) };
}

// the text written to CompetitionRegistration.live_catch: the parts of the others + the part of this session
export function buildLiveJson(comp, now = Date.now()) {
  const own = computeOwnCatch(comp);
  const sid = sessionKey(comp);
  const parts = { ...((comp && comp.link && comp.link.others) || {}) };
  delete parts[sid];
  parts[sid] = { keep: own.keep, scale: own.scale, fish: own.fish, big: own.big, last: own.last, ...marksOf(own) };
  const sum = sumParts(parts);
  const clr = comp && comp.link && comp.link.clrSeen ? comp.link.clrSeen : 0;
  return JSON.stringify({ v: 2, keep: sum.keep, scale: sum.scale, total: r2(sum.keep + sum.scale), fish: sum.fish, big: sum.big, last: sum.last, ...marksOf(sum), upd: now, parts, ...(clr ? { clr } : {}) });
}

// the same, built on what the server has RIGHT NOW (another session / device may have written its part since the
// link was made): the parts of the others are taken from the server value, this session's part replaces only its own
export function mergeLiveJson(serverJson, sid, own, now = Date.now()) {
  const parsed = parseLiveCatch(serverJson);
  const parts = { ...partsOf(parsed) };
  delete parts[sid];
  // v6.118 - after the organizer deleted the catch (clr = the time), what this session had before that time is not written back
  const clr = parsed && parsed.clr ? parsed.clr : 0;
  if (!(clr && (own.last == null || own.last <= clr))) parts[sid] = { keep: own.keep, scale: own.scale, fish: own.fish, big: own.big, last: own.last, ...marksOf(own) };
  const sum = sumParts(parts);
  return JSON.stringify({ v: 2, keep: sum.keep, scale: sum.scale, total: r2(sum.keep + sum.scale), fish: sum.fish, big: sum.big, last: sum.last, ...marksOf(sum), upd: now, parts, ...(clr ? { clr } : {}) });
}

// v6.118 - the organizer / the administrator deletes the catch a participant reported from his device: the value is made empty and
// marked with the time (clr). The devices see the mark and start from zero (src/lib/competitionLiveSync.js adoptLiveClear).
export function clearedLiveJson(now = Date.now()) {
  return JSON.stringify({ v: 2, keep: 0, scale: 0, total: 0, fish: 0, big: 0, last: null, pf: 0, pw: 0, bf: 0, bw: 0, af: 0, aw: 0, upd: now, parts: {}, clr: now });
}

// the part that tells whether the stored value is still current (the time of writing is not in it)
export function liveSig(live) {
  return `${live.keep}|${live.scale}|${live.fish}|${live.big}|${live.last || 0}|${live.pf || 0}|${live.pw || 0}|${live.bf || 0}|${live.bw || 0}|${live.af || 0}|${live.aw || 0}`;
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
    let parts = null;
    if (raw.parts && typeof raw.parts === "object") {
      parts = {};
      for (const [k, v] of Object.entries(raw.parts)) {
        if (!v || typeof v !== "object") continue;
        parts[k] = { keep: num(v.keep), scale: num(v.scale), fish: Math.max(0, Math.round(Number(v.fish) || 0)), big: num(v.big), last: v.last == null || !Number.isFinite(Number(v.last)) ? null : Number(v.last), ...marksOf(v) };
      }
    }
    return {
      parts,
      keep,
      scale,
      total: r2(keep + scale),
      fish,
      big: num(raw.big),
      ...marksOf(raw),
      clr: Number.isFinite(Number(raw.clr)) && Number(raw.clr) > 0 ? Number(raw.clr) : null,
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
