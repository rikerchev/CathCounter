import { sql } from "../server/db.js";
import { handleEntitiesRoute } from "../server/routes/entities.js";
import { getUserFromRequest } from "../server/middleware/auth.js";
import { issueSession } from "../server/lib/sessionPolicy.js";
import { guardSponsorWrite, guardLeagueConfigSponsors, cleanLink, cleanLogo } from "../server/lib/sponsorApproval.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
const I = (name: string, o: any = {}) => ({ name, description: "", logo_url: "", logo_size: "auto", link: "", bg: "", ...o });
const W = (items: any[], seconds = 8) => JSON.stringify({ seconds, items });
const P = (t: string) => JSON.parse(t) as { seconds: number; items: any[] };
const st = (t: string) => P(t).items.map((i) => `${i.name}:${i.status}`).join(",");

// ---- pure ----
let r = guardSponsorWrite(W([I("A", { status: "approved" }), I("B", { status: "approved" })]), null, false);
chk("organizer, new record: whatever he sends is pending", st(r) === "A:pending,B:pending", st(r));
const stored = W([I("A", { status: "approved", link: "https://a.bg/" }), I("B", { status: "rejected" }), I("C", { status: "pending" })]);
r = guardSponsorWrite(W([I("C", { status: "approved" }), I("A", { status: "pending", link: "https://a.bg/" }), I("B", { status: "approved" })]), stored, false);
chk("organizer: unchanged banners keep the STORED status (also reordered); his own status is ignored", st(r) === "C:pending,A:approved,B:rejected", st(r));
r = guardSponsorWrite(W([I("A", { status: "approved", link: "https://a.bg/x" })]), stored, false);
chk("organizer changes the link of an approved banner -> pending again", st(r) === "A:pending", st(r));
for (const [k, v] of [["name", "A2"], ["description", "x"], ["logo_url", "https://l.bg/a.png"], ["logo_size", "32x16"], ["bg", "#112233"]] as const) {
  r = guardSponsorWrite(W([I(k === "name" ? v : "A", { status: "approved", link: "https://a.bg/", ...(k === "name" ? {} : { [k]: v }) })]), stored, false);
  chk(`organizer changes ${k} -> pending`, P(r).items[0].status === "pending", r);
}
r = guardSponsorWrite(W([I("A", { link: "https://a.bg/" }), I("A", { link: "https://a.bg/" })]), stored, false);
chk("two identical banners, one stored: only the first can take the stored status", st(r) === "A:approved,A:pending", st(r));
r = guardSponsorWrite(W([I("A", { link: "https://a.bg" })]), stored, false);
chk("same banner, link written without the trailing slash -> same content (cleaned the same way)", st(r) === "A:approved", st(r));
const legacy = JSON.stringify({ seconds: 5, items: [{ name: "Old", link: "" }] });
r = guardSponsorWrite(W([I("Old", { status: "approved" })]), legacy, false);
chk("stored banner without a status (saved before 7.049) counts as pending", st(r) === "Old:pending", st(r));
r = guardSponsorWrite(W([I("A", { status: "approved" })]), null, true);
chk("admin keeps the status he sends", st(r) === "A:approved");
r = guardSponsorWrite(W([I("A"), I("B", { status: "pending" }), I("C", { status: "rejected" }), I("D", { status: "hacked" })]), null, true);
chk("admin: no status -> approved; pending/rejected kept; unknown -> approved", st(r) === "A:approved,B:pending,C:rejected,D:approved", st(r));
r = guardSponsorWrite(W([I("A", { link: "javascript:alert(1)", logo_url: "data:image/svg+xml;base64,AAA", bg: "red;x" })]), null, true);
chk("junk is cleaned for the admin too (no javascript:/data: link, no bad bg)", P(r).items[0].link === "" && P(r).items[0].logo_url === "" && P(r).items[0].bg === "", r);
chk("empty / null / junk -> ''", guardSponsorWrite(null, null, false) === "" && guardSponsorWrite("{{", null, false) === "" && guardSponsorWrite(W([]), null, true) === "" && guardSponsorWrite(W([{}, null, 5]), null, false) === "");
r = guardSponsorWrite(W(Array.from({ length: 20 }, (_, i) => I("n" + i)), 99999), null, false);
chk("max 8 banners, seconds clamp to 120", P(r).items.length === 8 && P(r).seconds === 120);
chk("seconds: missing -> 8, 1 -> 3", P(guardSponsorWrite({ items: [I("a")] }, null, false)).seconds === 8 && P(guardSponsorWrite(W([I("a")], 1), null, false)).seconds === 3);
chk("object input works as well as text", st(guardSponsorWrite({ seconds: 5, items: [I("O")] }, null, false)) === "O:pending");
chk("seconds can be changed by the organizer without a new approval", st(guardSponsorWrite(W([I("A", { link: "https://a.bg/" })], 30), stored, false)) === "A:approved");
// same cleaning as the client
for (const [a, e] of [["site.bg", "https://site.bg/"], ["site.bg:8080", "https://site.bg:8080/"], ["javascript:alert(1)", ""], ["JaVaScRiPt:1", ""], ["mailto:a@b.bg", ""], ["//evil", ""], ["localhost", ""], ["ftp://a.bg", ""], ["http://a.bg", "http://a.bg/"]] as const)
  chk(`cleanLink(${a}) = ${e}`, cleanLink(a) === e, cleanLink(a));
