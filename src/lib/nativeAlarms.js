// v7.022 / v7.026 - the signals of the Android app (the Capacitor wrapper, see android-wrapper/ in the repo).
//
// Why: a web page cannot wake a locked phone - the browser freezes it and its timers and audio clock stand still. A real Android
// app can ask the SYSTEM clock to ring (AlarmManager: an exact alarm that is allowed to wake the phone in Doze), and the system
// rings it whether the page is frozen, killed or alive.
//
// How it works (v7.026): in the Android app the SYSTEM gives every signal, always, at its exact moment: a local notification with
// the signal sound and vibration of the "cc-alarm" channel (3 x 880 Hz like the page's own beeps). The page does not beep in the
// app any more: it only keeps the system's schedule right (what is still ahead is handed over, what changed or ended is taken
// back). No guessing whether the page is "in front" or the screen is locked - an earlier version (7.022-7.025) let the page cancel
// the system signal when it thought it was in front, and with the screen locked nothing rang.
// The plugins are reached as window.Capacitor.Plugins.<name> - the native bridge defines them for the page loaded from the site
// (the wrapper loads https://catchcount.app), no extra package is needed in the web build. In an ordinary browser or the installed
// PWA window.Capacitor does not exist and every function here does nothing.
//
// v7.028: two backends. "CatchCountAlarm" (the app's own native plugin, android-wrapper/native/): AlarmManager.setAlarmClock - the
// call of the clock apps, not delayed by Doze - and a receiver that itself plays the sound (alarm audio usage), vibrates and posts a
// silent notification for the lock screen / the watch. It is used whenever it exists. "LocalNotifications" (the Capacitor plugin,
// used by the APKs of 7.022-7.027) stays as the fallback and is still the one that asks for the notifications permission.

import { syncTimerPush } from "@/lib/pushSchedule";

// "cc-alarm": a channel whose sound is played as an ALARM (the wrapper's build step switches the plugin's channel sound from the
// "notification" to the "alarm" audio usage, see android-wrapper/scripts/prepare-android.mjs): it sounds at the alarm volume even when
// the phone is on vibrate / silent, like the alarm clock. (v7.026 used "cc-signal", a notification-volume channel: with the phone on
// vibrate only the vibration came.)
export const CHANNEL_LOUD = "cc-alarm";
const OLD_CHANNELS = ["cc-signal", "cc-info"];
const MAX_PENDING = 60; // the system keeps a few hundred alarms per app, the page only ever needs the next ones
const MOVE_MS = 1500; // a moment that moved by less than this is the same moment (the reminder of a rod is recomputed every second)
const ASKED_KEY = "cc.nativeAlarmsAsked";
const LOG_KEY = "cc.nativeAlarmsLog";
const LOG_MAX = 40;

function cap() {
  try {
    const c = typeof window !== "undefined" ? window.Capacitor : null;
    return c && typeof c.isNativePlatform === "function" && c.isNativePlatform() ? c : null;
  } catch {
    return null;
  }
}

/** the Capacitor "LocalNotifications" plugin (permissions, and the alarms of the old APKs), or null */
function plugin() {
  const c = cap();
  const p = c && c.Plugins && c.Plugins.LocalNotifications;
  return p && typeof p.schedule === "function" ? p : null;
}

/** the app's own "CatchCountAlarm" plugin (setAlarmClock + a receiver that rings by itself), or null (an older APK / a browser) */
function nativePlugin() {
  const c = cap();
  const p = c && c.Plugins && c.Plugins.CatchCountAlarm;
  return p && typeof p.schedule === "function" ? p : null;
}

/** true inside the Android app (the wrapper), false in a browser / the installed PWA */
export function isNativeApp() {
  return !!(nativePlugin() || plugin());
}

// --- a short log (kept on the device) for the "Диагностика на сигналите" card -----------------------------------------------------
let logCache = null;
function readLog() {
  if (logCache) return logCache;
  try {
    logCache = JSON.parse(window.localStorage.getItem(LOG_KEY) || "[]");
    if (!Array.isArray(logCache)) logCache = [];
  } catch {
    logCache = [];
  }
  return logCache;
}
function logEvent(text) {
  const list = readLog();
  list.push({ t: Date.now(), text: String(text).slice(0, 200) });
  while (list.length > LOG_MAX) list.shift();
  try {
    window.localStorage.setItem(LOG_KEY, JSON.stringify(list));
  } catch {
    // no storage
  }
}
export function getAlarmLog() {
  return [...readLog()];
}

