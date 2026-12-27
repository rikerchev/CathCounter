import { sql } from "../server/db.js";
import { handleEntitiesRoute } from "../server/routes/entities.js";
import { handleCommunityRoute } from "../server/routes/community.js";
import { getUserFromRequest } from "../server/middleware/auth.js";
import { issueSession } from "../server/lib/sessionPolicy.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
await sql`DELETE FROM baits`; await sql`DELETE FROM user_inventories`; await sql`DELETE FROM catches`; await sql`DELETE FROM users`;
const mk = async (email: string, role = "user") => (await sql`INSERT INTO users (email, full_name, role, roles, email_verified, terms_accepted_at) VALUES (${email}, ${email}, ${role}, ${[role]}, TRUE, now()) RETURNING *`)[0] as any;
const A = await mk("a@x.bg"), B = await mk("b@x.bg"), ADM = await mk("adm@x.bg", "admin");
const tok: Record<string, string> = {};
for (const u of [A, B, ADM]) tok[u.email] = await issueSession(u as never);
const bait = async (o: any, name: string, cat: string) => sql`INSERT INTO baits (name, category, created_by_id) VALUES (${name}, ${cat}, ${o.id})`;
const inv = async (o: any, name: string, cat: string) => sql`INSERT INTO user_inventories (item_name, category, created_by_id) VALUES (${name}, ${cat}, ${o.id})`;
await bait(A, "Daiwa A-rod", "rod"); await bait(A, "Червената A", "groundbait");
await bait(B, "Shimano B-rod", "rod"); await bait(B, "Царевица B", "bait");
await bait(ADM, "Admin-rod", "rod");
await inv(A, "Inv A rod", "rod"); await inv(B, "Inv B rod", "rod"); await inv(B, "Inv B ground", "groundbait"); await inv(ADM, "Inv Admin", "bait");
// catches: admin must still see all catches (admin statistics)
await sql`INSERT INTO catches (species, created_by_id) VALUES ('шаран', ${A.id}), ('каракуда', ${B.id})`;
const ent = async (email: string, method: string, path: string[], body?: any, qs = "") => {
  const req = new Request(`http://localhost/api/entities/${path.join("/")}${qs}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${tok[email]}`, "x-forwarded-for": "10.1.1.1" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const user = await getUserFromRequest(req);
  const r = await handleEntitiesRoute(req, path, user);
  return { status: r.status, body: await r.json().catch(() => null) };
};
const names = (r: any, k: string) => (Array.isArray(r.body) ? r.body.map((x: any) => x[k]).sort().join("|") : JSON.stringify(r.body));
for (const [E, k] of [["Bait", "name"], ["UserInventory", "item_name"]] as const) {
  const a = await ent("a@x.bg", "GET", [E]); const b = await ent("b@x.bg", "GET", [E]); const adm = await ent("adm@x.bg", "GET", [E]);
  console.log(E, "admin list:", names(adm, k));
  chk(`${E}: user A list = only A`, a.status === 200 && a.body.every((x: any) => x.created_by_id === A.id) && a.body.length === (E === "Bait" ? 2 : 1), names(a, k));
  chk(`${E}: user B list = only B`, b.body.every((x: any) => x.created_by_id === B.id), names(b, k));
  chk(`${E}: ADMIN list = only the admin's own`, adm.status === 200 && adm.body.length >= 1 && adm.body.every((x: any) => x.created_by_id === ADM.id), names(adm, k));
  const f1 = await ent("adm@x.bg", "POST", [E, "filter"], {});
  chk(`${E}: ADMIN filter {} = only own`, f1.body.every((x: any) => x.created_by_id === ADM.id) && f1.body.length >= 1, names(f1, k));
  const f2 = await ent("adm@x.bg", "POST", [E, "filter"], { category: "rod" });
  chk(`${E}: ADMIN filter {category:rod} = only own rod (none from A / B)`, f2.body.every((x: any) => x.created_by_id === ADM.id) && f2.body.length === (E === "Bait" ? 1 : 0), names(f2, k));
  const s = await ent("adm@x.bg", "GET", [E], undefined, "?sort=-created_date&limit=500");
  chk(`${E}: ADMIN list with sort/limit = only own`, s.body.every((x: any) => x.created_by_id === ADM.id), names(s, k));
  const f3 = await ent("a@x.bg", "POST", [E, "filter"], { category: "rod" });
  chk(`${E}: user A filter rod = only A's`, f3.body.length === 1 && f3.body[0].created_by_id === A.id, names(f3, k));
}
// creating and changing own rows still works for admin and users
const cr = await ent("adm@x.bg", "POST", [ "Bait" ], { name: "Нова захранка", category: "groundbait" });
chk("ADMIN creates own bait; list now has it", cr.status === 200 || cr.status === 201, cr);
const adm2 = await ent("adm@x.bg", "GET", ["Bait"]);
chk("…and the admin list = 2 own rows", adm2.body.length === 2 && adm2.body.every((x: any) => x.created_by_id === ADM.id), names(adm2, "name"));
const idA = (await sql`SELECT id FROM baits WHERE name='Daiwa A-rod'`)[0].id;
const gotA = await ent("adm@x.bg", "GET", ["Bait", idA]);
chk("ADMIN GET by id of A's bait -> 404; of own bait -> 200", gotA.status === 404 && (await ent("adm@x.bg", "GET", ["Bait", (await sql`SELECT id FROM baits WHERE name='Admin-rod'`)[0].id])).status === 200, gotA.status);
const gotU = await ent("a@x.bg", "GET", ["Bait", (await sql`SELECT id FROM baits WHERE name='Shimano B-rod'`)[0].id]);
chk("user A GET by id of B's bait -> not 200", gotU.status !== 200, gotU.status);
// other entities not changed: admin still sees ALL catches (admin statistics), user sees own
const ca = await ent("adm@x.bg", "GET", ["Catch"]); const cu = await ent("a@x.bg", "GET", ["Catch"]);
chk("ADMIN still lists all catches (admin statistics need it)", ca.body.length === 2, names(ca, "species"));
chk("user A lists only own catch", cu.body.length === 1 && cu.body[0].created_by_id === A.id);

// community feed: only the allowed fields
const creq = new Request("http://localhost/api/community/catches", { headers: { authorization: `Bearer ${tok["adm@x.bg"]}` } });
await sql`UPDATE catches SET bait='царевица', feeder='червена', distance='60', hook_size='10', line='0.25', rod=3, rod_model='Daiwa X', rig_details='hair', feeder_basket='60g', location='Зворница' WHERE created_by_id=${A.id}`;
const cu2 = await getUserFromRequest(creq); const cr2 = await handleCommunityRoute(creq, ["catches"], cu2); const rows: any[] = await cr2.json();
console.log("community keys:", Object.keys(rows[0] ?? {}).join(","));
const row = rows.find((r) => r.bait === "царевица"); const keys = Object.keys(row ?? {});
chk("community feed returns another angler's catch with bait / groundbait / distance / location", !!row && row.feeder === "червена" && row.distance === "60" && row.location === "Зворница", rows);
chk("community feed has NO rod / rod_model / hook_size / line / user id / notes", !keys.some((k) => /^(rod|rod_model|hook_size|line|created_by_id|created_by|notes|photo|feeder_basket)$/.test(k)), keys);
chk("community feed still has species, location, weather, bait, groundbait, distance", ["species", "location", "feeder", "bait", "distance", "air_temperature", "cloudiness", "wind_speed", "weight", "date"].every((k) => keys.includes(k)), keys);
console.log(ok, "ok /", bad, "bad"); process.exit(bad ? 1 : 0);