chk("cleanLogo", cleanLogo("/img/a.png") === "/img/a.png" && cleanLogo("//x.bg/a.png") === "" && cleanLogo("javascript:x") === "" && cleanLogo("https://x.bg/a.png") === "https://x.bg/a.png");
// league config
let cfg = guardLeagueConfigSponsors(JSON.stringify({ foo: 1, version: 3, sponsorBanners: P(W([I("L", { status: "approved" })])) }), null, false) as string;
chk("league config: sponsors pending, the rest untouched", JSON.parse(cfg).foo === 1 && JSON.parse(cfg).version === 3 && JSON.parse(cfg).sponsorBanners.items[0].status === "pending", cfg);
const oldCfg = JSON.stringify({ sponsorBanners: P(W([I("L", { status: "approved" })])) });
cfg = guardLeagueConfigSponsors(JSON.stringify({ x: 2, sponsorBanners: P(W([I("L", { status: "pending" })])) }), oldCfg, false) as string;
chk("league config: unchanged banner keeps the approval", JSON.parse(cfg).sponsorBanners.items[0].status === "approved");
chk("league config without the key is returned as it is", guardLeagueConfigSponsors('{"a":1}', oldCfg, false) === '{"a":1}');
chk("league config that is not JSON is returned as it is", guardLeagueConfigSponsors("{{", oldCfg, false) === "{{" && guardLeagueConfigSponsors(null, oldCfg, false) === null && guardLeagueConfigSponsors("[1]", oldCfg, false) === "[1]");
cfg = guardLeagueConfigSponsors(JSON.stringify({ sponsorBanners: { seconds: 5, items: [] } }), oldCfg, false) as string;
chk("league config: all banners removed -> the key is gone", !("sponsorBanners" in JSON.parse(cfg)));

