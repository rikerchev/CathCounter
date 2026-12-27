import { sql } from "../server/db.js";
import { handleAuthRoute } from "../server/routes/auth.js";
import { getUserFromRequest } from "../server/middleware/auth.js";
import { issueSession } from "../server/lib/sessionPolicy.js";
import { hashPassword } from "../server/lib/password.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
await sql`DELETE FROM users`; await sql`DELETE FROM otp_codes`; await sql`DELETE FROM rate_events`.catch(() => {});
let ipn = 0;
const call = async (action: string, method: string, body: any, token: string | null) => {
  const headers: any = { "content-type": "application/json", "x-forwarded-for": `10.9.0.${++ipn % 250}` };
  if (token) headers.authorization = `Bearer ${token}`;
  const req = new Request(`http://localhost/api/auth/${action}`, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
  const user = await getUserFromRequest(req);
  const r = await handleAuthRoute(req, [action], user);
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const mk = async (email: string, opts: { google?: boolean; role?: string; pw?: string } = {}) => {
  const hash = opts.pw ? await hashPassword(opts.pw) : null;
  const rows: any[] = await sql`INSERT INTO users (email, full_name, role, roles, google_id, password_hash, email_verified, terms_accepted_at) VALUES (${email}, 'Тест', ${opts.role ?? "user"}, ${[opts.role ?? "user"]}, ${opts.google ? "g-" + email : null}, ${hash}, TRUE, now()) RETURNING *`;
  return rows[0];
};

const g = await mk("google@gmail.com", { google: true });
const t0 = await issueSession(g as never);
const me0 = await call("me", "GET", null, t0);
chk("Google-only account: /me says has_password=false and carries no hash", me0.status === 200 && me0.body.has_password === false && !("password_hash" in me0.body) && !JSON.stringify(me0.body).includes("$"), me0.body);
const p = await mk("pass@gmail.com", { pw: "Parola1234" });
const mep = await call("me", "GET", null, await issueSession(p as never));
chk("account with a password: has_password=true", mep.body.has_password === true, mep.body);
const lg = await call("login", "POST", { email: "pass@gmail.com", password: "Parola1234" }, null);
chk("sign-in answer says has_password=true and has no hash", lg.status === 200 && lg.body.user.has_password === true && !("password_hash" in lg.body.user), lg.body.user);

chk("no sign-in -> 401", (await call("set-password", "POST", { password: "Parola1234" }, null)).status === 401);
chk("weak password refused (8 chars + digit)", (await call("set-password", "POST", { password: "kratka1" }, t0)).status === 400 && (await call("set-password", "POST", { password: "bezcifri!!" }, t0)).status === 400);
chk("non-text password refused", (await call("set-password", "POST", { password: 12345678 }, t0)).status === 400);
chk("still no password after the refusals", (await sql`SELECT password_hash FROM users WHERE id = ${g.id}`)[0].password_hash === null);
const ok1 = await call("set-password", "POST", { password: "Nova12345" }, t0);
chk("password set: 200, new token, has_password=true, no hash in answer", ok1.status === 200 && typeof ok1.body.access_token === "string" && ok1.body.user.has_password === true && !("password_hash" in ok1.body.user) && !JSON.stringify(ok1.body).includes("$argon") , Object.keys(ok1.body));
chk("the old token (made for 'no password') no longer works, the new one does", (await call("me", "GET", null, t0)).status === 401 && (await call("me", "GET", null, ok1.body.access_token)).body.has_password === true);
const li = await call("login", "POST", { email: "google@gmail.com", password: "Nova12345" }, null);
chk("e-mail + new password sign-in works", li.status === 200 && li.body.user.email === "google@gmail.com", li);
const again = await call("set-password", "POST", { password: "Druga12345" }, ok1.body.access_token);
chk("a second set-password is refused (409 password_exists) and changes nothing", again.status === 409 && again.body.code === "password_exists" && (await call("login", "POST", { email: "google@gmail.com", password: "Nova12345" }, null)).status === 200 && (await call("login", "POST", { email: "google@gmail.com", password: "Druga12345" }, null)).status === 401, again);

// two requests at once
const g2 = await mk("google2@gmail.com", { google: true });
const t2 = await issueSession(g2 as never);
// both requests pass the sign-in check before either one writes (the same signed-in user object)
const mkReq = (pw: string) => new Request("http://localhost/api/auth/set-password", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.8.0.1", authorization: `Bearer ${t2}` }, body: JSON.stringify({ password: pw }) });
const u2 = await getUserFromRequest(mkReq("x"));
const [r1, r2] = await Promise.all([handleAuthRoute(mkReq("Prva12345"), ["set-password"], u2), handleAuthRoute(mkReq("Vtora12345"), ["set-password"], u2)]);
chk("two parallel requests: exactly one 200 and one 409, one password stored", [r1.status, r2.status].sort().join() === "200,409" && (await sql`SELECT password_hash FROM users WHERE id = ${g2.id}`)[0].password_hash !== null, [r1.status, r2.status]);

// privileged (administrator) account without a password
const ga = await mk("admin-g@gmail.com", { google: true, role: "admin" });
const ta = await issueSession(ga as never);
const ma = await call("me", "GET", null, ta);
const sa = await call("set-password", "POST", { password: "Admin12345" }, ta);
chk("administrator made with Google: has_password=false, can set one, new token works", ma.body.has_password === false && sa.status === 200 && (await call("me", "GET", null, sa.body.access_token)).status === 200, [ma.body.has_password, sa.status]);

// rate limit: 10 tries per hour per account
const g3 = await mk("google3@gmail.com", { google: true });
const t3 = await issueSession(g3 as never);
const codes: number[] = [];
for (let i = 0; i < 12; i++) codes.push((await call("set-password", "POST", { password: "x" }, t3)).status);
chk("11th try within an hour -> 429", codes.slice(0, 10).every((c) => c === 400) && codes[10] === 429, codes);
// a reset link still works for a Google-only account
const g4 = await mk("google4@gmail.com", { google: true });
const rq = await call("reset-password-request", "POST", { email: "google4@gmail.com" }, null);
chk("'Забравена парола' request is accepted for a Google-only account (row for the link is created)", rq.status === 200 && (await sql`SELECT count(*)::int AS c FROM otp_codes WHERE email = 'google4@gmail.com' AND purpose = 'password_reset'`)[0].c === 1, rq);
console.log(ok, "ok /", bad, "bad"); process.exit(bad ? 1 : 0);
