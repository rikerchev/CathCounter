import { sql } from "../server/db.js";
import { handleEntitiesRoute } from "../server/routes/entities.js";
import { getUserFromRequest } from "../server/middleware/auth.js";
import { issueSession } from "../server/lib/sessionPolicy.js";
let ok = 0, bad = 0; const chk = (n: string, c: unknown, x?: unknown) => { if (c) { ok++; console.log("ok  ", n); } else { bad++; console.log("FAIL", n, JSON.stringify(x)); } };
const hasCol = async () => (await sql`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'competition_registrations' AND column_name = 'round_status'`)[0].n === 1;
const hadCol = await hasCol(); // in CI another test file may already have added it; then only the "exists after the write" check below counts
await sql`DELETE FROM competition_registrations`; await sql`DELETE FROM competitions`; await sql`DELETE FROM water_bodies`; await sql`DELETE FROM users`;
const mk = async (email: string, role = "user") => (await sql`INSERT INTO users (email, full_name, role, roles, email_verified, terms_accepted_at) VALUES (${email}, ${email}, ${role}, ${[role]}, TRUE, now()) RETURNING id, email, role`)[0];
const ORG = await mk("org@x.bg"), PART = await mk("part@x.bg"), STR = await mk("str@x.bg"), ADM = await mk("adm@x.bg", "admin");
const WB = (await sql`INSERT INTO water_bodies (name, created_by_id) VALUES ('Тест язовир', ${ORG.id}) RETURNING id`)[0].id as string;
const tok: Record<string, string> = {};
for (const u of [ORG, PART, STR, ADM]) tok[u.email] = await issueSession(u as never);
const ent = async (email: string | null, method: string, path: string[], body?: any) => {
  const headers: any = { "content-type": "application/json", "x-forwarded-for": "10.9.9.2" };
  if (email) headers.authorization = `Bearer ${tok[email]}`;
  const req = new Request(`http://localhost/api/entities/${path.join("/")}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const user = await getUserFromRequest(req);
  const res = await handleEntitiesRoute(req, path, user);
  return { status: res.status, body: await res.json().catch(() => null) };
};
const okS = (x: { status: number }) => x.status === 200 || x.status === 201;
const RS = async (id: string) => (await sql`SELECT round_status FROM competition_registrations WHERE id = ${id}`)[0].round_status as string | null;

let c = await ent("org@x.bg", "POST", ["Competition"], { water_body_id: WB, title: "FIPSed тест", status: "open", scoring_system: "fipsed", rounds_count: 2, max_participants: 10 });
chk("organizer creates a competition with scoring_system 'fipsed' (no schema change needed)", okS(c) && c.body.scoring_system === "fipsed", c);
const cid = c.body.id;
// the organizer adds two participants (as the app does: create by the organizer)
const r1 = await ent("org@x.bg", "POST", ["CompetitionRegistration"], { competition_id: cid, participant_name: "Иван" });
const r2 = await ent("org@x.bg", "POST", ["CompetitionRegistration"], { competition_id: cid, participant_name: "Петър" });
chk("two registrations created", okS(r1) && okS(r2), [r1, r2]);
const id1 = r1.body.id, id2 = r2.body.id;
// the participant registers himself
const rp = await ent("part@x.bg", "POST", ["CompetitionRegistration"], { competition_id: cid, participant_name: "Участник", participant_phone: "+359 88 712 3456", round_status: JSON.stringify(["dsq"]) });
chk("a participant registers himself and sends round_status -> it is not stored", okS(rp) && (await RS(rp.body.id)) === null, [rp.status, rp.body]);
chk("the answer to the participant has no round_status", okS(rp) && !rp.body.round_status);
const idp = rp.body.id;

// organizer writes the status
let u = await ent("org@x.bg", "PUT", ["CompetitionRegistration", id1], { round_status: JSON.stringify(["", "dsq"]) });
chk("organizer writes round_status on the first use (the column is added lazily)", okS(u) && (await hasCol()), u);
chk("... stored", (await RS(id1)) === JSON.stringify(["", "dsq"]), await RS(id1));
chk("... and returned by a read", (await ent("org@x.bg", "GET", ["CompetitionRegistration", id1])).body?.round_status === JSON.stringify(["", "dsq"]));
// participant tries
u = await ent("part@x.bg", "PUT", ["CompetitionRegistration", idp], { round_status: JSON.stringify(["dns"]), participant_name: "Участник2" });
chk("the participant cannot write round_status on his own registration (the name is saved)", okS(u) && (await RS(idp)) === null && (await sql`SELECT participant_name FROM competition_registrations WHERE id = ${idp}`)[0].participant_name === "Участник2", [u.status, await RS(idp)]);
u = await ent("part@x.bg", "PUT", ["CompetitionRegistration", id1], { round_status: JSON.stringify(["dns", "dns"]) });
chk("the participant cannot write on someone else's registration", (u.status >= 400 || (await RS(id1)) === JSON.stringify(["", "dsq"])) && (await RS(id1)) === JSON.stringify(["", "dsq"]), [u.status, await RS(id1)]);
u = await ent("str@x.bg", "PUT", ["CompetitionRegistration", id1], { round_status: JSON.stringify(["dns"]) });
chk("a stranger cannot", (await RS(id1)) === JSON.stringify(["", "dsq"]), [u.status, await RS(id1)]);
u = await ent(null, "PUT", ["CompetitionRegistration", id1], { round_status: JSON.stringify(["dns"]) });
chk("an anonymous caller cannot", u.status >= 400 && (await RS(id1)) === JSON.stringify(["", "dsq"]), u.status);
// bulk-update by the organizer: set, change, clear with null
u = await ent("org@x.bg", "PUT", ["CompetitionRegistration", "bulk-update"], { records: [{ id: id1, round_status: JSON.stringify(["dns"]) }, { id: id2, round_status: JSON.stringify(["dsq", "dns"]) }] });
chk("bulk-update by the organizer sets both", okS(u) && (await RS(id1)) === JSON.stringify(["dns"]) && (await RS(id2)) === JSON.stringify(["dsq", "dns"]), [u.status, await RS(id1), await RS(id2)]);
u = await ent("org@x.bg", "PUT", ["CompetitionRegistration", "bulk-update"], { records: [{ id: id1, round_status: null }, { id: id2, round_status: null, catch_results: JSON.stringify([5]) }] });
chk("bulk-update with null clears the status (the redraw / the reset)", okS(u) && (await RS(id1)) === null && (await RS(id2)) === null, [u.status, await RS(id1), await RS(id2)]);
u = await ent("part@x.bg", "PUT", ["CompetitionRegistration", "bulk-update"], { records: [{ id: idp, round_status: JSON.stringify(["dsq"]) }, { id: id1, round_status: JSON.stringify(["dsq"]) }] });
chk("bulk-update by a participant writes no status", (await RS(idp)) === null && (await RS(id1)) === null, [u.status, await RS(idp), await RS(id1)]);
u = await ent("str@x.bg", "PUT", ["CompetitionRegistration", "bulk-update"], { records: [{ id: id1, round_status: JSON.stringify(["dsq"]) }] });
chk("bulk-update by a stranger writes no status", (await RS(id1)) === null, [u.status, await RS(id1)]);
// admin
u = await ent("adm@x.bg", "PUT", ["CompetitionRegistration", idp], { round_status: JSON.stringify(["", "dns"]) });
chk("the administrator writes round_status", okS(u) && (await RS(idp)) === JSON.stringify(["", "dns"]), [u.status, await RS(idp)]);
// the participant, after the admin wrote it, edits his data: the status stays
u = await ent("part@x.bg", "PUT", ["CompetitionRegistration", idp], { participant_name: "Участник3" });
chk("a later edit of the participant keeps the status", okS(u) && (await RS(idp)) === JSON.stringify(["", "dns"]), await RS(idp));
// a participant cannot cancel and clear
u = await ent("part@x.bg", "PUT", ["CompetitionRegistration", idp], { round_status: null });
chk("the participant cannot clear it either", (await RS(idp)) === JSON.stringify(["", "dns"]), await RS(idp));
// reading by others
const lst = await ent("str@x.bg", "GET", ["CompetitionRegistration"]);
chk("a read of the list works (the public standings read it)", lst.status === 200, lst.status);
// scoring_system survives an update by the organizer and cannot be set by a stranger
u = await ent("str@x.bg", "PUT", ["Competition", cid], { scoring_system: "classic" });
chk("a stranger cannot change the scoring system", (await sql`SELECT scoring_system FROM competitions WHERE id = ${cid}`)[0].scoring_system === "fipsed", u.status);
u = await ent("org@x.bg", "PUT", ["Competition", cid], { scoring_system: "classic" });
chk("the organizer can change it (while no results are entered)", okS(u) && (await sql`SELECT scoring_system FROM competitions WHERE id = ${cid}`)[0].scoring_system === "classic", u.status);
// parallel first use in a fresh process is not needed (the column exists); a second write is idempotent
u = await ent("org@x.bg", "PUT", ["CompetitionRegistration", id1], { round_status: JSON.stringify(["dsq"]) });
chk("a second write after the column exists is fine", okS(u) && (await RS(id1)) === JSON.stringify(["dsq"]));
console.log(`${ok} ok, ${bad} FAIL`);
await sql.end(); process.exit(bad ? 1 : 0);
