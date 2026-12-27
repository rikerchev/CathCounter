import { sql } from "../server/db.js";
import { cleanItems, saveSchedule, runDue, stillGoing } from "../server/lib/pushSchedule.js";
import { seedPushUsers } from "./_users.js";
await seedPushUsers();
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222", EP = "https://fcm.googleapis.com/fcm/send/CANC1";
await sql`CREATE TABLE IF NOT EXISTS session_syncs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), session_data TEXT, is_active BOOLEAN DEFAULT TRUE, device_id TEXT, created_by_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
await sql`DELETE FROM session_syncs`; await sql`DELETE FROM scheduled_pushes`; await sql`DELETE FROM push_subscriptions`;
await sql`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (${A}, ${EP}, 'p', 'a')`;
// pure verdicts
const st = (over: any = {}) => ({ competition: { enabled: false, cd: {} }, spotLog: { timers: { "1": { startTs: 1000, castId: 5, landingAt: null } } }, rodTimers: { "2": { isRunning: true, reminderMinutes: 5, reminderTriggered: false } }, ...over });
chk("spot countdown running -> true", stillGoing("alerts", "c:p1:5:99", st()) === true);
chk("another cast number (a new cast) -> false", stillGoing("alerts", "c:p1:5:99", st({ spotLog: { timers: { "1": { startTs: 1, castId: 6, landingAt: null } } } })) === false);
chk("reset (startTs null) -> false", stillGoing("alerts", "c:p1:5:99", st({ spotLog: { timers: { "1": { startTs: null, castId: 5 } } } })) === false);
chk("landing (frozen) -> false", stillGoing("alerts", "c:p1:5:99", st({ spotLog: { timers: { "1": { startTs: 1, castId: 5, landingAt: 5 } } } })) === false);
chk("competition countdown running -> true / not enabled -> false", stillGoing("alerts", "c:c7:99", st({ competition: { enabled: true, cd: { startTs: 1, castId: 7, landingAt: null } } })) === true && stillGoing("alerts", "c:c7:99", st()) === false);
chk("stage moment / unknown -> null (never judged)", stillGoing("alerts", "s:start:123", st()) === null && stillGoing("test", "x", st()) === null);
chk("rod: running true; stopped / fired false", stillGoing("rods", "rod2", st()) === true && stillGoing("rods", "rod2", st({ rodTimers: { "2": { isRunning: false, reminderMinutes: 5 } } })) === false && stillGoing("rods", "rod2", st({ rodTimers: { "2": { isRunning: true, reminderMinutes: 5, reminderTriggered: true } } })) === false && stillGoing("rods", "rod9", st()) === false);
chk("no live session state -> false", stillGoing("alerts", "c:p1:5:99", null) === false);

// through runDue
const T = Date.now();
async function scenario(name: string, keys: [string, string][], cloud: { state: any; active?: boolean; olderThanSchedule?: boolean } | null, expectSent: number, expectCancelled: number) {
  await sql`DELETE FROM scheduled_pushes`; await sql`DELETE FROM session_syncs`;
  for (const grp of [...new Set(keys.map((k) => k[0]))]) await saveSchedule(A, EP, grp as any, cleanItems(keys.filter((k) => k[0] === grp).map(([, key]) => ({ key, at: T + 60000, title: key })), T), T);
  await sql`UPDATE scheduled_pushes SET created_at = now() - interval '10 minutes', due_at = clock_timestamp() + interval '1 second'`;
  if (cloud) await sql`INSERT INTO session_syncs (session_data, is_active, created_by_id, updated_at) VALUES (${JSON.stringify(cloud.state)}, ${cloud.active ?? true}, ${A}, ${cloud.olderThanSchedule ? sql`now() - interval '20 minutes'` : sql`now() - interval '1 minute'`})`;
  const sent: string[] = [];
  const r = await runDue({ sleep: async () => {}, send: async (_s: any, m: any) => { sent.push(m.title); return 201; } });
  chk(`${name}: sent ${expectSent}, cancelled ${expectCancelled}`, sent.length === expectSent && r.cancelled === expectCancelled, [sent, r]);
  return r;
}
await scenario("counter still running in the cloud", [["alerts", "c:p1:5:1"]], { state: st() }, 1, 0);
await scenario("counter RESET on the other device", [["alerts", "c:p1:5:1"], ["alerts", "c:p1:5:2"]], { state: st({ spotLog: { timers: { "1": { startTs: null, castId: 5 } } } }) }, 0, 2);
await scenario("a new cast replaced it", [["alerts", "c:p1:5:1"]], { state: st({ spotLog: { timers: { "1": { startTs: 5, castId: 6, landingAt: null } } } }) }, 0, 1);
await scenario("session closed on the other device (inactive row)", [["alerts", "c:p1:5:1"]], { state: st(), active: false }, 0, 1);
await scenario("cloud copy OLDER than the schedule: cannot tell -> sent", [["alerts", "c:p1:5:1"]], { state: st({ spotLog: { timers: { "1": { startTs: null, castId: 5 } } } }), olderThanSchedule: true }, 1, 0);
await scenario("no cloud row at all -> sent", [["alerts", "c:p1:5:1"]], null, 1, 0);
await scenario("stage moment + test group are never judged", [["alerts", "s:start:123"], ["test", "t1"]], { state: st({ spotLog: { timers: {} } }) }, 2, 0);
await scenario("rod reminder: stopped on the other device", [["rods", "rod2"]], { state: st({ rodTimers: {} }) }, 0, 1);
await scenario("rod reminder: still running", [["rods", "rod2"]], { state: st() }, 1, 0);
// another user's session does not cancel this user's moments
await sql`DELETE FROM scheduled_pushes`; await sql`DELETE FROM session_syncs`;
await saveSchedule(A, EP, "alerts", cleanItems([{ key: "c:p1:5:1", at: T + 60000, title: "x" }], T), T);
await sql`UPDATE scheduled_pushes SET created_at = now() - interval '10 minutes', due_at = clock_timestamp() + interval '1 second'`;
await sql`INSERT INTO session_syncs (session_data, is_active, created_by_id) VALUES (${JSON.stringify(st({ spotLog: { timers: {} } }))}, true, ${B})`;
const sent2: string[] = []; const r2 = await runDue({ sleep: async () => {}, send: async (_s: any, m: any) => { sent2.push(m.title); return 201; } });
chk("another user's session is not used", sent2.length === 1 && r2.cancelled === 0, [sent2, r2]);
// the diagnose line
await sql`DELETE FROM scheduled_pushes`;
console.log(`\n${ok} ok, ${bad} failed`); await sql`DROP TABLE session_syncs`; await sql.end(); process.exit(bad ? 1 : 0);