// ---- database ----
await sql`DELETE FROM competitions`; await sql`DELETE FROM water_bodies`; await sql`DELETE FROM users`;
const mk = async (email: string, role = "user") => (await sql`INSERT INTO users (email, full_name, role, roles, email_verified, terms_accepted_at) VALUES (${email}, ${email}, ${role}, ${[role]}, TRUE, now()) RETURNING *`)[0] as any;
const A = await mk("a@x.bg"), B = await mk("b@x.bg"), ADM = await mk("adm@x.bg", "admin");
const WB = (await sql`INSERT INTO water_bodies (name, created_by_id) VALUES ('Тест язовир', ${A.id}) RETURNING id`)[0].id as string;
const WBA = (await sql`INSERT INTO water_bodies (name, created_by_id) VALUES ('Админ язовир', ${ADM.id}) RETURNING id`)[0].id as string;
const tok: Record<string, string> = {};
for (const u of [A, B, ADM]) tok[u.email] = await issueSession(u as never);
const ent = async (email: string | null, method: string, path: string[], body?: any) => {
  const headers: any = { "content-type": "application/json", "x-forwarded-for": "10.9.9.1" };
  if (email) headers.authorization = `Bearer ${tok[email]}`;
  const req = new Request(`http://localhost/api/entities/${path.join("/")}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const user = await getUserFromRequest(req);
  const res = await handleEntitiesRoute(req, path, user);
  return { status: res.status, body: await res.json().catch(() => null) };
};
const compSp = async (id: string) => (await sql`SELECT sponsor_banners FROM competitions WHERE id = ${id}`)[0].sponsor_banners as string;
const okS = (x: { status: number }) => x.status === 200 || x.status === 201;

// competition: the organizer claims "approved"
let c = await ent("a@x.bg", "POST", ["Competition"], { water_body_id: WB, title: "Състезание", status: "open", sponsor_banners: W([I("Алфа", { status: "approved", link: "https://alfa.bg/" }), I("Бета", { status: "approved" })]) });
chk("organizer creates a competition with two banners that claim 'approved'", okS(c), c);
const id = c.body.id;
chk("... stored as pending (both)", st(await compSp(id)) === "Алфа:pending,Бета:pending", await compSp(id));
chk("... the create answer says pending too", st(c.body.sponsor_banners) === "Алфа:pending,Бета:pending");
let g = await ent("b@x.bg", "GET", ["Competition", id]);
chk("other users read the record: the banners are there but pending (the client does not show them)", g.status === 200 && st(g.body.sponsor_banners) === "Алфа:pending,Бета:pending");
// organizer tries to approve himself
let u = await ent("a@x.bg", "PUT", ["Competition", id], { sponsor_banners: W([I("Алфа", { status: "approved", link: "https://alfa.bg/" })]) });
chk("organizer updates and sends 'approved' -> still pending", okS(u) && st(await compSp(id)) === "Алфа:pending", await compSp(id));
// admin approves
u = await ent("adm@x.bg", "PUT", ["Competition", id], { sponsor_banners: W([I("Алфа", { status: "approved", link: "https://alfa.bg/" }), I("Бета", { status: "rejected" })]) });
chk("admin approves one and rejects the other", okS(u) && st(await compSp(id)) === "Алфа:approved,Бета:rejected", await compSp(id));
// organizer re-saves the form unchanged (the client sends back what it read)
u = await ent("a@x.bg", "PUT", ["Competition", id], { title: "Състезание 2", sponsor_banners: W([I("Алфа", { status: "pending", link: "https://alfa.bg/" }), I("Бета", { status: "approved" })], 12) });
chk("organizer saves again (other field, seconds changed, wrong statuses): approved stays approved, rejected stays rejected", okS(u) && st(await compSp(id)) === "Алфа:approved,Бета:rejected" && P(await compSp(id)).seconds === 12, await compSp(id));
// organizer edits the approved banner
u = await ent("a@x.bg", "PUT", ["Competition", id], { sponsor_banners: W([I("Алфа", { status: "approved", link: "https://alfa.bg/new" })]) });
chk("organizer changes the link of the approved banner -> pending again", okS(u) && st(await compSp(id)) === "Алфа:pending", await compSp(id));
// someone else
u = await ent("b@x.bg", "PUT", ["Competition", id], { sponsor_banners: W([I("Чужд", { status: "approved" })]) });
chk("another user cannot change the banners", u.status >= 400 && st(await compSp(id)) === "Алфа:pending", u.status);
u = await ent(null, "PUT", ["Competition", id], { sponsor_banners: W([I("Anon", { status: "approved" })]) });
chk("no user cannot change the banners", u.status >= 400 && st(await compSp(id)) === "Алфа:pending", u.status);
// bulk-update
u = await ent("a@x.bg", "PUT", ["Competition", "bulk-update"], { records: [{ id, sponsor_banners: W([I("Bulk", { status: "approved" })]) }] });
chk("bulk-update by the organizer: pending", st(await compSp(id)) === "Bulk:pending", await compSp(id));
u = await ent("adm@x.bg", "PUT", ["Competition", "bulk-update"], { records: [{ id, sponsor_banners: W([I("Bulk", { status: "approved" })]) }] });
chk("bulk-update by the admin: approved", st(await compSp(id)) === "Bulk:approved", await compSp(id));
// (bulk-create is not a way to make a Competition: the rule "relation_owner" needs the record, and the route checks without one)
// admin creates his own
c = await ent("adm@x.bg", "POST", ["Competition"], { water_body_id: WBA, title: "Админско", status: "open", sponsor_banners: W([I("Адм")]) });
chk("admin creates a competition: his banner is approved at once", okS(c) && st(await compSp(c.body.id)) === "Адм:approved", await compSp(c.body.id));
// clone: an organizer copies a competition with approved banners
c = await ent("a@x.bg", "POST", ["Competition"], { water_body_id: WB, title: "Копие", status: "open", sponsor_banners: await compSp(c.body.id) });
chk("a copy of a competition made by an organizer starts pending", okS(c) && st(await compSp(c.body.id)) === "Адм:pending", await compSp(c.body.id));
// removing
u = await ent("a@x.bg", "PUT", ["Competition", id], { sponsor_banners: "" });
chk("organizer removes all banners ('')", okS(u) && (await compSp(id)) === "");

// league
const L = await ent("a@x.bg", "POST", ["League"], { name: "Лига", config: JSON.stringify({ sponsorBanners: P(W([I("ЛигаСпонсор", { status: "approved" })])) }) });
chk("organizer creates a league whose banner claims 'approved'", okS(L), L);
const lid = L.body.id;
const lcfg = async () => JSON.parse((await sql`SELECT config FROM leagues WHERE id::text = ${lid}`)[0].config);
chk("... stored pending", (await lcfg()).sponsorBanners.items[0].status === "pending", await lcfg());
u = await ent("adm@x.bg", "PUT", ["League", lid], { config: JSON.stringify({ ...(await lcfg()), sponsorBanners: { seconds: 8, items: [{ ...(await lcfg()).sponsorBanners.items[0], status: "approved" }] } }) });
chk("admin approves the league banner", okS(u) && (await lcfg()).sponsorBanners.items[0].status === "approved", u.body);
u = await ent("a@x.bg", "PUT", ["League", lid], { config: JSON.stringify({ ...(await lcfg()), sponsorBanners: { seconds: 20, items: [{ ...(await lcfg()).sponsorBanners.items[0], status: "pending" }, { name: "Втори", status: "approved" }] } }) });
const after = await lcfg();
chk("organizer saves the league again: the approved one stays, the new one is pending, seconds changed", okS(u) && after.sponsorBanners.items.map((i: any) => `${i.name}:${i.status}`).join(",") === "ЛигаСпонсор:approved,Втори:pending" && after.sponsorBanners.seconds === 20, after);
u = await ent("a@x.bg", "PUT", ["League", lid], { config: JSON.stringify({ ...(await lcfg()), sponsorBanners: { seconds: 20, items: [{ name: "ЛигаСпонсор", status: "approved", link: "https://nov.bg" }] } }) });
chk("organizer changes the league banner -> pending", okS(u) && (await lcfg()).sponsorBanners.items[0].status === "pending");
u = await ent("b@x.bg", "PUT", ["League", lid], { config: JSON.stringify({ sponsorBanners: { items: [{ name: "Чужд", status: "approved" }] } }) });
chk("another user cannot change the league", u.status >= 400 && (await lcfg()).sponsorBanners.items[0].name === "ЛигаСпонсор", u.status);
const lg = await ent("b@x.bg", "GET", ["League", lid]);
chk("anybody reads the league (public page)", lg.status === 200 && JSON.parse(lg.body.config).sponsorBanners.items[0].status === "pending");
console.log(`${ok} ok, ${bad} FAIL`);
await sql.end(); process.exit(bad ? 1 : 0);
