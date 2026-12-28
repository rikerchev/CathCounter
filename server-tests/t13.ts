import { sql } from "../server/db.js";
import { handleEntitiesRoute } from "../server/routes/entities.js";
import { getUserFromRequest } from "../server/middleware/auth.js";
import { issueSession } from "../server/lib/sessionPolicy.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
await sql`DELETE FROM competitions`; await sql`DELETE FROM water_bodies`; await sql`DELETE FROM users`;
const mk = async (email: string, role = "user") => (await sql`INSERT INTO users (email, full_name, role, roles, email_verified, terms_accepted_at) VALUES (${email}, ${email}, ${role}, ${[role]}, TRUE, now()) RETURNING *`)[0] as any;
const A = await mk("a@x.bg"), B = await mk("b@x.bg"), ADM = await mk("adm@x.bg", "admin");
const WB = (await sql`INSERT INTO water_bodies (name, created_by_id) VALUES ('Тест язовир', ${A.id}) RETURNING id`)[0].id as string;
const tok: Record<string, string> = {};
for (const u of [A, B, ADM]) tok[u.email] = await issueSession(u as never);
const ent = async (email: string, method: string, path: string[], body?: any, qs = "") => {
  const req = new Request(`http://localhost/api/entities/${path.join("/")}${qs}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${tok[email]}`, "x-forwarded-for": "10.4.8.1" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const user = await getUserFromRequest(req);
  const r = await handleEntitiesRoute(req, path, user);
  return { status: r.status, body: await r.json().catch(() => null) };
};
// v7.048 — sponsor banners of a competition (Competition.sponsor_banners, a TEXT column created on first use).
// v7.049: a banner of an organizer is stored with a status ("pending"), so the texts are compared without it (t14.ts tests the status)
const strip = (t: any) => { try { return JSON.stringify(JSON.parse(String(t)).items.map((x: any) => [x.name, x.link || ""])); } catch { return "?"; } };
const same = (a: any, b: string) => strip(a) === strip(b);
const hasCol = async () => (await sql`SELECT 1 FROM information_schema.columns WHERE table_name='competitions' AND column_name='sponsor_banners'`).length === 1;
await sql`ALTER TABLE competitions DROP COLUMN IF EXISTS sponsor_banners`;
const text1 = JSON.stringify({ seconds: 6, items: [{ name: "Алфа" }] });
const rs2 = await Promise.all([1, 2, 3, 4].map((i) => ent("a@x.bg", "POST", ["Competition"], { water_body_id: WB, title: "Q" + i, status: "open", sponsor_banners: text1 })));
chk("4 parallel FIRST creates (column absent, new process) -> all ok", rs2.every((x) => x.status === 200 || x.status === 201), rs2.map((x) => x.status + ":" + JSON.stringify(x.body).slice(0, 80)));
chk("... the column exists", await hasCol());
chk("... all 4 rows hold the value", (await sql`SELECT count(*)::int AS n FROM competitions WHERE sponsor_banners LIKE '%"name":"Алфа"%'`)[0].n === 4);
const g = await ent("b@x.bg", "GET", ["Competition"]);
chk("... public list shows them", Array.isArray(g.body) && g.body.filter((x: any) => same(x.sponsor_banners, text1)).length === 4);
const adm = await ent("adm@x.bg", "PUT", ["Competition", rs2[0].body.id], { sponsor_banners: "" });
chk("admin can clear the sponsors", adm.status === 200 && (await sql`SELECT sponsor_banners FROM competitions WHERE id=${rs2[0].body.id}`)[0].sponsor_banners === "", adm.status);

await sql`DELETE FROM competitions`;
const idPlain = (await ent("a@x.bg", "POST", ["Competition"], { water_body_id: WB, title: "Без спонсор", status: "open", date: "2027-05-01" })).body?.id;
let r: any;
// the column exists now: create / read / update / clear
const text = JSON.stringify({ seconds: 6, items: [{ name: "Алфа", description: "д", logo_url: "https://x.bg/l.png", logo_size: "auto", link: "https://alfa.bg/", bg: "#ffeeaa" }, { name: "Бета", description: "", logo_url: "", logo_size: "auto", link: "", bg: "" }] });
r = await ent("a@x.bg", "POST", ["Competition"], { water_body_id: WB, title: "Със спонсори", status: "open", date: "2027-06-01", sponsor_banners: text });
chk("create with sponsor_banners -> ok", r.status === 200 || r.status === 201, r);
const id = r.body?.id;
chk("column created lazily", await hasCol());
chk("column type is TEXT", (await sql`SELECT data_type FROM information_schema.columns WHERE table_name='competitions' AND column_name='sponsor_banners'`)[0]?.data_type === "text");
chk("create answer carries the value", same(r.body?.sponsor_banners, text), r.body?.sponsor_banners);
r = await ent("b@x.bg", "GET", ["Competition", id]);
chk("another user reads the sponsors (public competition list)", r.status === 200 && same(r.body.sponsor_banners, text), r);
r = await ent("b@x.bg", "GET", ["Competition"]);
const row = Array.isArray(r.body) ? r.body.find((x: any) => x.id === id) : null;
chk("list carries sponsor_banners", row && same(row.sponsor_banners, text), r.status);
const plain = Array.isArray(r.body) ? r.body.find((x: any) => x.id === idPlain) : null;
chk("competition without sponsors: sponsor_banners is null/empty", plain && !plain.sponsor_banners, plain);
const stored = JSON.parse((await sql`SELECT sponsor_banners FROM competitions WHERE id=${id}`)[0].sponsor_banners);
chk("stored JSON intact (2 items, 6 s)", stored.items.length === 2 && stored.seconds === 6);

// 3. a stranger can NOT change the sponsors of somebody else's competition
r = await ent("b@x.bg", "PUT", ["Competition", id], { sponsor_banners: JSON.stringify({ seconds: 5, items: [{ name: "Чужд" }] }) });
const afterB = (await sql`SELECT sponsor_banners FROM competitions WHERE id=${id}`)[0].sponsor_banners;
chk("other user's update is refused and the sponsors are unchanged", r.status >= 400 && same(afterB, text), { status: r.status, afterB });

// 4. the owner updates and clears them
const text2 = JSON.stringify({ seconds: 10, items: [{ name: "Гама" }] });
r = await ent("a@x.bg", "PUT", ["Competition", id], { sponsor_banners: text2 });
chk("owner update -> ok", r.status === 200, r);
chk("... stored", same((await sql`SELECT sponsor_banners FROM competitions WHERE id=${id}`)[0].sponsor_banners, text2));
r = await ent("a@x.bg", "PUT", ["Competition", id], { sponsor_banners: "" });
chk("owner clears with '' -> ok", r.status === 200, r);
const cleared = (await sql`SELECT sponsor_banners FROM competitions WHERE id=${id}`)[0].sponsor_banners;
chk("... stored empty (the client shows nothing)", cleared === "" || cleared === null, cleared);
// 5. other fields untouched by a sponsor-only update
r = await ent("a@x.bg", "PUT", ["Competition", id], { sponsor_banners: text });
const full = (await sql`SELECT title, date, status FROM competitions WHERE id=${id}`)[0];
chk("update of sponsors leaves title/date/status", full.title === "Със спонсори" && full.date === "2027-06-01" && full.status === "open", full);
// 6. second use: column exists -> no error, concurrent creates
const rs = await Promise.all([1, 2, 3].map((i) => ent("a@x.bg", "POST", ["Competition"], { water_body_id: WB, title: "P" + i, status: "open", sponsor_banners: text })));
chk("3 parallel creates with the column present -> all ok", rs.every((x) => x.status === 200 || x.status === 201), rs.map((x) => x.status));
// 8. admin
r = await ent("adm@x.bg", "PUT", ["Competition", id], { sponsor_banners: text2 });
chk("admin can change the sponsors", r.status === 200 && same((await sql`SELECT sponsor_banners FROM competitions WHERE id=${id}`)[0].sponsor_banners, text2), r.status);
console.log(`${ok} ok, ${bad} FAIL`);
await sql.end(); process.exit(bad ? 1 : 0);
