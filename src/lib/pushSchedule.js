// v7.031 - the signals of the PWA with a locked screen, sent by the SERVER at their exact moment as a Web Push.
//
// Why: the page of a PWA is frozen with the screen locked, its timers and audio clock stand still, so nothing rings at the moment
// of a counter / a stage / a rod reminder. The app hands the moments to the server (POST /api/push/schedule); a Supabase Cron job
// calls POST /api/push/due every few seconds and the server sends the push at the moment (server/lib/pushSchedule.ts); the service
// worker (public/sw.js, kind "timer") shows it with the vibration. The push uses the tag of the page's own notification, so when
// the page is alive it replaces it instead of adding a second one.
//
// It is a choice of the user (Настройки): off by default. Only a PWA / a browser uses it - the Android app has its own alarm clock
// (lib/nativeAlarms.js), which calls syncTimerPush never.
import { base44 } from "@/api/base44Client";
import { enablePush, pushStatus, pushSupported } from "@/lib/pushClient";

const FLAG_KEY = "cc.timerPush";
const MOVE_MS = 1500; // a moment that moved by less than this is the same one (the reminder of a rod is recomputed every second)
const SEND_DELAY_MS = 1500; // changes of a few moments in a row go in one request
const MIN_AHEAD_MS = 1000; // what is about to ring this second is the page's own business
const MAX_ITEMS = 60;
const GROUPS = ["alerts", "rods"];

const wanted = new Map(); // group -> [{ key, ts, title, body, tag }] the last list the page gave
const sentSets = new Map(); // group -> Map(key -> { ts, title, body, tag }) what the server has
const timers = new Map(); // group -> timeout id
const listeners = new Set();
let lastError = "";
let lastOkAt = 0;
let generation = 0; // a change of the setting while a request is on its way

export function timerPushEnabled() {
  try {
    return window.localStorage.getItem(FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

function setFlag(on) {
  try {
    if (on) window.localStorage.setItem(FLAG_KEY, "1");
    else window.localStorage.removeItem(FLAG_KEY);
  } catch {
    // no storage
  }
}

export function timerPushInfo() {
  const sent = {};
  for (const g of GROUPS) sent[g] = (sentSets.get(g) || new Map()).size;
  return { enabled: timerPushEnabled(), supported: pushSupported(), lastError, lastOkAt, sent };
}

export function onTimerPushChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // a listener must not break the sending
    }
  }
}

async function endpointOfDevice() {
  if (!pushSupported() || typeof Notification === "undefined" || Notification.permission !== "granted") return null;
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 4000))]);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub ? sub.endpoint : null;
}

/** the same list as the server has? (same keys, moments within MOVE_MS, same text) */
function sameSet(list, sent) {
  if (list.length !== sent.size) return false;
  for (const it of list) {
    const o = sent.get(it.key);
    if (!o || Math.abs(o.ts - it.ts) >= MOVE_MS || o.title !== it.title || o.body !== it.body || o.tag !== it.tag) return false;
  }
  return true;
}

async function flush(group) {
  timers.delete(group);
  if (!timerPushEnabled()) return;
  const gen = generation;
  const now = Date.now();
  const list = (wanted.get(group) || []).filter((it) => it.ts > now + MIN_AHEAD_MS).sort((a, b) => a.ts - b.ts).slice(0, MAX_ITEMS);
  // What this page has handed over before (undefined = nothing yet since the page was loaded). The server may still hold the moments of an
  // EARLIER page (a reload, an update, an app that was closed and opened again): the first time a group is synced in this page it is sent
  // even when it is empty, otherwise a counter that was reset in between would keep ringing from the server.
  const known = sentSets.get(group);
  if (known && sameSet(list, known)) return;
  const sent = known || new Map();
  const endpoint = await endpointOfDevice().catch(() => null);
  if (!endpoint || gen !== generation) return;
  // what did not move keeps the moment the server already has (a moment is the same one when it moved by less than MOVE_MS)
  const items = list.map((it) => {
    const o = sent.get(it.key);
    return o && Math.abs(o.ts - it.ts) < MOVE_MS ? { ...it, ts: o.ts } : it;
  });
  try {
    await base44.push.schedule(endpoint, group, items.map((it) => ({ key: it.key, at: it.ts, title: it.title, body: it.body, tag: it.tag })), Date.now());
    if (gen !== generation) return;
    sentSets.set(group, new Map(items.map((it) => [it.key, it])));
    lastError = "";
    lastOkAt = Date.now();
  } catch (e) {
    lastError = (e && e.message) || "error";
    // tried again at the next change of the list; nothing is lost - the page still beeps by itself
  }
  emit();
}

function later(group, ms = SEND_DELAY_MS) {
  if (timers.has(group)) return;
  timers.set(group, setTimeout(() => flush(group).catch(() => {}), ms));
}