// "group|key" -> { id, ts, slot, follow } of what is handed to the system now. The page is the source of truth: it is rebuilt from the
// page's own state, so what an earlier run of the app left pending is cancelled once at the start (see init).
const entries = new Map();
// "group|key" -> { id, group, slot, follow, at } of a signal whose moment has come (it has rung or is about to): a countdown one stays
// in the shade until its countdown is over, the others until the angler taps them
const delivered = new Map();
let nextId = 1000;
let inited = null;
let retryAt = 0; // after a refused schedule the page waits a little before trying again (not every second)
let chain = Promise.resolve(); // the bridge calls go one after the other

function newId() {
  nextId = nextId >= 2000000000 ? 1000 : nextId + 1;
  return nextId;
}

function read(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key, v) {
  try {
    window.localStorage.setItem(key, v);
  } catch {
    // no storage
  }
}

async function createChannel(p) {
  await p.createChannel({
    id: CHANNEL_LOUD,
    name: "Сигнали на таймерите",
    description: "Звук като на будилник и вибрация при край на брояч, етап на състезание и напомняне на въдица",
    importance: 5,
    visibility: 1,
    sound: "signal.wav",
    vibration: true,
  });
}

function backend() {
  return { n: nativePlugin(), ln: plugin() };
}

// --- the two backends behind one small set of calls ----------------------------------------------------------------------------------

/** at = [{ id, ts, title, body }] -> hands them to the system; throws when the system did not take all of them */
async function bkSchedule(b, items) {
  if (b.n) {
    const r = await b.n.schedule({ alarms: items.map((a) => ({ id: a.id, at: a.ts, title: a.title, body: a.body })) });
    if (r && r.mode && r.mode !== "alarmclock") logEvent(`внимание: сигналите са насрочени приблизително (${r.mode}) - няма разрешение за точни аларми`);
    if (r && r.failed) {
      await bkCancel(b, items.map((a) => a.id)).catch(() => {}); // all or nothing: a half-taken batch would ring twice later
      throw new Error(`${r.failed} от ${items.length} не се приеха: ${r.error || "?"}`);
    }
    return;
  }
  await b.ln.schedule({
    notifications: items.map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      channelId: CHANNEL_LOUD,
      schedule: { at: new Date(a.ts), allowWhileIdle: true },
      autoCancel: true,
      extra: { k: a.k },
    })),
  });
}

async function bkCancel(b, ids) {
  if (!ids.length) return;
  if (b.n) await b.n.cancel({ ids });
  else await b.ln.cancel({ notifications: ids.map((id) => ({ id })) });
}

async function init(b) {
  if (inited) return inited;
  inited = (async () => {
    try {
      // what an earlier run of the app left behind goes away: the page is the source of truth
      if (b.n) {
        const r = await b.n.cancelAll();
        logEvent(`старт (родна аларма): ${(r && r.count) || 0} стари чакащи отменени`);
      }
      if (b.ln) {
        const pending = await b.ln.getPending();
        const list = (pending && pending.notifications) || [];
        if (list.length) await b.ln.cancel({ notifications: list.map((n) => ({ id: n.id })) });
        if (!b.n) logEvent(`старт: ${list.length} стари чакащи отменени`);
      }
    } catch (e) {
      logEvent(`старт: грешка ${e && e.message}`);
    }
    if (b.ln && !b.n) {
      try {
        for (const id of OLD_CHANNELS) if (b.ln.deleteChannel) await b.ln.deleteChannel({ id }).catch(() => {});
        await createChannel(b.ln);
      } catch (e) {
        logEvent(`канал: грешка ${e && e.message}`);
      }
    }
    try {
      const perm = b.ln ? await b.ln.requestPermissions() : { display: "granted" };
      logEvent(`известия: ${perm && perm.display}`);
      if (perm && perm.display === "granted" && !read(ASKED_KEY)) {
        write(ASKED_KEY, "1");
        // Android 12+: exact alarms are a separate setting; it is asked for once (it opens the system screen)
        if (b.n) {
          const st = await b.n.getState();
          logEvent(`точни аларми: ${st && st.exactAllowed ? "granted" : "denied"}`);
          if (st && st.exactAllowed === false) await b.n.openSettings({ kind: "exact" });
        } else {
          const ex = b.ln.checkExactNotificationSetting ? await b.ln.checkExactNotificationSetting() : null;
          logEvent(`точни аларми: ${ex && ex.exact_alarm}`);
          if (ex && ex.exact_alarm === "denied" && b.ln.changeExactNotificationSetting) await b.ln.changeExactNotificationSetting();
        }
      }
    } catch (e) {
      logEvent(`разрешения: грешка ${e && e.message}`);
    }
  })();
  return inited;
}

