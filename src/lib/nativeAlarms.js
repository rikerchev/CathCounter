// v7.022 - the signals of the Android app (the Capacitor wrapper, see android-wrapper/ in the repo).
//
// Why: a web page cannot wake a locked phone - the browser freezes it and its timers and audio clock stand still. A real Android
// app can ask the SYSTEM clock to ring (AlarmManager: an exact alarm that is allowed to wake the phone in Doze), and the system
// rings it whether the page is frozen, killed or alive.
//
// How it fits with the page's own signals (lib/beep.js, hooks/useCompetitionAlerts.js, hooks/useRodTimerMonitor.js):
//  - every moment the page is going to sound is ALSO handed to the system as a local notification (with the signal sound and
//    vibration of the "cc-signal" channel), but BACKUP_MS (2 s) LATER;
//  - if the page is alive it sounds on time and calls alarmFired(): the backup is cancelled (so nothing sounds twice) and a quiet
//    notification (no sound) is shown instead - the WebView cannot show the web one;
//  - if the page is frozen nothing cancels the backup and the system rings 2 s late.
// The plugin is reached as window.Capacitor.Plugins.LocalNotifications - the native bridge defines it for the page loaded from
// the site (the wrapper loads https://catchcount.app), no extra package is needed in the web build. In an ordinary browser or the
// installed PWA window.Capacitor does not exist and every function here does nothing.

export const BACKUP_MS = 2000;
export const CHANNEL_LOUD = "cc-signal";
export const CHANNEL_QUIET = "cc-info";
const MAX_PENDING = 60; // the system keeps a few hundred alarms per app, the page only ever needs the next ones
const MOVE_MS = 1500; // a moment that moved by less than this is the same moment (the reminder of a rod is recomputed every second)
const ASKED_KEY = "cc.nativeAlarmsAsked";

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

/**
 * Is the page in front of the angler right now (visible AND focused)? A locked screen, another app or the shade pulled down make it
 * false. In the Android app that decides who gives the signal: in front, the page's own beeps (and the backup is cancelled); otherwise
 * the system alarm with its sound and vibration - the page's audio cannot be relied on with the screen locked.
 */
export function pageInForeground() {
  try {
    return !document.hidden && (typeof document.hasFocus !== "function" || document.hasFocus());
  } catch {
    return true;
  }
}

/** true inside the Android app (the wrapper), false in a browser / the installed PWA */
export function isNativeApp() {
  return !!plugin();
}

// "group|slot" -> { id, group, follow } of the quiet notification that shows what the page itself sounded (one per countdown / reminder
// / stage: the next one replaces it; `follow` ones are taken away when their countdown is over).
const quiet = new Map();
// "group|key" -> { id, group, slot, follow, at } of a signal whose moment has come: a countdown one stays in the shade until its countdown is
// over, the others until the angler taps them
const delivered = new Map();
// "group|key" -> { id, ts } of what is handed to the system now. The page is the source of truth: it is rebuilt from the page's own
// state, so what an earlier run of the app left pending is cancelled once at the start (see init).
const entries = new Map();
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