/**
 * Called by syncAlarms() (lib/nativeAlarms.js) with the moments of one group: [{ key, ts, title, body, tag }]. Does nothing unless
 * the user turned the "signals from the server" on. A group that ends (an empty list) is told to the server too.
 */
export function syncTimerPush(group, items) {
  if (!GROUPS.includes(group)) return;
  wanted.set(
    group,
    (items || []).map((it) => ({ key: String(it.key), ts: it.ts, title: it.title || "", body: it.body || "", tag: it.tag || "" })),
  );
  if (!timerPushEnabled()) return;
  later(group);
}

/**
 * Turns the signals from the server on or off (from a tap in Настройки). On: asks for the notifications permission and
 * subscribes the device, then hands over what the page has now. Returns { ok, status }.
 */
export async function setTimerPush(on) {
  generation++;
  if (!on) {
    // the server forgets what it had for this device
    const endpoint = await endpointOfDevice().catch(() => null);
    setFlag(false);
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    if (endpoint) {
      for (const g of [...GROUPS, "test"]) await base44.push.schedule(endpoint, g, []).catch(() => {});
    }
    sentSets.clear();
    lastError = "";
    emit();
    return { ok: true, status: await pushStatus().catch(() => "off") };
  }
  const status = await enablePush({ ask: true });
  if (status !== "on") {
    emit();
    return { ok: false, status };
  }
  setFlag(true);
  sentSets.clear();
  for (const g of GROUPS) later(g, 200);
  emit();
  return { ok: true, status };
}

/** a test signal in `seconds` (group "test"): lock the screen and wait. Returns the moment it will come. */
export async function scheduleTestPush(seconds = 20) {
  const status = await enablePush({ ask: true });
  if (status !== "on") throw new Error(status === "denied" ? "denied" : "unsupported");
  const endpoint = await endpointOfDevice();
  if (!endpoint) throw new Error("no subscription");
  const t = Date.now();
  const at = t + seconds * 1000;
  // the second argument "now" is the clock of this phone: the server counts the moment from it, so a phone whose clock is off still gets it on time
  await base44.push.schedule(endpoint, "test", [{ key: `test${at}`, at, title: "CatchCount", body: "", tag: "catchcount-timer-test" }], t);
  return at;
}

// for the tests
export function __resetTimerPush() {
  generation++;
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  wanted.clear();
  sentSets.clear();
  lastError = "";
  lastOkAt = 0;
}

/**
 * The check in Настройки: asks the server what it knows about this device (known? cron secret set? what happened to the latest moments?) and
 * sends one push RIGHT NOW. Returns the lines to show (Bulgarian: it is a diagnostic text).
 */
export async function diagnoseTimerPush() {
  const lines = [];
  const status = await pushStatus().catch(() => "off");
  lines.push(`Известия на устройството: ${status === "on" ? "включени" : status === "denied" ? "ЗАБРАНЕНИ от телефона/браузъра" : status === "unsupported" ? "не се поддържат" : "изключени"}`);
  lines.push(`Сигнали от сървъра в тази страница: ${timerPushEnabled() ? "включени" : "ИЗКЛЮЧЕНИ"}`);
  const endpoint = await endpointOfDevice().catch(() => null);
  if (!endpoint) {
    lines.push("Устройството няма абонамент за известия (натиснете Изключи, после Включи).");
    return lines;
  }
  const d = await base44.push.diagnose(endpoint, true);
  lines.push(`Устройството е познато на сървъра: ${d.device ? "да" : "НЕ (натиснете Изключи, после Включи)"}`);
  lines.push(`Тайната на сървъра (PUSH_CRON_SECRET): ${d.secretSet ? "зададена" : "НЕ Е зададена във Vercel"}`);
  if (d.direct !== undefined) {
    const ok = typeof d.direct === "number" && d.direct >= 200 && d.direct < 300;
    lines.push(`Известие веднага от сървъра: ${ok ? `изпратено (HTTP ${d.direct}) - трябва да го видите сега` : `НЕУСПЕХ (${d.direct})`}`);
  }
  const rows = Array.isArray(d.rows) ? d.rows : [];
  if (rows.length === 0) lines.push("Последни насрочени сигнали: няма");
  for (const r of rows) {
    const ahead = r.due_in_s > 0;
    const when = ahead ? `след ${Math.round(r.due_in_s)} s` : `преди ${Math.round(-r.due_in_s)} s`;
    let what;
    if (r.claimed_after_due_s === null || r.claimed_after_due_s === undefined) what = ahead ? "още чака" : "cron-ът НЕ го е взел";
    else what = `взет от сървъра ${Math.abs(Math.round(r.claimed_after_due_s))} s ${r.claimed_after_due_s <= 0 ? "преди" : "след"} момента${r.result ? "; " + r.result : ""}`;
    lines.push(`- ${r.grp}, ${when}: ${what}`);
  }
  return lines;
}
