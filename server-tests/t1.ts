import { sql } from "../server/db.js";
import { cleanItems, saveSchedule, runDue, __resetPushSchedule, LOOK_AHEAD_S } from "../server/lib/pushSchedule.js";
import { ensurePushTables } from "../server/lib/webPush.js";
import { seedPushUsers } from "./_users.js";
await seedPushUsers();
let ok = 0, bad = 0;
const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, x === undefined ? "" : JSON.stringify(x).slice(0, 600)); } };
const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
const EP1 = "https://fcm.googleapis.com/fcm/send/AAA1", EP2 = "https://fcm.googleapis.com/fcm/send/BBB2", EP3 = "https://fcm.googleapis.com/fcm/send/CCC3";

await ensurePushTables(); await sql`DELETE FROM push_subscriptions`; await sql`DELETE FROM scheduled_pushes`;
for (const [u, e] of [[A, EP1], [A, EP2], [B, EP3]]) await sql`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (${u}, ${e}, 'p', 'a')`;

// ---- cleanItems
const now = Date.now();
const raw = [
  { key: "k1", at: now + 5000, title: "T1", body: "B1", tag: "catchcount-comp-countdown" },
  { key: "k1", at: now + 6000, title: "dup", body: "" },                // duplicate key
  { key: "past", at: now - 10000, title: "old" },                       // gone
  { key: "far", at: now + 40 * 3600 * 1000, title: "far" },             // too far
  { key: "", at: now + 1000, title: "nokey" },
  { key: "k2", at: now + 1000, title: "  " },                           // no title
  { key: "k3", at: "x", title: "nan" },
  { key: "k4", at: now - 1000, title: "x".repeat(500), body: "y".repeat(900), tag: "bad tag<script>" },
  null, 5, "s",
];
const c = cleanItems(raw, now);
chk("clean: keeps only valid, de-duplicated items", c.map((i) => i.key).join() === "k1,k4", c.map((i) => i.key));
chk("clean: title 120, body 300, tag sanitised", c[1].title.length === 120 && c[1].body.length === 300 && c[1].tag === "badtagscript", c[1]);
chk("clean: not an array -> []", cleanItems("x").length === 0 && cleanItems(null).length === 0);
chk("clean: at most 60", cleanItems(Array.from({ length: 100 }, (_, i) => ({ key: "i" + i, at: now + 1000, title: "t" })), now).length === 60);

// ---- saveSchedule
chk("save: a device of another user -> null", (await saveSchedule(B, EP1, "alerts", cleanItems([{ key: "x", at: now + 9000, title: "t" }], now))) === null);
chk("save: unknown device -> null", (await saveSchedule(A, "https://fcm.googleapis.com/none", "alerts", [])) === null);
const mk = (keys: string[], base: number) => cleanItems(keys.map((k, i) => ({ key: k, at: base + i * 1000, title: "T " + k, body: "b", tag: "tg" })), Date.now());
let T = Date.now();
chk("save: 3 items stored", (await saveSchedule(A, EP1, "alerts", mk(["a", "b", "c"], T + 60000)))?.count === 3);
let rows = await sql`SELECT key FROM scheduled_pushes WHERE endpoint = ${EP1} AND grp = 'alerts' ORDER BY key`;
chk("save: rows a,b,c", rows.map((r) => r.key).join() === "a,b,c", rows);
await saveSchedule(A, EP1, "alerts", mk(["b", "d"], T + 60000));
rows = await sql`SELECT key FROM scheduled_pushes WHERE endpoint = ${EP1} AND grp = 'alerts' ORDER BY key`;
chk("save: the new set replaces the old (b,d)", rows.map((r) => r.key).join() === "b,d", rows);
await saveSchedule(A, EP1, "rods", mk(["r1"], T + 60000));
await saveSchedule(A, EP2, "alerts", mk(["a"], T + 60000));
await saveSchedule(A, EP1, "alerts", []);
rows = await sql`SELECT endpoint, grp, key FROM scheduled_pushes ORDER BY endpoint, grp, key`;
chk("save: an empty set clears only its own group and device", rows.length === 2 && rows.some((r) => r.endpoint === EP1 && r.grp === "rods") && rows.some((r) => r.endpoint === EP2 && r.grp === "alerts"), rows);
await sql`DELETE FROM scheduled_pushes`;

