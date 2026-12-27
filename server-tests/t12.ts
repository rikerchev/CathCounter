import { sql } from "../server/db.js";
import { handleAuthRoute } from "../server/routes/auth.js";
import { handleUserEntityRoute } from "../server/routes/userEntity.js";
import { getUserFromRequest } from "../server/middleware/auth.js";
import { issueSession } from "../server/lib/sessionPolicy.js";
import { cleanAppVersion } from "../server/lib/userActivity.js";
import { handleRequest } from "../server/router.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
await sql`DELETE FROM users`;
const mk = async (email: string, role = "user") => (await sql`INSERT INTO users (email, full_name, role, roles, email_verified, terms_accepted_at) VALUES (${email}, ${email}, ${role}, ${[role]}, TRUE, now()) RETURNING *`)[0] as any;
const A = await mk("a@x.bg"), B = await mk("b@x.bg"), C = await mk("c@x.bg"), D = await mk("d@x.bg"), ADM = await mk("adm@x.bg", "admin");
const tok: Record<string, string> = {};
for (const u of [A, B, C, D, ADM]) tok[u.email] = await issueSession(u as never);
const me = async (email: string, qs = "", country?: string) => {
  const headers: any = { authorization: `Bearer ${tok[email]}`, "x-forwarded-for": "10.2.2.2" };
  if (country) headers["x-vercel-ip-country"] = country;
  const req = new Request(`http://localhost/api/auth/me${qs}`, { method: "GET", headers });
  const user = await getUserFromRequest(req);
  const r = await handleAuthRoute(req, ["me"], user);
  return { status: r.status, body: await r.json().catch(() => null) };
};
const row = async (id: string) => (await sql`SELECT app_version, last_seen_at, last_country FROM users WHERE id = ${id}`)[0] as any;

// pure
for (const [v, e] of [["7.043", "7.043"], [" 7.043 ", "7.043"], ["7.1", "7.1"], ["12.3456", "12.3456"], ["", null], ["abc", null], ["7.043; DROP TABLE users", null], ["1234.5", null], ["7", null], ["7.12345", null], [null, null], [5, null], ["7.043\n", "7.043"]] as const)
  chk(`cleanAppVersion(${JSON.stringify(v)})`, cleanAppVersion(v) === e, cleanAppVersion(v));

// 1. first open with the version
let r = await me("a@x.bg", "?cv=7.043", "BG");
chk("GET /me?cv=7.043 -> 200 and the user", r.status === 200 && r.body.email === "a@x.bg", r);
let a = await row(A.id);
chk("version and last_seen_at and country stored", a.app_version === "7.043" && a.last_seen_at && a.last_country === "BG", a);
chk("the answer of /me carries no app_version of its own making (only the user)", r.body.password_hash === undefined);

// 2. the same again: nothing changes (throttled); a NEW version within the 30 minutes is written at once
const t1 = (await row(A.id)).last_seen_at;
await sql`UPDATE users SET last_seen_at = now() - interval '5 minutes' WHERE id = ${A.id}`;
await me("a@x.bg", "?cv=7.043", "BG");
a = await row(A.id);
chk("same version within 30 min: last_seen_at not touched", Math.abs(new Date(a.last_seen_at).getTime() - (Date.now() - 5 * 60 * 1000)) < 5000, a);
await me("a@x.bg", "?cv=7.044", "BG");
a = await row(A.id);
chk("new version within 30 min: written at once, last_seen_at refreshed", a.app_version === "7.044" && Date.now() - new Date(a.last_seen_at).getTime() < 5000, a);

// 3. rubbish / missing version never overwrites
for (const qs of ["?cv=abc", "?cv=7.044;drop", "?cv=", "", "?cv=99999.1"]) {
  await sql`UPDATE users SET last_seen_at = now() - interval '2 hours' WHERE id = ${A.id}`;
  await me("a@x.bg", qs, "BG");
  a = await row(A.id);
  chk(`cv ${JSON.stringify(qs)} keeps 7.044 (the 10-minute memory of an instance may skip the write of last_seen_at, as before 7.043)`, a.app_version === "7.044", a);
}