async function apply(b, group, wanted) {
  await init(b);
  const prefix = `${group}|`;
  const drop = [];
  const now = Date.now();
  const alive = new Set([...wanted.values()].map((w) => `${group}|${w.slot}`));
  for (const [k, e] of [...entries]) {
    if (!k.startsWith(prefix)) continue;
    const w = wanted.get(k);
    if (w && Math.abs(w.ts - e.ts) <= MOVE_MS) continue; // the same moment
    entries.delete(k);
    if (e.ts > now + MOVE_MS) {
      drop.push(e.id); // still ahead: taken back (the cast ended, the time changed, the timer stopped)
    } else {
      // its moment has come (it rang, or rings right now): left alone, except when its countdown is over - then the signal and
      // what is left of it in the shade go away
      delivered.set(k, { id: e.id, group, slot: e.slot, follow: e.follow, at: e.ts });
    }
  }
  for (const [k, d] of [...delivered]) {
    if (d.group !== group) continue;
    if (d.follow && !alive.has(`${group}|${d.slot}`)) {
      drop.push(d.id);
      delivered.delete(k);
    } else if (!d.follow && d.at < now - 10000) {
      delivered.delete(k); // a stage change / a rod reminder that has rung stays in the shade until the angler taps it
    }
  }
  if (drop.length) {
    try {
      await bkCancel(b, drop);
      logEvent(`${group}: отменени ${drop.length}`);
    } catch (e) {
      logEvent(`${group}: cancel грешка ${e && e.message}`);
    }
  }
  const add = [];
  const held = now < retryAt;
  const ordered = [...wanted].sort((a, c) => a[1].ts - c[1].ts);
  for (const [k, w] of ordered) {
    if (held) break;
    if (entries.has(k)) continue;
    if (w.ts <= now + 800) continue; // already gone
    if (entries.size + add.length >= MAX_PENDING) break;
    const id = newId();
    entries.set(k, { id, ts: w.ts, slot: w.slot, follow: !!w.follow });
    add.push({ id, ts: w.ts, title: w.title, body: w.body, k });
  }
  if (add.length) {
    try {
      await bkSchedule(b, add);
      logEvent(`${group}: насрочени ${add.length}, първият в ${new Date(add[0].ts).toLocaleTimeString("bg-BG")}`);
    } catch (e) {
      logEvent(`${group}: schedule ГРЕШКА ${e && e.message}`);
      for (const n of add) entries.delete(n.k);
      retryAt = Date.now() + 30000;
    }
  }
}

/**
 * Hands the moments of one group ("alerts" for the competition stages and the spot countdowns, "rods" for the reminders of the rods)
 * to the system. items: [{ key, slot, follow, ts, title, body }] - ts = the moment the signal rings, slot = what the moment belongs to
 * (a countdown / a rod), follow = a countdown (its signals leave the shade when it ends). What is not in the list any more is
 * taken back.
 */
export function syncAlarms(group, items) {
  const b = backend();
  if (!b.n && !b.ln) {
    // v7.031 - a PWA / a browser: the server sends the signals as a push at their moment (when the user turned it on)
    syncTimerPush(group, items);
    return;
  }
  const wanted = new Map();
  for (const it of items) wanted.set(`${group}|${it.key}`, it);
  chain = chain.then(() => apply(b, group, wanted)).catch(() => {});
}

