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
// The plugin is reached as window.Capacitor.Plugins.LocalNotifications - the native bridge defines it for the page loaded from
// the site (the wrapper loads https://catchcount.app), no extra package is needed in the web build. In an ordinary browser or the
// installed PWA window.Capacitor does not exist and every function here does nothing.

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

function plugin() {
  try {
    const c = typeof window !== "undefined" ? window.Capacitor : null;
    if (!c || typeof c.isNativePlatform !== "function" || !c.isNativePlatform()) return null;
    const p = c.Plugins && c.Plugins.LocalNotifications;
    return p && typeof p.schedule === "function" ? p : null;
  } catch {
    return null;
  }
}

/** true inside the Android app (the wrapper), false in a browser / the installed PWA */
export function isNativeApp() {
  return !!plugin();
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

async function init(p) {
  if (inited) return inited;
  inited = (async () => {
    try {
      const pending = await p.getPending();
      const list = (pending && pending.notifications) || [];
      if (list.length) await p.cancel({ notifications: list.map((n) => ({ id: n.id })) });
      logEvent(`старт: ${list.length} стари чакащи отменени`);
    } catch (e) {
      logEvent(`старт: getPending грешка ${e && e.message}`);
    }
    try {
      for (const id of OLD_CHANNELS) if (p.deleteChannel) await p.deleteChannel({ id }).catch(() => {});
      await createChannel(p);
    } catch (e) {
      logEvent(`канал: грешка ${e && e.message}`);
    }
    try {
      const perm = await p.requestPermissions();
      logEvent(`известия: ${perm && perm.display}`);
      if (perm && perm.display === "granted" && !read(ASKED_KEY)) {
        write(ASKED_KEY, "1");
        const ex = p.checkExactNotificationSetting ? await p.checkExactNotificationSetting() : null;
        logEvent(`точни аларми: ${ex && ex.exact_alarm}`);
        // Android 12+: exact alarms are a separate setting; it is asked for once (it opens the system screen)
        if (ex && ex.exact_alarm === "denied" && p.changeExactNotificationSetting) await p.changeExactNotificationSetting();
      }
    } catch (e) {
      logEvent(`разрешения: грешка ${e && e.message}`);
    }
  })();
  return inited;
}

async function apply(p, group, wanted) {
  await init(p);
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
      drop.push({ id: e.id }); // still ahead: taken back (the cast ended, the time changed, the timer stopped)
    } else {
      // its moment has come (it rang, or rings right now): left alone, except when its countdown is over - then the signal and
      // what is left of it in the shade go away
      delivered.set(k, { id: e.id, group, slot: e.slot, follow: e.follow, at: e.ts });
    }
  }
  for (const [k, d] of [...delivered]) {
    if (d.group !== group) continue;
    if (d.follow && !alive.has(`${group}|${d.slot}`)) {
      drop.push({ id: d.id });
      delivered.delete(k);
    } else if (!d.follow && d.at < now - 10000) {
      delivered.delete(k); // a stage change / a rod reminder that has rung stays in the shade until the angler taps it
    }
  }
  if (drop.length) {
    try {
      await p.cancel({ notifications: drop });
      logEvent(`${group}: отменени ${drop.length}`);
    } catch (e) {
      logEvent(`${group}: cancel грешка ${e && e.message}`);
    }
  }
  const add = [];
  const ordered = [...wanted].sort((a, b) => a[1].ts - b[1].ts);
  for (const [k, w] of ordered) {
    if (entries.has(k)) continue;
    if (w.ts <= now + 800) continue; // already gone
    if (entries.size + add.length >= MAX_PENDING) break;
    const id = newId();
    entries.set(k, { id, ts: w.ts, slot: w.slot, follow: !!w.follow });
    add.push({
      id,
      title: w.title,
      body: w.body,
      channelId: CHANNEL_LOUD,
      schedule: { at: new Date(w.ts), allowWhileIdle: true },
      autoCancel: true,
      extra: { k },
    });
  }
  if (add.length) {
    try {
      await p.schedule({ notifications: add });
      logEvent(`${group}: насрочени ${add.length}, първият в ${new Date(add[0].schedule.at).toLocaleTimeString("bg-BG")}`);
    } catch (e) {
      logEvent(`${group}: schedule ГРЕШКА ${e && e.message}`);
      for (const n of add) entries.delete(n.extra.k);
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
  const p = plugin();
  if (!p) return;
  const wanted = new Map();
  for (const it of items) wanted.set(`${group}|${it.key}`, it);
  chain = chain.then(() => apply(p, group, wanted)).catch(() => {});
}

// --- for the "Диагностика на сигналите" card --------------------------------------------------------------------------------------

/** the state of everything the signals depend on, as the phone reports it */
export async function diagnose() {
  const p = plugin();
  if (!p) return null;
  await init(p).catch(() => {});
  const out = { native: true, errors: [] };
  const grab = async (name, fn) => {
    try {
      out[name] = await fn();
    } catch (e) {
      out.errors.push(`${name}: ${e && e.message}`);
    }
  };
  await grab("permissions", () => p.checkPermissions());
  await grab("exact", () => p.checkExactNotificationSetting());
  await grab("channels", async () => (await p.listChannels()).channels || []);
  await grab("pending", async () => (await p.getPending()).notifications || []);
  out.log = getAlarmLog();
  out.now = Date.now();
  return out;
}

/** a signal in `sec` seconds that does not depend on the page at all (lock the screen and wait) */
export async function testAlarm(sec = 15) {
  const p = plugin();
  if (!p) return false;
  await init(p);
  const at = Date.now() + sec * 1000;
  try {
    await p.schedule({
      notifications: [
        {
          id: newId(),
          title: "Тест на сигнала",
          body: "Ако чувате това със заключен екран, сигналите работят.",
          channelId: CHANNEL_LOUD,
          schedule: { at: new Date(at), allowWhileIdle: true },
          autoCancel: true,
        },
      ],
    });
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
  const p = plugin();
  if (!p || !p.changeExactNotificationSetting) return null;
  try {
    return await p.changeExactNotificationSetting();
  } catch {
    return null;
  }
}

/** test helper: forgets the state (the harness starts every case from nothing) */
export function __resetNativeAlarms() {
  entries.clear();
  delivered.clear();
  inited = null;
  chain = Promise.resolve();
  logCache = null;
}
