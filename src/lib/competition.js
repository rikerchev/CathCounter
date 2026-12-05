// v3.158 — "Състезание" mode of the live session.
//
// The angler enters up to four times of day: when the settling-in at the boxes
// starts, when the heavy groundbait starts, when the race starts and when it
// ends. Each stage lasts until the NEXT entered time (the race until the end
// time), so three stages come out of four times:
//   settle: settle -> heavy,  heavy: heavy -> start,  race: start -> end.
//
// The state only keeps "HH:MM" strings plus the local midnight of the day they
// were entered for (baseDay); timestamps are derived here, so a time earlier
// than the previous one simply means "after midnight".
//
// v4.001 — the mode works with SPOTS (петна), not rods: 2 or 3 spots, ONE shared
// countdown for all of them, and a log of the casts (`casts`) from which the
// per-spot statistics, the "last 20 casts" strip and the advice to change the
// spot are computed. A spot is a rod of the session (rod id = spot number), so a
// catch is still saved with `rod` = the spot number and nothing changes in the
// database.
//
//   cd     — the shared countdown: { preset (s), startTs, spot, castId, landingAt, prev }
//   casts  — [{ i id, s spot, t cast time ms, r 0 in progress | 1 fish | 2 empty,
//               w weight kg, f species, d seconds from the cast to the landing, a 1 = closed
//               automatically by the next cast }]

export const COMP_KEYS = ["settle", "heavy", "start", "end"];
export const MAX_COMPETITION_RODS = 3; // spots
export const MIN_COMPETITION_SPOTS = 2;
// v5.001 — the normal session has 1 (default) to 5 spots, each with its own countdown
export const MAX_SPOTS = 5;
export const LAST_CASTS = 20;
export const MAX_CASTS_KEPT = 600;
export const DEFAULT_PRESET_SEC = 300;
export const PRESETS_SEC = [300, 600];
export const MIN_PRESET_SEC = 10;
export const MAX_PRESET_SEC = 3 * 3600;
// the one and only sound of the mode: 3 beeps of 0.8 s; the countdown signal is
// repeated every minute until the angler acts
export const SIGNAL_COUNT = 3;
export const SIGNAL_SEC = 0.8;
export const REPEAT_MS = 60 * 1000;
export const REPEAT_AHEAD = 20; // how many repeats are kept scheduled in advance

export function defaultCountdown(preset = DEFAULT_PRESET_SEC) {
  return { preset, startTs: null, spot: null, castId: null, landingAt: null, prev: null };
}

export function defaultCompetition() {
  return {
    enabled: false,
    baseDay: null, // ms of the local midnight the first time belongs to
    hm: { settle: "", heavy: "", start: "", end: "" },
    activeRodId: 1, // the spot of the last cast / the one shown in the setup
    cd: defaultCountdown(),
    casts: [],
    nextCast: 1,
    // v6.003 — the announced competition this session is linked to (see src/lib/competitionLink.js), or null
    link: null,
  };
}

// v5.001 — the log of the NORMAL session: the same casts as `competition.casts`, but every
// spot has its own countdown.
//   casts  — same entries as competition.casts
//   timers — { [spotId]: { preset (s), startTs, castId, landingAt } }
export function defaultSpotLog() {
  return { casts: [], nextCast: 1, timers: {} };
}

export function normalizeSpotLog(l) {
  if (l && Array.isArray(l.casts) && l.timers && typeof l.timers === "object") return l;
  return {
    ...defaultSpotLog(),
    ...(l || {}),
    casts: Array.isArray(l && l.casts) ? l.casts : [],
    timers: l && l.timers && typeof l.timers === "object" ? l.timers : {},
    nextCast: (l && l.nextCast) || 1,
  };
}

// A competition saved by an older version has no countdown / casts: fill them in.
export function normalizeCompetition(c) {
  if (c && c.cd && Array.isArray(c.casts)) return c;
  const d = defaultCompetition();
  return {
    ...d,
    ...(c || {}),
    cd: { ...d.cd, ...((c && c.cd) || {}) },
    casts: Array.isArray(c && c.casts) ? c.casts : [],
    nextCast: (c && c.nextCast) || 1,
  };
}