async function init(p) {
  if (inited) return inited;
  inited = (async () => {
    try {
      const pending = await p.getPending();
      const list = (pending && pending.notifications) || [];
      if (list.length) await p.cancel({ notifications: list.map((n) => ({ id: n.id })) });
    } catch {
      // nothing pending / not supported
    }
    try {
      await p.createChannel({
        id: CHANNEL_LOUD,
        name: "Сигнали на таймерите",
        description: "Звук и вибрация при край на брояч, етап на състезание и напомняне на въдица",
        importance: 5,
        visibility: 1,
        sound: "signal.wav",
        vibration: true,
      });
      await p.createChannel({
        id: CHANNEL_QUIET,
        name: "Съобщения без звук",
        description: "Тихо съобщение, когато приложението само е подало сигнала",
        importance: 3,
        visibility: 1,
        vibration: false,
      });
    } catch {
      // channels exist already / older Android
    }
    try {
      const perm = await p.requestPermissions();
      if (perm && perm.display === "granted" && !read(ASKED_KEY)) {
        write(ASKED_KEY, "1");
        const ex = p.checkExactNotificationSetting ? await p.checkExactNotificationSetting() : null;
        // Android 12+: exact alarms are a separate setting; it is asked for once (it opens the system screen)
        if (ex && ex.exact_alarm === "denied" && p.changeExactNotificationSetting) await p.changeExactNotificationSetting();
      }
    } catch {
      // the permission was refused: the alarms are then simply not shown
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
    if (w && Math.abs(w.ts + BACKUP_MS - e.ts) <= MOVE_MS) continue; // the same moment
    entries.delete(k);
    if (e.ts - BACKUP_MS > now + MOVE_MS) {
      drop.push({ id: e.id }); // the page's moment is still ahead: taken back (the cast ended, the time changed, the timer stopped)
    } else {
      // The page's moment has come: the page sounds it itself and, when it is in front, takes the backup back with alarmFired().
      // Here the backup is left alone - the page may be in the background / frozen, and then the system must ring it - except when
      // the countdown is over (the signal and what is left of it in the shade go away).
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
  // the quiet notification of a countdown goes when the countdown is over
  for (const [slot, q] of [...quiet]) {
    if (q.group === group && q.follow && !alive.has(slot)) {
      drop.push({ id: q.id });
      quiet.delete(slot);
    }
  }
  if (drop.length) await p.cancel({ notifications: drop });
  const add = [];
  const ordered = [...wanted].sort((a, b) => a[1].ts - b[1].ts);
  for (const [k, w] of ordered) {
    if (entries.has(k)) continue;
    const at = w.ts + BACKUP_MS;
    if (at <= now + 800) continue; // already gone: the page's own catch-up handles it
    if (entries.size + add.length >= MAX_PENDING) break;
    const id = newId();
    entries.set(k, { id, ts: at, slot: w.slot, follow: !!w.follow });
    add.push({
      id,
      title: w.title,
      body: w.body,
      channelId: CHANNEL_LOUD,
      schedule: { at: new Date(at), allowWhileIdle: true },
      autoCancel: true,
      extra: { k },
    });
  }
  if (add.length) {
    try {
      await p.schedule({ notifications: add });
    } catch {
      for (const n of add) entries.delete(n.extra.k);
    }
  }
}

/**
 * Hands the moments of one group ("alerts" for the competition stages and the spot countdowns, "rods" for the reminders of the rods)
 * to the system. items: [{ key, slot, ts, title, body }] - ts = the moment the PAGE sounds it, slot = what its quiet notification is called. What is not in the list any more is cancelled.
 */
export function syncAlarms(group, items) {
  const p = plugin();
  if (!p) return;
  const wanted = new Map();
  for (const it of items) wanted.set(`${group}|${it.key}`, it);
  chain = chain.then(() => apply(p, group, wanted)).catch(() => {});
}

/**
 * The page sounded this moment itself (on time, or caught up late): the backup is cancelled and, when `info` is given, a quiet
 * notification (info: { title, body, slot, follow }) shows it in the shade / on the lock screen.
 */
export function alarmFired(group, key, info) {
  const p = plugin();
  if (!p) return;
  chain = chain
    .then(async () => {
      await init(p);
      const k = `${group}|${key}`;
      const e = entries.get(k) || delivered.get(k);
      if (e) {
        entries.delete(k);
        delivered.delete(k);
        await p.cancel({ notifications: [{ id: e.id }] });
      }
      if (info) {
        const slot = `${group}|${info.slot || key}`;
        let q = quiet.get(slot);
        if (!q) {
          q = { id: newId(), group, follow: !!info.follow };
          quiet.set(slot, q);
        }
        await p.schedule({
          notifications: [
            {
              id: q.id,
              title: info.title,
              body: info.body,
              channelId: CHANNEL_QUIET,
              schedule: { at: new Date(Date.now() + 500), allowWhileIdle: true },
              autoCancel: true,
            },
          ],
        });
      }
    })
    .catch(() => {});
}

/** test helper: forgets the state (the harness starts every case from nothing) */
export function __resetNativeAlarms() {
  entries.clear();
  quiet.clear();
  delivered.clear();
  inited = null;
  chain = Promise.resolve();
}
