import { sql } from "../server/db.js";
import { handleAuthRoute } from "../server/routes/auth.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
await sql`DELETE FROM users`; await sql`DROP TABLE IF EXISTS registration_attempts`; await sql`DELETE FROM rate_events`.catch(() => {});
let n = 0;
const reg = async (email: string, extra: any = {}, ip = "198.51.100.7", country = "BG") => {
  const req = new Request("http://localhost/api/auth/register", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip, "x-vercel-ip-country": country }, body: JSON.stringify({ email, password: "Parola1234", acceptedTerms: true, full_name: "CC Worker", phone: "+359878123459", ...extra }) });
  const r = await handleAuthRoute(req, ["register"], null);
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const ADMIN: any = { id: "00000000-0000-0000-0000-0000000000aa", email: "a@a.bg", role: "admin", roles: ["admin"] };
const USER: any = { id: "00000000-0000-0000-0000-0000000000bb", email: "u@u.bg", role: "user", roles: ["user"] };
const list = async (qs = "", user: any = ADMIN) => { const r = await handleAuthRoute(new Request("http://localhost/api/auth/registration-attempts" + qs, { method: "GET" }), ["registration-attempts"], user); return { status: r.status, body: await r.json().catch(() => ({})) }; };

await reg("first@gmail.com", { phone: "+359878123459" }, "198.51.100.7");                 // created (first user = admin)
await reg("ppc351681@mailinator.com", { full_name: "PPC Test", phone: "" }, "203.0.113.5", "RO"); // blocked_disposable (before the phone check)
await reg("cc353510@mailinator.com", { full_name: "CC Worker", phone: "+359888274831" }, "203.0.113.5", "RO"); // blocked
await reg("geiosmcy@guerrillamailblock.com", { full_name: "CC Worker", phone: "+359888274831" }, "203.0.113.5", "RO"); // blocked
await reg("second@gmail.com", { phone: "+359878123459" }, "198.51.100.8");               // created
await reg("second@gmail.com", {}, "198.51.100.8");                                       // resent (unverified)
await sql`UPDATE users SET email_verified = TRUE WHERE email = 'first@gmail.com'`;
await reg("first@gmail.com", {}, "198.51.100.9");                                        // exists
await reg("noterms@gmail.com", { acceptedTerms: false }, "198.51.100.10");               // invalid
await reg("noname@gmail.com", { full_name: "" }, "198.51.100.10");                       // invalid
await reg("badphone@gmail.com", { phone: "+359111111111" }, "198.51.100.10");            // invalid (phone check)
const bad1 = await reg("x@gmail.com", { password: "kratka" }, "198.51.100.11");          // password rule: before the limiter, not recorded
chk("short password refused and NOT recorded", bad1.status === 400);

const rows: any[] = await sql`SELECT result, email, ip, country, phone FROM registration_attempts ORDER BY id`;
const results = rows.map((r) => r.result);
chk("results recorded in order", JSON.stringify(results) === JSON.stringify(["created", "blocked_disposable", "blocked_disposable", "blocked_disposable", "created", "resent", "exists", "invalid", "invalid", "invalid"]), results);
chk("ip + country + lower-case email stored", rows[1].ip === "203.0.113.5" && rows[1].country === "RO" && rows[1].email === "ppc351681@mailinator.com", rows[1]);
chk("no password stored anywhere in the table", !JSON.stringify(rows).includes("Parola1234"));
chk("RLS is on for the table", (await sql`SELECT relrowsecurity FROM pg_class WHERE relname = 'registration_attempts'`)[0].relrowsecurity === true);

chk("a stranger / non-admin / no user -> 403", (await list("", USER)).status === 403 && (await list("", null)).status === 403);
const L = await list("?days=7");
chk("admin gets 10 rows, newest first, counts", L.status === 200 && L.body.rows.length === 10 && L.body.rows[0].result === "invalid" && L.body.total === 10 && L.body.counts.blocked_disposable === 3 && L.body.counts.created === 2 && L.body.counts.invalid === 3 && L.body.counts.resent === 1 && L.body.counts.exists === 1, L.body.counts);
const b = (await list("?days=7&result=blocked_disposable")).body;
chk("filter by result keeps counts of everything", b.rows.length === 3 && b.total === 10, [b.rows.length, b.total]);
chk("same IP counted (3 attempts from 203.0.113.5)", b.rows.every((r: any) => r.ip === "203.0.113.5" && r.ip_attempts === 3), b.rows.map((r: any) => r.ip_attempts));
chk("same phone counted: +359888274831 used with 2 e-mails; empty phone -> 0", b.rows.filter((r: any) => r.phone === "+359888274831").every((r: any) => r.phone_accounts === 2) && b.rows.find((r: any) => r.phone === "").phone_accounts === 0, b.rows.map((r: any) => [r.phone, r.phone_accounts]));
chk("unknown result filter and bad days are harmless (all rows, 7 days)", (await list("?days=9999&result=x';drop")).body.rows.length === 10 && (await list("?days=9999")).body.days === 7);
// retention
await sql`INSERT INTO registration_attempts (created_at, ip, email, result) VALUES (now() - interval '100 days', '1.1.1.1', 'old@x.bg', 'created'), (now() - interval '40 days', '2.2.2.2', 'mid@x.bg', 'created')`;
chk("an older period shows the 40-day row but not before 30 days: days=30 -> 10, days=90 -> 11 (the 100-day row is deleted when read)", (await list("?days=30")).body.total === 10 && (await list("?days=90")).body.total === 11 && (await sql`SELECT count(*)::int AS c FROM registration_attempts WHERE email='old@x.bg'`)[0].c === 0);
// a broken write must not break registration
await sql`ALTER TABLE registration_attempts RENAME COLUMN detail TO detail_x`;
const still = await reg("third@gmail.com", {}, "198.51.100.20");
chk("if the log cannot be written the registration still works", still.status === 200, still);
await sql`ALTER TABLE registration_attempts RENAME COLUMN detail_x TO detail`;
console.log(ok, "ok /", bad, "bad"); process.exit(bad ? 1 : 0);