function parseHm(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || "");
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return [h, mi];
}

// Local midnight of the day a freshly entered first time belongs to: today,
// unless that time is already more than 12 h in the past (entered the evening
// before for tomorrow's race).
export function pickBaseDay(hm, now = Date.now()) {
  const p = parseHm(hm);
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  if (p) {
    const t = new Date(d);
    t.setHours(p[0], p[1], 0, 0);
    if (t.getTime() < now - 12 * 3600 * 1000) d.setDate(d.getDate() + 1);
  }
  return d.getTime();
}

export function resolveTimes(c) {
  const out = { settle: null, heavy: null, start: null, end: null };
  if (!c || !c.baseDay) return out;
  let dayOffset = 0;
  let prev = null;
  for (const k of COMP_KEYS) {
    const p = parseHm(c.hm && c.hm[k]);
    if (!p) continue;
    let ts;
    for (;;) {
      const d = new Date(c.baseDay);
      d.setDate(d.getDate() + dayOffset);
      d.setHours(p[0], p[1], 0, 0);
      ts = d.getTime();
      if (prev == null || ts >= prev || dayOffset >= 2) break;
      dayOffset++;
    }
    out[k] = ts;
    prev = ts;
  }
  return out;
}

const SEGMENTS = [
  { key: "settle", from: "settle", to: "heavy" },
  { key: "heavy", from: "heavy", to: "start" },
  { key: "race", from: "start", to: "end" },
];

export function getStageInfo(times, now = Date.now()) {
  const segs = SEGMENTS.map((s) => ({ key: s.key, from: times[s.from], to: times[s.to] }));
  const valid = segs.filter((s) => s.from != null && s.to != null);
  const active = valid.find((s) => now >= s.from && now < s.to) || null;
  const upcoming = valid.filter((s) => s.from > now).sort((a, b) => a.from - b.from)[0] || null;
  const end = times.end;
  return {
    segs,
    active,
    upcoming,
    finished: end != null && now >= end,
    raceEndRemaining: end != null && now < end ? end - now : null,
    anyTimes: valid.length > 0 || end != null,
  };
}

// Moments that get the sound: every entered time (the start of the next stage,
// and the end of the competition). v4.001 — all with the same signal.
export function getBoundaries(times) {
  return COMP_KEYS.filter((k) => times[k] != null).map((k) => ({ key: k, ts: times[k], count: SIGNAL_COUNT }));
}