// --- for the "Диагностика на сигналите" card --------------------------------------------------------------------------------------

/**
 * the state of everything the signals depend on, as the phone reports it:
 * { mode: "alarm"|"notifications", notifications, exact, channel: {id, importance, sound, vibration}|null, pending: [{id, at}],
 *   state (the phone's own report: ringer, alarm volume, do-not-disturb, battery) | null, log, errors, now }
 */
export async function diagnose() {
  const b = backend();
  if (!b.n && !b.ln) return null;
  await init(b).catch(() => {});
  const out = { native: true, mode: b.n ? "alarm" : "notifications", errors: [], channel: null, pending: [], state: null };
  const grab = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      out.errors.push(`${name}: ${e && e.message}`);
    }
  };
  if (b.ln) await grab("permissions", async () => { out.notifications = ((await b.ln.checkPermissions()) || {}).display; });
  if (b.n) {
    await grab("state", async () => {
      out.state = await b.n.getState();
      out.exact = out.state.exactAllowed ? "granted" : "denied";
      if (out.state.channelImportance !== undefined && out.state.channelImportance >= 0) out.channel = { id: out.state.channelId || "cc-alarm-shade", importance: out.state.channelImportance, shade: true, vibrates: out.state.channelVibrates };
      if (out.notifications === undefined) out.notifications = out.state.notificationsEnabled ? "granted" : "denied";
    });
    await grab("pending", async () => { out.pending = ((await b.n.pending()).alarms || []).map((a) => ({ id: a.id, at: a.at })).sort((x, y) => x.at - y.at); });
  } else {
    await grab("exact", async () => { out.exact = ((await b.ln.checkExactNotificationSetting()) || {}).exact_alarm; });
    await grab("channels", async () => {
      const list = (await b.ln.listChannels()).channels || [];
      out.channel = list.find((c) => c.id === CHANNEL_LOUD) || list.find((c) => c.id === "cc-signal") || null;
    });
    await grab("pending", async () => {
      out.pending = ((await b.ln.getPending()).notifications || [])
        .map((n) => ({ id: n.id, at: n.schedule && n.schedule.at ? new Date(n.schedule.at).getTime() : 0 }))
        .sort((x, y) => x.at - y.at);
    });
  }
  out.log = getAlarmLog();
  out.now = Date.now();
  return out;
}

/** a signal in `sec` seconds that does not depend on the page at all (lock the screen and wait) */
export async function testAlarm(sec = 15) {
  const b = backend();
  if (!b.n && !b.ln) return false;
  await init(b);
  const at = Date.now() + sec * 1000;
  try {
    await bkSchedule(b, [{ id: newId(), ts: at, title: "Тест на сигнала", body: "Ако чувате това със заключен екран, сигналите работят.", k: "test" }]);
    logEvent(`тест: насрочен за ${new Date(at).toLocaleTimeString("bg-BG")}`);
    return true;
  } catch (e) {
    logEvent(`тест: ГРЕШКА ${e && e.message}`);
    return false;
  }
}

export async function askNotificationPermission() {
  const p = plugin();
  if (!p) return null;
  try {
    return await p.requestPermissions();
  } catch {
    return null;
  }
}

/** opens the system screen of the "exact alarms" permission (Android 12+) */
export async function openExactAlarmSettings() {
  const b = backend();
  try {
    if (b.n) return await b.n.openSettings({ kind: "exact" });
    if (b.ln && b.ln.changeExactNotificationSetting) return await b.ln.changeExactNotificationSetting();
  } catch {
    // no such screen on this phone
  }
  return null;
}

/** opens a system screen: "battery" (the list of the apps without battery limits) or "notifications" (the app's own). Only with the native plugin. */
export async function openSystemSettings(kind) {
  const n = nativePlugin();
  if (!n) return null;
  try {
    return await n.openSettings({ kind });
  } catch {
    return null;
  }
}

/** test helper: forgets the state (the harness starts every case from nothing) */
export function __resetNativeAlarms() {
  entries.clear();
  delivered.clear();
  inited = null;
  retryAt = 0;
  chain = Promise.resolve();
  logCache = null;
}
