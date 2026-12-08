import { sql } from "../db.js";

// v6.082 — columns that are added "on first use" (a migration the admin may not have applied yet).
//
// Why this file exists: `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` takes an ACCESS EXCLUSIVE lock on the table even when the column is
// already there (the same thing that caused the 504 of the inbox in 6.072). The code ran such statements once per cold serverless
// instance (catches x5, users, competition_registrations, sector_availabilities ...) - in the Vercel log of 8 December the NOTICE lines
// "column ... already exists, skipping" of /api/entities/Catch are exactly these - and every other query of the table queued behind
// them, which ended as "[timeout] ... > 4000 ms" and "CONNECTION_DESTROYED". Now the catalogue is read first (no lock on the table), the
// statement is sent only for a column that is really missing (once in the life of the database), and it waits for the lock at most
// `lockMs` (it is rolled back and tried again later instead of blocking the table).

const NAME_RE = /^[a-z_][a-z0-9_]*$/;
const TYPE_RE = /^(TEXT|BOOLEAN|TIMESTAMPTZ|DOUBLE PRECISION|INTEGER)( NOT NULL DEFAULT (TRUE|FALSE))?$/;

export interface ColumnSpec { name: string; type: string }

/** The names (of `names`) that the table does not have yet (a catalogue read, no lock on the table). Throws when the catalogue cannot be read. */
export async function missingColumns(table: string, names: string[]): Promise<string[]> {
  const rows = await sql<{ column_name: string }[]>`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = ${table} AND column_name IN ${sql(names)}
  `;
  const have = new Set(rows.map((r) => r.column_name));
  return names.filter((n) => !have.has(n));
}

/**
 * Makes sure the table has these columns. Returns true when all of them exist afterwards, false when it could not be done (a table that
 * does not exist, a lock that was not given in time, ...) - the reason is only logged: the callers always carry on without the column.
 * The table and the columns are constants of the code, never taken from a request.
 */
export async function addColumns(table: string, cols: ColumnSpec[], tag: string, lockMs = 3000): Promise<boolean> {
  if (!NAME_RE.test(table) || cols.some((c) => !NAME_RE.test(c.name) || !TYPE_RE.test(c.type))) {
    console.warn(`[${tag}] columns: bad name or type`);
    return false;
  }
  try {
    const todo = new Set(await missingColumns(table, cols.map((c) => c.name)));
    if (todo.size === 0) return true;
    const parts = cols.filter((c) => todo.has(c.name)).map((c) => `ADD COLUMN IF NOT EXISTS ${c.name} ${c.type}`).join(", ");
    // one text without parameters = the simple protocol = one implicit transaction: SET LOCAL lasts until the ALTER is done or rolled back
    await sql.unsafe(`SET LOCAL lock_timeout = '${Math.max(100, Math.min(10000, Math.round(lockMs)))}ms'; ALTER TABLE ${table} ${parts}`);
    return true;
  } catch (e) {
    console.warn(`[${tag}] could not add the columns of ${table}:`, (e as Error)?.message);
    return false;
  }
}
