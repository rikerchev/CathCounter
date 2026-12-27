import { sql } from "../server/db.js";
import { cleanItems, saveSchedule, runDue, clientClock } from "../server/lib/pushSchedule.js";
import { seedPushUsers } from "./_users.js";
await seedPushUsers();
let ok = 0, bad = 0;
const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
const A = "11111111-1111-1111-1111-111111111111", EP = "https://fcm.googleapis.com/fcm/send/AAA1";
await sql`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (${A}, ${EP}, 'p', 'a') ON CONFLICT DO NOTHING`;
const dbDelta = async (key: string) => Number((await sql`SELECT EXTRACT(EPOCH FROM (due_at - clock_timestamp()))*1000 AS d FROM scheduled_pushes WHERE key = ${key}`)[0].d);
for (const [name, skew] of [["phone clock 15 s BEHIND", -15000], ["phone clock 43 s AHEAD", 43000], ["phone clock right", 0]] as const) {
  await sql`DELETE FROM scheduled_pushes`;
  const clientNow = Date.now() + skew;
  const items = cleanItems([{ key: "k", at: clientNow + 20000, title: "T" }], clientNow);
  chk(`${name}: the item is accepted`, items.length === 1);
  await saveSchedule(A, EP, "test", items, clientNow);
  const d = await dbDelta("k");
  chk(`${name}: due 20 s from the database's now (not 20 s +/- skew)`, Math.abs(d - 20000) < 1500, d);
}
// without the clock of the page: as before
await sql`DELETE FROM scheduled_pushes`;
await saveSchedule(A, EP, "test", cleanItems([{ key: "k", at: Date.now() + 20000, title: "T" }]));
chk("no clientNow: the moments are taken as they are", Math.abs((await dbDelta("k")) - 20000) < 1500);
// clientClock sanity
chk("clientClock: garbage / far away -> the server's clock", clientClock("x", 1000) === 1000 && clientClock(1000 + 8 * 24 * 3600 * 1000, 1000) === 1000 && clientClock(5000, 1000) === 5000);
// tolerance: the page repeats a moment that moved by < 1.5 s -> same row, same due, sent stays
await sql`DELETE FROM scheduled_pushes`;
const cn = Date.now();
await saveSchedule(A, EP, "alerts", cleanItems([{ key: "k", at: cn + 60000, title: "T" }], cn), cn);
const d1 = (await sql`SELECT due_at FROM scheduled_pushes WHERE key='k'`)[0].due_at.getTime();
await sql`UPDATE scheduled_pushes SET sent_at = now()`;
await saveSchedule(A, EP, "alerts", cleanItems([{ key: "k", at: cn + 60800, title: "T2" }], cn), cn);
const r1 = (await sql`SELECT due_at, sent_at, title FROM scheduled_pushes WHERE key='k'`)[0];
chk("moved by 0.8 s: due kept, sent stays sent, text updated", r1.due_at.getTime() === d1 && r1.sent_at !== null && r1.title === "T2", r1);
await saveSchedule(A, EP, "alerts", cleanItems([{ key: "k", at: cn + 90000, title: "T2" }], cn), cn);
const r2 = (await sql`SELECT due_at, sent_at FROM scheduled_pushes WHERE key='k'`)[0];
chk("moved by 30 s: new moment, unsent again", r2.sent_at === null && Math.abs(r2.due_at.getTime() - d1 - 30000) < 50, r2);
// runDue: waits by the lead of the DATABASE, using a monotonic clock that only the sleep advances; the function's wall clock is never used
await sql`DELETE FROM scheduled_pushes`;
await saveSchedule(A, EP, "test", cleanItems([{ key: "w", at: Date.now() + 5000, title: "W" }]));
let mono = 1_000_000; const sleeps: number[] = []; const got: any[] = []; const realNow = Date.now;
Date.now = () => realNow() - 15000; // the clock of the function is 15 s behind: must change nothing
const r = await runDue({ now: () => mono, sleep: async (ms) => { sleeps.push(ms); mono += ms; }, send: async (_s: any, m: any) => { got.push(m); return 201; } });
Date.now = realNow;
chk("function clock 15 s off: waits lead-400 ms (about 4.5 s), not 15 s more/less", sleeps.length === 1 && sleeps[0] > 4200 && sleeps[0] < 4700, sleeps);
chk("sent about 400 ms before the moment (never late: lateMs 0), sent time in the database's clock", r.sent === 1 && r.lateMs === 0 && Math.abs(got[0].sent - got[0].due + 400) < 150, [r, got[0] && got[0].sent - got[0].due]);
// a claimed moment with a big lead (cannot happen with the 6 s window, but must never go early): capped wait is the old behaviour -> check it never exceeds the window
console.log(`\n${ok} ok, ${bad} failed`); await sql.end(); process.exit(bad ? 1 : 0);
