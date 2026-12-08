import { sql } from "../db.js";

// v6.072 — helpers for the tables that are created on first use.
//
// Why: `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` (added in v6.071) takes an ACCESS EXCLUSIVE lock on the table EVEN WHEN
// Row Level Security is already on. Every cold serverless instance ran it once, so right after a deploy (many new instances at
// the same moment) the queries of the app queued behind these locks and the requests ran into the 9 s timeout (504 on
// /api/messages/inbox in the Vercel log). Reading the catalogue takes no lock on the tables, so the statement is run only when
// the table really lacks Row Level Security (once in the life of the database), and the whole "create on first use" block of
// a table can be skipped when everything is already in place.

const NAME_RE = /^[a-z_][a-z0-9_]*$/;

/** True when every one of the tables exists and already has Row Level Security switched on (no lock is taken). */
export async function tablesSecured(tables: string[]): Promise<boolean> {
  const rows = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n
    FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
    WHERE s.nspname = current_schema() AND c.relkind = 'r' AND c.relrowsecurity AND c.relname IN ${sql(tables)}
  `;
  return (rows[0]?.n ?? 0) === tables.length;
}

/** True when the column exists (catalogue read, no lock). */
export async function hasColumn(table: string, column: string): Promise<boolean> {
  const rows = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = ${table} AND column_name = ${column}
  `;
  return (rows[0]?.n ?? 0) > 0;
}

/**
 * Switches Row Level Security on for the tables that exist and do not have it yet. The tables that already have it are not
 * touched (no lock). A failure is only logged: the app connects as the owner of the tables and is exempt from the policy anyway,
 * this only closes the automatic API of Supabase to them.
 */
export async function enableRls(tables: string[], tag: string): Promise<void> {
  let todo: string[] = [];
  try {
    const rows = await sql<{ relname: string }[]>`
      SELECT c.relname
      FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
      WHERE s.nspname = current_schema() AND c.relkind = 'r' AND NOT c.relrowsecurity AND c.relname IN ${sql(tables)}
    `;
    todo = rows.map((r) => r.relname);
  } catch (e) {
    console.warn(`[${tag}] RLS check:`, (e as Error)?.message);
    return;
  }
  for (const t of todo) {
    if (!NAME_RE.test(t)) continue; // the names are constants of the code; this only keeps a surprise out of unsafe()
    try {
      await sql.unsafe(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    } catch (e) {
      console.warn(`[${tag}] RLS on ${t}:`, (e as Error)?.message);
    }
  }
}