// 4. country: a missing country does not wipe it, a change is written
await me("a@x.bg", "?cv=7.044");
chk("no country header keeps the old country", (await row(A.id)).last_country === "BG");
await me("a@x.bg", "?cv=7.044", "DE");
chk("changed country is written", (await row(A.id)).last_country === "DE");

// 5. user without version and without country (old app): last_seen written, version stays null
await me("b@x.bg", "");
let b = await row(B.id);
chk("old app (no cv): last_seen_at set, app_version stays null", b.last_seen_at && b.app_version === null && b.last_country === null, b);

// 6. column missing (a database made before 7.043): created by itself and the value is stored
await sql`ALTER TABLE users DROP COLUMN app_version`;
r = await me("c@x.bg", "?cv=7.043", "BG");
chk("missing column: /me still answers 200", r.status === 200, r);
const cols = (await sql`SELECT column_name FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'app_version'`).length;
chk("missing column: app_version is created again", cols === 1);
chk("missing column: the version is stored", (await row(C.id)).app_version === "7.043", await row(C.id));

// 7. the administrator list carries app_version; a normal user gets 403
const list = async (email: string) => {
  const req = new Request("http://localhost/api/entities/User", { method: "GET", headers: { authorization: `Bearer ${tok[email]}` } });
  const user = await getUserFromRequest(req);
  const resp = await handleUserEntityRoute(req, [], user);
  return { status: resp.status, body: await resp.json().catch(() => null) };
};
const l = await list("adm@x.bg");
chk("admin list: 200 and app_version present on the user row", l.status === 200 && l.body.find((u: any) => u.email === "c@x.bg")?.app_version === "7.043", l.body?.slice?.(0, 2));
chk("admin list: users without a version have null", l.body.find((u: any) => u.email === "d@x.bg")?.app_version === null);
chk("admin list does not carry hashes", l.body.every((u: any) => u.password_hash === undefined && u.google_id === undefined));
chk("normal user: 403", (await list("a@x.bg")).status === 403);
// list still works when the column is missing again
await sql`ALTER TABLE users DROP COLUMN app_version`;
const l2 = await list("adm@x.bg");
chk("admin list with the column missing: still 200 (column skipped)", l2.status === 200 && l2.body.length === 5, l2.status);
// 8. 401 without a user is unchanged
const req401 = new Request("http://localhost/api/auth/me?cv=7.043", { method: "GET" });
chk("no token -> 401", (await handleAuthRoute(req401, ["me"], null)).status === 401);

// 9. through the REAL router (what Vercel runs): GET /api/auth/me?cv=... by a user with a token
{
  const E = await mk("e@x.bg");
  const t = await issueSession(E as never);
  const rr = await handleRequest(new Request("http://localhost/api/auth/me?cv=7.043", { method: "GET", headers: { authorization: `Bearer ${t}`, "x-forwarded-for": "10.3.3.3", "x-vercel-ip-country": "BG" } }));
  const body: any = await rr.json().catch(() => null);
  chk("real router: /api/auth/me?cv=7.043 -> 200 with the user", rr.status === 200 && body?.email === "e@x.bg", { s: rr.status, body });
  const re: any = (await sql`SELECT app_version, last_country FROM users WHERE id = ${E.id}`)[0];
  chk("real router: version and country stored", re.app_version === "7.043" && re.last_country === "BG", re);
  const r2 = await handleRequest(new Request("http://localhost/api/auth/me", { method: "GET", headers: { authorization: `Bearer ${t}`, "x-forwarded-for": "10.3.3.3" } }));
  chk("real router: /api/auth/me without cv still 200 (old apps)", r2.status === 200, r2.status);
}

console.log(ok, "ok /", bad, "bad"); await sql.end(); process.exit(bad ? 1 : 0);
