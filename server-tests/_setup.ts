// Tables that the server creates itself on first use (not in schema.sql) - made once so that every test starts from a clean, known database.
import { sql } from "../server/db.js";
import { ensureScheduleTable } from "../server/lib/pushSchedule.js";
import { ensurePushTables } from "../server/lib/webPush.js";
await ensurePushTables();
await ensureScheduleTable();
await sql.end();