// ---- runDue with a fake push service and clock
const sent: { ep: string; msg: any; at: number }[] = [];
const sleeps: number[] = [];
let status = 201;
const hooks = (stat = () => status) => ({
  send: async (sub: any, msg: any) => { sent.push({ ep: sub.endpoint, msg, at: Date.now() }); return stat(); },
  sleep: async (ms: number) => { sleeps.push(ms); },
});
T = Date.now();
await saveSchedule(A, EP1, "alerts", cleanItems([
  { key: "soon", at: T + 3000, title: "Soon", body: "b1", tag: "catchcount-spot-1" },
  { key: "later", at: T + 20000, title: "Later" },
], T));
await saveSchedule(A, EP2, "alerts", cleanItems([{ key: "soon", at: T + 3000, title: "Soon", body: "b1" }], T)); // another device, same moment
await saveSchedule(B, EP3, "rods", cleanItems([{ key: "rod1", at: T + 5000, title: "Rod" }], T));
let r = await runDue(hooks());
chk("due: claims what is within the look-ahead (3 rows), not the later one", r.claimed === 3 && r.sent === 3, r);
chk("due: payload kind=timer with text, tag and url", sent.some((s) => s.ep === EP1 && s.msg.kind === "timer" && s.msg.title === "Soon" && s.msg.tag === "catchcount-spot-1" && s.msg.url === "/"), sent[0]);
chk("due: default tag when none", sent.find((s) => s.ep === EP3)?.msg.tag === "catchcount-timer");
chk("due: waits until ~400 ms before each moment (3 s and 5 s; the fake sleep does not move the clock), the same moment once", sleeps.length === 2 && Math.abs(sleeps[0] - 2600) < 300 && Math.abs(sleeps[1] - 4600) < 300, sleeps);
rows = await sql`SELECT key, sent_at IS NOT NULL AS done FROM scheduled_pushes ORDER BY key`;
chk("due: claimed rows are marked sent, the later one is not", rows.filter((x) => x.done).length === 3 && rows.find((x) => x.key === "later")?.done === false, rows);
const before = sent.length;
r = await runDue(hooks());
chk("due: a second call does not send them again", sent.length === before && r.claimed === 0, r);

// concurrency: two calls at once never send the same moment twice
await sql`DELETE FROM scheduled_pushes`; sent.length = 0;
T = Date.now();
await saveSchedule(A, EP1, "alerts", cleanItems(Array.from({ length: 5 }, (_, i) => ({ key: "m" + i, at: T + 2000 + i * 100, title: "M" + i })), T));
await Promise.all([runDue(hooks()), runDue(hooks()), runDue(hooks())]);
chk("due: three calls at once send each moment exactly once", sent.length === 5 && new Set(sent.map((s) => s.msg.title)).size === 5, sent.length);

// stale / gone devices / failures
await sql`DELETE FROM scheduled_pushes`; sent.length = 0;
T = Date.now();
await saveSchedule(A, EP1, "alerts", cleanItems([{ key: "x", at: T + 1000, title: "X" }], T));
await sql`UPDATE scheduled_pushes SET due_at = now() - interval '3 minutes'`;
r = await runDue(hooks());
chk("due: a claimed moment that is 3 min late is dropped as stale (not sent)", r.claimed === 1 && r.stale === 1 && sent.length === 0, r);
await saveSchedule(A, EP1, "alerts", cleanItems([{ key: "y", at: T + 2000, title: "Y" }], T));
status = 410;
r = await runDue(hooks(() => 410));
chk("due: 410 removes the subscription and its rows", r.removed === 1 && (await sql`SELECT 1 FROM push_subscriptions WHERE endpoint = ${EP1}`).length === 0 && (await sql`SELECT 1 FROM scheduled_pushes WHERE endpoint = ${EP1}`).length === 0, r);
await sql`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (${A}, ${EP1}, 'p', 'a')`;
await saveSchedule(A, EP1, "alerts", cleanItems([{ key: "z", at: T + 2000, title: "Z" }], T));
r = await runDue(hooks(() => 500));
chk("due: 500 is counted as failed, nothing removed", r.failed === 1 && r.removed === 0, r);
await saveSchedule(A, EP1, "alerts", cleanItems([{ key: "w", at: T + 2000, title: "W" }], T));
r = await runDue({ send: async () => { throw new Error("net down"); }, sleep: async () => {} });
chk("due: an exception of the push service is counted as failed", r.failed === 1, r);

// resend semantics of saveSchedule
await sql`DELETE FROM scheduled_pushes`;
T = Date.now();
const it = cleanItems([{ key: "rod1", at: T + 2000, title: "R" }], T);
await saveSchedule(A, EP1, "rods", it);
await runDue(hooks(() => 201));
await saveSchedule(A, EP1, "rods", it); // the page repeats the same moment
chk("save: the same moment repeated after it was sent stays sent", (await sql`SELECT sent_at FROM scheduled_pushes WHERE key = 'rod1'`)[0].sent_at !== null);
await saveSchedule(A, EP1, "rods", cleanItems([{ key: "rod1", at: T + 600000, title: "R2" }], T)); // a new reminder with the same key
chk("save: the same key with ANOTHER moment is a new one (not sent)", (await sql`SELECT sent_at, title FROM scheduled_pushes WHERE key = 'rod1'`)[0].sent_at === null);

// cleanup of old rows
await sql`INSERT INTO scheduled_pushes (user_id, endpoint, grp, key, due_at, title, sent_at) VALUES (${A}, ${EP1}, 'alerts', 'old', now() - interval '2 days', 't', now() - interval '2 days')`;
await runDue(hooks());
chk("due: rows done with more than a day ago are deleted", (await sql`SELECT 1 FROM scheduled_pushes WHERE key = 'old'`).length === 0);

// RLS on the new table
const rls = await sql`SELECT relrowsecurity FROM pg_class WHERE relname = 'scheduled_pushes'`;
chk("table has Row Level Security on", rls[0]?.relrowsecurity === true);
// __resetPushSchedule exists
__resetPushSchedule();
console.log(`\n${ok} ok, ${bad} failed`);
await sql.end();
process.exit(bad ? 1 : 0);
