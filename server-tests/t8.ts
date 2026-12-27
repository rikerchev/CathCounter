import { sql } from "../server/db.js";
import { handleAuthRoute } from "../server/routes/auth.js";
import { isDisposableEmail, emailDomain } from "../server/lib/disposableEmail.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
delete process.env.ALLOW_DISPOSABLE_EMAIL_DOMAINS; delete process.env.BLOCK_EMAIL_DOMAINS;
// pure
for (const e of ["ppc351681@mailinator.com", "cc353510@mailinator.com", "geiosmcy@guerrillamailblock.com", "X@MAILINATOR.COM", " a@Guerrillamail.com ", "a@sub.mailinator.com", "a@yopmail.com", "a@10minutemail.com", "a@sharklasers.com"]) chk("blocked: " + e, isDisposableEmail(e) === true);
for (const e of ["ivan@gmail.com", "a@abv.bg", "a@mail.bg", "a@abv.bg.evil.com", "a@notmailinator.org", "a@xmailinator.com", "a@mailinator.com.bg", "", "nomail", null, undefined, 5]) chk("allowed: " + String(e), isDisposableEmail(e) === false, e);
chk("emailDomain", emailDomain(" A@B.Com ") === "b.com" && emailDomain("x") === "");
process.env.ALLOW_DISPOSABLE_EMAIL_DOMAINS = "mailinator.com, @guerrillamailblock.com";
chk("allow-list lets own test domain through (also its sub-domains), others stay blocked", !isDisposableEmail("a@mailinator.com") && !isDisposableEmail("a@x.mailinator.com") && !isDisposableEmail("a@guerrillamailblock.com") && isDisposableEmail("a@yopmail.com"));
delete process.env.ALLOW_DISPOSABLE_EMAIL_DOMAINS;
process.env.BLOCK_EMAIL_DOMAINS = "spam.example, other.test";
chk("extra block list from env", isDisposableEmail("a@spam.example") && isDisposableEmail("a@x.other.test") && !isDisposableEmail("a@example.org"));
delete process.env.BLOCK_EMAIL_DOMAINS;

// real handler on a real schema
await sql`DELETE FROM users`; await sql`DELETE FROM rate_events`.catch(() => {});
let n = 0;
const reg = async (email: string, extra: any = {}) => {
  const req = new Request("http://localhost/api/auth/register", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.${Math.floor(++n / 200)}.${n % 200}` }, body: JSON.stringify({ email, password: "Parola1234", acceptedTerms: true, full_name: "Тест Тестов", phone: "+359878123459", ...extra }) });
  const r = await handleAuthRoute(req, ["register"], null);
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const count = async (email: string) => (await sql`SELECT count(*)::int AS c FROM users WHERE lower(email) = ${email.toLowerCase()}`)[0].c;
for (const e of ["ppc351681@mailinator.com", "cc353510@mailinator.com", "geiosmcy@guerrillamailblock.com", "Boss@Mailinator.COM"]) {
  const r = await reg(e);
  chk(`register ${e}: 400 disposable_email, nothing stored`, r.status === 400 && r.body.code === "disposable_email" && /еднократна/.test(r.body.error) && /disposable e-mail address/.test(r.body.error) && (await count(e)) === 0, r);
}
const good = await reg("ivan.petrov@gmail.com");
chk("register normal address works (200, account stored)", good.status === 200 && (await count("ivan.petrov@gmail.com")) === 1, good);
process.env.ALLOW_DISPOSABLE_EMAIL_DOMAINS = "mailinator.com";
const al = await reg("own.test@mailinator.com");
chk("with ALLOW list the owner's own test address registers", al.status === 200 && (await count("own.test@mailinator.com")) === 1, al);
delete process.env.ALLOW_DISPOSABLE_EMAIL_DOMAINS;
const again = await reg("own.test@mailinator.com");
chk("without allow list the same address is refused again (even if it already exists)", again.status === 400 && again.body.code === "disposable_email", again);
const nofields = await reg("x@mailinator.com", { acceptedTerms: false });
chk("blocked before the other checks (no terms) -> still disposable_email", nofields.status === 400 && nofields.body.code === "disposable_email", nofields);
console.log(ok, "ok /", bad, "bad"); await sql.end?.(); process.exit(bad ? 1 : 0);
