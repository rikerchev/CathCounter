// Runs the server tests one by one against the database in DATABASE_URL (a TEST database, never the real one).
//   DATABASE_URL=postgres://user:pass@127.0.0.1:5432/cctest JWT_SECRET=<any 24+ chars> node server-tests/run.mjs
// The schema must already be applied: psql "$DATABASE_URL" -f server/schema/schema.sql
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL || "";
if (!url) { console.error("DATABASE_URL is not set"); process.exit(2); }
// safety: the tests DELETE rows from users, catches, ... - refuse anything that does not look like a test database
if (!/(^|[\/_-])(test|cctest|ci)([_-]|$|\?)/i.test(url.split("/").pop() || "") && process.env.ALLOW_ANY_DB !== "yes") {
  console.error("Refusing to run: the database name must contain 'test' (or 'ci'). The tests delete rows. Set ALLOW_ANY_DB=yes only for a throw-away database.");
  process.exit(2);
}
process.env.JWT_SECRET ||= "ci-test-secret-ci-test-secret-123456";
process.env.PUBLIC_APP_URL ||= "http://localhost";
const tsx = ["npx", "--no-install", "tsx"];
const run = (file) => spawnSync(tsx[0], [...tsx.slice(1), path.join(dir, file)], { encoding: "utf8", env: process.env, timeout: 300000 });

const setup = run("_setup.ts");
if (setup.status !== 0) { console.error("setup failed\n" + setup.stdout + setup.stderr); process.exit(1); }

const files = readdirSync(dir).filter((f) => /^t\d+\.ts$/.test(f)).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)));
let failed = 0, total = 0;
for (const f of files) {
  const r = run(f);
  const out = (r.stdout || "") + (r.stderr || "");
  const okCount = (out.match(/^ok /gm) || []).length;
  const failLines = out.split("\n").filter((l) => /^FAIL/.test(l));
  const pass = r.status === 0 && failLines.length === 0;
  total++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${f}  (${okCount} checks ok${failLines.length ? ", " + failLines.length + " failed" : ""})`);
  if (!pass) { failed++; console.log(failLines.slice(0, 10).join("\n") || out.slice(-1500)); }
}
console.log(`\n${total - failed}/${total} test files passed`);
process.exit(failed ? 1 : 0);
