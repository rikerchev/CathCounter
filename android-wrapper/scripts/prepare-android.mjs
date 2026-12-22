// Подготвя генерирания Android проект (след `npx cap add android`): разрешения, звук на сигнала, икона на известията и икони на приложението.
// Пуска се от работния процес .github/workflows/android-apk.yml; може и на ръка: `npm run prepare-android`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const android = path.join(root, "android");
const main = path.join(android, "app", "src", "main");
const res = path.join(main, "res");
const iconSrc = path.resolve(root, "..", "public", "icon-512.png");

if (!fs.existsSync(main)) {
  console.error("Няма android/ - първо пуснете: npx cap add android");
  process.exit(1);
}

// 1. разрешения -------------------------------------------------------------------------------------------------------------------
const manifestPath = path.join(main, "AndroidManifest.xml");
let manifest = fs.readFileSync(manifestPath, "utf8");
const perms = [
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  // точни аларми: на Android 12-12L се дава от настройките (приложението го пита веднъж), от Android 13 - USE_EXACT_ALARM (за тестове
  // извън Google Play; за публикуване в Play е нужна декларация за будилник/таймер)
  '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />',
  '<uses-permission android:name="android.permission.USE_EXACT_ALARM" />',
  '<uses-permission android:name="android.permission.VIBRATE" />',
  '<uses-permission android:name="android.permission.WAKE_LOCK" />',
  '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
  '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
  '<uses-feature android:name="android.hardware.location.gps" android:required="false" />',
];
const marker = '<uses-permission android:name="android.permission.INTERNET" />';
if (!manifest.includes(marker)) throw new Error("В манифеста няма INTERNET - шаблонът на Capacitor се е променил");
for (const line of perms) {
  const name = /android:name="([^"]+)"/.exec(line)[1];
  if (!manifest.includes(`android:name="${name}"`)) manifest = manifest.replace(marker, `${marker}\n    ${line}`);
}
fs.writeFileSync(manifestPath, manifest);

// 1б. звукът на канала да се пуска като БУДИЛНИК (не като известие): така се чува с телефон на вибрация/без звук (като будилника) -----------
// Приставката @capacitor/local-notifications създава канала със звук с употреба USAGE_NOTIFICATION; тук това се сменя с USAGE_ALARM.
const chanJava = path.join(
  root,
  "node_modules/@capacitor/local-notifications/android/src/main/java/com/capacitorjs/plugins/localnotifications/NotificationChannelManager.java",
);
if (!fs.existsSync(chanJava)) throw new Error("Няма NotificationChannelManager.java - инсталирайте пакетите (npm ci)");
let chan = fs.readFileSync(chanJava, "utf8");
if (!chan.includes("AudioAttributes.USAGE_ALARM")) {
  const from = ".setUsage(AudioAttributes.USAGE_NOTIFICATION)";
  if (chan.split(from).length !== 2) throw new Error("Очаквана е точно една употреба USAGE_NOTIFICATION в NotificationChannelManager.java");
  chan = chan.replace(from, ".setUsage(AudioAttributes.USAGE_ALARM)");
  fs.writeFileSync(chanJava, chan);
}

// 1в. родната аларма (v7.028): приставката CatchCountAlarm + приемникът AlarmReceiver, ПО-НАДЕЖДНИ от известията на приставката -------------
// Алармата се насрочва със setAlarmClock (като будилник - Doze не я бави), а приемникът сам пуска звука (USAGE_ALARM) и вибрацията.
const config = JSON.parse(fs.readFileSync(path.join(root, "capacitor.config.json"), "utf8"));
const pkg = config.appId;
if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg || "")) throw new Error("Невалиден appId в capacitor.config.json: " + pkg);
const javaDir = path.join(main, "java", ...pkg.split("."));
fs.mkdirSync(javaDir, { recursive: true });
for (const f of ["AlarmCore", "AlarmReceiver", "CatchCountAlarmPlugin", "MainActivity"]) {
  const tpl = fs.readFileSync(path.join(root, "native", `${f}.java`), "utf8");
  fs.writeFileSync(path.join(javaDir, `${f}.java`), tpl.replaceAll("__PACKAGE__", pkg));
}
manifest = fs.readFileSync(manifestPath, "utf8");
if (!manifest.includes("AlarmReceiver")) {
  if (!manifest.includes("</application>")) throw new Error("В манифеста няма </application>");
  manifest = manifest.replace("</application>", `    <receiver android:name="${pkg}.AlarmReceiver" android:exported="false" />\n    </application>`);
  fs.writeFileSync(manifestPath, manifest);
}

// 2. звукът на сигнала: 3 x 880 Hz по 0,8 s през 0,3 s (както в приложението) --------------------------------------------------------
function signalWav() {
  const rate = 22050;
  const beep = 0.8;
  const gap = 0.3;
  const total = 3 * beep + 2 * gap;
  const n = Math.round(total * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const k = Math.floor(t / (beep + gap));
    const local = t - k * (beep + gap);
    let env = 0;
    if (k < 3 && local < beep) env = Math.min(local / 0.02, 1) * Math.max(0, 1 - local / beep);
    const v = Math.sin(2 * Math.PI * 880 * t) * env * 0.85;
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}
fs.mkdirSync(path.join(res, "raw"), { recursive: true });
fs.writeFileSync(path.join(res, "raw", "signal.wav"), signalWav());

// 3. малката икона на известията (само форма, бяла) -----------------------------------------------------------------------------------
fs.mkdirSync(path.join(res, "drawable"), { recursive: true });
fs.writeFileSync(
  path.join(res, "drawable", "ic_stat_catchcount.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M3,12c2.5,-4 6,-6 10,-6c3,0 5.2,1.6 6.6,3.4L23,7v10l-3.4,-2.4C18.2,16.4 16,18 13,18C9,18 5.5,16 3,12zM16,11.2a1,1 0,1 0,2 0a1,1 0,1 0,-2 0z" />
</vector>
`,
);

// 4. иконите на приложението (стари PNG за всички версии; адаптивната икона на шаблона се маха) --------------------------------------------
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
fs.rmSync(path.join(res, "mipmap-anydpi-v26"), { recursive: true, force: true });
for (const [dpi, px] of Object.entries(sizes)) {
  const dir = path.join(res, `mipmap-${dpi}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (/^ic_launcher/.test(f)) fs.rmSync(path.join(dir, f));
  const square = await sharp(iconSrc).resize(px, px).png().toBuffer();
  fs.writeFileSync(path.join(dir, "ic_launcher.png"), square);
  const mask = Buffer.from(`<svg width="${px}" height="${px}"><circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}"/></svg>`);
  fs.writeFileSync(path.join(dir, "ic_launcher_round.png"), await sharp(square).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer());
}
console.log("Android проектът е подготвен.");