export function formatClock(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function formatCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

// ---------------------------------------------------------------------------
// v4.001 — the shared countdown

// Is a cast being timed right now (and not being landed)?
export function isCountdownRunning(c) {
  return !!(c && c.enabled && c.cd && c.cd.startTs && !c.cd.landingAt);
}

// The moment the countdown reaches zero (ms), or null.
export function countdownDue(cd) {
  return cd && cd.startTs ? cd.startTs + cd.preset * 1000 : null;
}

// Milliseconds left (negative = over time); with no cast in progress the whole preset.
export function countdownRemainingMs(cd, now = Date.now()) {
  if (!cd) return 0;
  if (!cd.startTs) return cd.preset * 1000;
  const at = cd.landingAt || now; // frozen while the fish is being saved
  return cd.preset * 1000 - (at - cd.startTs);
}

// "04:12" before the zero, "+00:35" after it.
export function formatCd(ms) {
  return ms >= 0 ? formatCountdown(ms) : `+${formatCountdown(-ms)}`;
}

// The moments the signal sounds: at the zero and then every minute. Only the
// ones still ahead (or just passed, within graceMs) and not further than
// REPEAT_AHEAD repeats ahead.
export function signalMoments(due, now = Date.now(), graceMs = 0) {
  if (due == null) return [];
  const out = [];
  let k = Math.max(0, Math.floor((now - graceMs - due) / REPEAT_MS));
  for (; out.length < REPEAT_AHEAD; k++) {
    const ts = due + k * REPEAT_MS;
    if (ts >= now - graceMs) out.push({ k, ts });
  }
  return out;
}

export function clampPresetSec(sec) {
  const n = Math.round(Number(sec));
  if (!Number.isFinite(n)) return DEFAULT_PRESET_SEC;
  return Math.max(MIN_PRESET_SEC, Math.min(MAX_PRESET_SEC, n));
}

// "5" / "7.5" / "7:30" (minutes) -> seconds, or null when it is not a time.
export function parseMinutesInput(s) {
  const str = String(s == null ? "" : s).trim().replace(",", ".");
  if (!str) return null;
  const mm = /^(\d{1,3}):([0-5]?\d)$/.exec(str);
  if (mm) return clampPresetSec(Number(mm[1]) * 60 + Number(mm[2]));
  if (!/^\d+(\.\d+)?$/.test(str)) return null;
  return clampPresetSec(Number(str) * 60);
}

export function formatPreset(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m}:${String(s).padStart(2, "0")}` : String(m);
}

// ---------------------------------------------------------------------------
// v4.001 — statistics of the spots from the cast log

const emptyStat = () => ({ casts: 0, fish: 0, empty: 0, max: 0, weight: 0 });

// since: only casts from that moment on (the start of the race), or null for all.
export function spotStats(casts, spotIds, since = null) {
  const by = {};
  for (const id of spotIds) by[id] = emptyStat();
  const total = emptyStat();
  for (const c of casts || []) {
    if (since != null && c.t < since) continue;
    const row = by[c.s];
    for (const r of row ? [row, total] : [total]) {
      r.casts += 1;
      if (c.r === 1) {
        r.fish += 1;
        const w = Number(c.w) || 0;
        r.weight += w;
        if (w > r.max) r.max = w;
      } else if (c.r === 2) {
        r.empty += 1;
      }
    }
  }
  return { by, total };
}

export function lastCasts(casts, n = LAST_CASTS) {
  return (casts || []).slice(-n);
}

// ---------------------------------------------------------------------------
// v4.001 — advice to change the spot when the other one is more active.
//
// Looked at: the last 20 finished casts. A spot needs at least 3 of them to be
// judged. The advice comes when the spot of the last cast is clearly worse than
// another one (fish per cast at least 25 percentage points lower), or when it gave
// nothing in its last 4+ casts while another spot gave fish.
export function spotAdvice(casts, spotIds) {
  const done = (casts || []).filter((c) => c.r !== 0).slice(-LAST_CASTS);
  if (done.length < 6 || spotIds.length < 2) return null;
  const cur = (casts || [])[casts.length - 1].s;
  if (!spotIds.includes(cur)) return null;
  const st = {};
  for (const id of spotIds) st[id] = { casts: 0, fish: 0, streak: 0 };
  for (const c of done) {
    const s = st[c.s];
    if (!s) continue;
    s.casts += 1;
    if (c.r === 1) s.fish += 1;
  }
  // casts of the current spot since its last fish
  let streak = 0;
  for (let k = done.length - 1; k >= 0; k--) {
    if (done[k].s !== cur) continue;
    if (done[k].r === 1) break;
    streak++;
  }
  const a = st[cur];
  if (!a || a.casts < 3) return null;
  const rateA = a.fish / a.casts;
  let best = null;
  for (const id of spotIds) {
    if (id === cur) continue;
    const b = st[id];
    if (!b || b.casts < 2 || b.fish < 1) continue;
    const rateB = b.fish / b.casts;
    const better = b.casts >= 3 && rateB >= rateA + 0.25;
    const dry = streak >= 4 && a.fish === 0;
    if (!better && !dry) continue;
    if (!best || rateB > best.rate || (rateB === best.rate && b.fish > best.fish)) {
      best = { to: id, rate: rateB, fish: b.fish, casts: b.casts };
    }
  }
  if (!best) return null;
  return {
    from: cur,
    to: best.to,
    fromFish: a.fish,
    fromCasts: a.casts,
    toFish: best.fish,
    toCasts: best.casts,
    // changes when the picture changes — a dismissed advice does not come back for the same one
    sig: `${cur}>${best.to}:${a.fish}/${a.casts}:${best.fish}/${best.casts}`,
  };
}

// ---------------------------------------------------------------------------
// v4.005 — analysis of the casts per spot, with the arguments behind the advice.
//
// Looked at: all the finished casts since the start of the race (or of the session
// when the start time is not set). Per spot: casts, fish, empty casts, weight, the
// average and the biggest fish and the share of casts that gave a fish.
//
// "Bet on the big fish": when the time left is known (the end of the race is set)
// and a spot gives fish LESS often than the steadiest one, but clearly bigger fish
// (average at least 1.4x), and its weight per cast is still at least 75% of the best
// one, then — with at least 2 casts left — it is worth trying for the bigger fish
// there. The advice is only given when these numbers say so.
export const ANALYSIS_MIN_CASTS = 6;
// v4.016 — the advice comes up BY ITSELF only after at least 20 finished casts and when
// the last 5 casts in a row were empty (the button still opens it any time).
export const AUTO_MIN_CASTS = 20;
export const AUTO_EMPTY_STREAK = 5;
const r2 = (n) => Math.round(n * 100) / 100;

export function spotAnalysis(casts, spotIds, { now = Date.now(), since = null, endTs = null } = {}) {
  const done = (casts || []).filter((c) => c.r !== 0 && (since == null || c.t >= since));
  if (done.length < ANALYSIS_MIN_CASTS) return null;
  const per = spotIds.map((id) => {
    const mine = done.filter((c) => c.s === id);
    const fishList = mine.filter((c) => c.r === 1);
    const weight = fishList.reduce((a, c) => a + (Number(c.w) || 0), 0);
    const max = fishList.reduce((a, c) => Math.max(a, Number(c.w) || 0), 0);
    const fish = fishList.length;
    return {
      id,
      casts: mine.length,
      fish,
      empty: mine.length - fish,
      weight: r2(weight),
      max: r2(max),
      avg: fish > 0 ? r2(weight / fish) : 0,
      p: mine.length > 0 ? fish / mine.length : 0, // share of the casts with a fish
      perCast: mine.length > 0 ? weight / mine.length : 0, // weight per cast
    };
  });
  const firstT = done[0].t;
  const windowMin = Math.max(1, Math.round((now - firstT) / 60000));
  const cycleMin = Math.min(30, Math.max(1, windowMin / done.length));
  const remainingMin = endTs != null && endTs > now ? Math.round((endTs - now) / 60000) : null;
  const castsLeft = remainingMin != null ? Math.floor(remainingMin / cycleMin) : null;

  // the spot with the most weight per cast
  const judged = per.filter((x) => x.casts >= 3);
  const best = judged.reduce((a, x) => (!a || x.perCast > a.perCast ? x : a), null);

  // the steadiest spot (largest share of casts with a fish) and a "big fish" candidate
  const steady = judged.filter((x) => x.fish >= 1).reduce((a, x) => (!a || x.p > a.p ? x : a), null);
  let big = null;
  if (steady && (remainingMin == null || castsLeft >= 2)) {
    for (const x of judged) {
      if (x.id === steady.id || x.fish < 2) continue;
      const rarer = x.p < steady.p * 0.8;
      const bigger = x.avg >= steady.avg * 1.4;
      const worthIt = x.perCast >= steady.perCast * 0.75;
      if (rarer && bigger && worthIt && (!big || x.avg > big.spot.avg)) big = { spot: x, safe: steady };
    }
  }
  const change = spotAdvice(casts, spotIds);
  // the current run of empty casts at the end (any spot); its first cast identifies the
  // moment, so a dismissed advice comes back only after a fish and 5 new empty casts
  let streak = 0;
  for (let k = done.length - 1; k >= 0 && done[k].r === 2; k--) streak++;
  const auto = done.length >= AUTO_MIN_CASTS && streak >= AUTO_EMPTY_STREAK;
  const sig = auto ? `e${done[done.length - streak].i}` : "";
  return {
    windowMin,
    done: done.length,
    per,
    best: best ? best.id : null,
    bestPerCast: best ? r2(best.perCast) : 0,
    cycleMin,
    remainingMin,
    castsLeft,
    big,
    change,
    sig,
    advice: !!(change || big),
    streak,
    auto,
  };
}
