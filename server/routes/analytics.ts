import { sql } from "../db.js";
import { env } from "../env.js";
import { sha256Hex } from "../lib/hash.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";

// v3.164 — visit statistics of the public (static) pages: /ribolovno-prilozhenie,
// its siblings and the 17-language /xx/... versions (public/*.html).
//
// Privacy by design: no cookie, no IP, no user agent is stored. A page view keeps
// only the page path, the language folder, the referrer's host, the country (from
// the host's own geo header) and a coarse device class. "Unique visitors" use a
// hash of IP + user agent + the DAY + the server secret — it can't be reversed and
// changes every day, so nobody can be followed from one day to the next (the
// numbers are therefore "visitors per day", summed over the chosen period).
//
//   POST /api/analytics/pv        public — called by /t.js from every public page
//   GET  /api/analytics/summary   admin only — ?days=7|30|90|365
//
// The table is created on first use (same statement as the v3.164 migration).

const LANGS = new Set(["cs", "de", "en", "es", "fr", "hu", "it", "mk", "nl", "pl", "ro", "ru", "sk", "sr", "tr", "uk"]);
const PATH_RE = /^\/[a-z0-9\-/]{0,120}$/i;
const BOT_RE = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|monitor|curl|wget|python|node-fetch|axios/i;
const RETENTION_DAYS = 400;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function ensureTable(): Promise<void> {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS page_views (
      id BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      path TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'bg',
      ref_host TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT 'desktop',
      visitor_hash TEXT NOT NULL
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_page_views_created_at ON page_views (created_at)`);
  await sql.unsafe(`ALTER TABLE page_views ENABLE ROW LEVEL SECURITY`);
}

function deviceOf(ua: string): string {
  if (/ipad|tablet|kindle|silk/i.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android/i.test(ua)) return "mobile";
  return "desktop";
}

function refHostOf(ref: unknown): string {
  if (typeof ref !== "string" || !ref) return "";
  try {
    return new URL(ref).hostname.replace(/^www\./, "").toLowerCase().slice(0, 100);
  } catch {
    return "";
  }
}

async function recordView(req: Request): Promise<Response> {
  let body: { p?: unknown; r?: unknown } = {};
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new Response(null, { status: 204 });
  }
  const rawPath = typeof body.p === "string" ? body.p.split(/[?#]/)[0] : "";
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
  const ua = req.headers.get("user-agent") || "";
  if (!PATH_RE.test(path) || !ua || BOT_RE.test(ua)) return new Response(null, { status: 204 });

  const first = path.split("/")[1] || "";
  const lang = LANGS.has(first) ? first : "bg";
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const day = new Date().toISOString().slice(0, 10);
  const visitor = await sha256Hex(`${env.JWT_SECRET}|${day}|${ip}|${ua}`);
  const country = (req.headers.get("x-vercel-ip-country") || "").toUpperCase().slice(0, 2);
  const refHost = refHostOf(body.r);

  // v6.071 — one visitor writes at most 60 page views a minute and the whole site at most 3000: the rest is dropped (the table cannot be flooded)
  try {
    const c = await sql<{ mine: number; total: number }[]>`
      SELECT COUNT(*) FILTER (WHERE visitor_hash = ${visitor})::int AS mine, COUNT(*)::int AS total
      FROM page_views WHERE created_at > now() - interval '1 minute'
    `;
    if ((c[0]?.mine ?? 0) >= 60 || (c[0]?.total ?? 0) >= 3000) return new Response(null, { status: 204 });
  } catch {
    // the table may not exist yet - the insert below creates it
  }
  const insert = () => sql`
    INSERT INTO page_views (path, lang, ref_host, country, device, visitor_hash)
    VALUES (${path}, ${lang}, ${refHost}, ${country}, ${deviceOf(ua)}, ${visitor})
  `;
  try {
    await insert();
  } catch (e) {
    if (e instanceof Error && /page_views/.test(e.message)) {
      try {
        await ensureTable();
        await insert();
      } catch (e2) {
        console.error("page view could not be recorded:", e2);
      }
    } else {
      console.error("page view could not be recorded:", e);
    }
  }
  return new Response(null, { status: 204 });
}

// views + visitors (visitors counted per day, then summed) grouped by `expr`.
async function breakdown(expr: string, days: number, limit: number) {
  return sql.unsafe(
    `SELECT key, SUM(views)::int AS views, SUM(visitors)::int AS visitors FROM (
       SELECT ${expr} AS key,
              (created_at AT TIME ZONE 'Europe/Sofia')::date AS d,
              COUNT(*) AS views, COUNT(DISTINCT visitor_hash) AS visitors
       FROM page_views
       WHERE created_at >= now() - ($1 || ' days')::interval
       GROUP BY 1, 2
     ) t GROUP BY key ORDER BY views DESC LIMIT ${limit}`,
    [String(days)],
  );
}

async function summary(url: URL): Promise<Response> {
  const requested = Number(url.searchParams.get("days"));
  const days = [7, 30, 90, 365].includes(requested) ? requested : 30;
  try {
    // Old rows are dropped here (cheap, runs only when the admin looks).
    await sql.unsafe(`DELETE FROM page_views WHERE created_at < now() - interval '${RETENTION_DAYS} days'`);
    const daily = await sql.unsafe(
      `SELECT to_char((created_at AT TIME ZONE 'Europe/Sofia')::date, 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
       FROM page_views
       WHERE created_at >= now() - ($1 || ' days')::interval
       GROUP BY 1 ORDER BY 1`,
      [String(days)],
    );
    const [pages, langs, referrers, countries, devices] = await Promise.all([
      breakdown("path", days, 300),
      breakdown("lang", days, 30),
      breakdown("CASE WHEN ref_host = '' THEN '' ELSE ref_host END", days, 30),
      breakdown("country", days, 30),
      breakdown("device", days, 5),
    ]);
    const totals = (daily as unknown as { views: number; visitors: number }[]).reduce(
      (a, r) => ({ views: a.views + r.views, visitors: a.visitors + r.visitors }),
      { views: 0, visitors: 0 },
    );
    return json({ days, totals, daily, pages, langs, referrers, countries, devices });
  } catch (e) {
    if (e instanceof Error && /page_views/.test(e.message)) {
      // Nothing recorded yet (table not created) — an empty report.
      return json({ days, totals: { views: 0, visitors: 0 }, daily: [], pages: [], langs: [], referrers: [], countries: [], devices: [] });
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// v7.017 — which pages (menus) each signed-in user opens. Visible only to the administrator.
//
//   POST /api/analytics/nav        signed-in user — a batch of {p: path, ago: seconds ago} sent by the app (src/lib/navTracker.js)
//   GET  /api/analytics/user-nav   admin only — ?user_id=<id>&days=7|30|90   what ONE user opened
//   GET  /api/analytics/nav-top    admin only — ?days=7|30|90                which pages all users open (for the menu structure)
//
// What is kept: the user id, the time and the page NAME inside the app (e.g. /active-session). Ids inside a path are replaced by ":id".
// Not kept: the query string, the content of the page (catches, notes), IP address, location, device, keystrokes.
// Kept 90 days, then deleted (cheap clean-up on every admin read and on ~1 of 50 writes); deleted together with the account (ON DELETE CASCADE).
// The text for the users: terms section 20.
// ---------------------------------------------------------------------------

const NAV_RETENTION_DAYS = 90;
const NAV_MAX_BATCH = 30;
const NAV_MAX_PER_HOUR = 400; // one user cannot flood the table
const NAV_PATH_RE = /^\/[a-z0-9\-_/:]{0,100}$/i;

async function ensureNavTable(): Promise<void> {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS user_page_views (
      id BIGSERIAL PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      path TEXT NOT NULL
    )
  `);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_user_page_views_user ON user_page_views (user_id, created_at DESC)`);
  await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_user_page_views_created_at ON user_page_views (created_at)`);
  await sql.unsafe(`ALTER TABLE user_page_views ENABLE ROW LEVEL SECURITY`);
}

// "/competition/3f2c…-uuid" -> "/competition/:id"; the query string and a trailing slash are dropped.
export function normalizeNavPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const base = raw.split(/[?#]/)[0].trim();
  if (!base.startsWith("/")) return null;
  const parts = base.split("/").filter((x, i) => i === 0 || x !== "");
  const cleaned = parts.map((seg, i) => {
    if (i === 0) return seg;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ":id";
    if (/^\d{4,}$/.test(seg) || seg.length >= 20) return ":id";
    return seg.toLowerCase();
  });
  const path = cleaned.join("/") || "/";
  if (!NAV_PATH_RE.test(path)) return null;
  return path;
}

async function recordNav(req: Request, user: AuthUser | null): Promise<Response> {
  if (!user) return json({ error: "Unauthorized" }, 401);
  let body: { items?: unknown; p?: unknown; ago?: unknown } = {};
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new Response(null, { status: 204 });
  }
  const rawItems: { p?: unknown; ago?: unknown }[] = Array.isArray(body.items) ? (body.items as { p?: unknown; ago?: unknown }[]) : [{ p: body.p, ago: body.ago }];
  const paths: string[] = [];
  const agos: number[] = [];
  for (const it of rawItems.slice(0, NAV_MAX_BATCH)) {
    const path = normalizeNavPath(it?.p);
    if (!path) continue;
    const ago = Math.max(0, Math.min(3600, Math.floor(Number(it?.ago) || 0)));
    paths.push(path);
    agos.push(ago);
  }
  if (paths.length === 0) return new Response(null, { status: 204 });

  const insert = async () => {
    const c = await sql<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM user_page_views WHERE user_id = ${user.id} AND created_at > now() - interval '1 hour'`;
    if ((c[0]?.n ?? 0) >= NAV_MAX_PER_HOUR) return;
    await sql.unsafe(
      `INSERT INTO user_page_views (user_id, path, created_at)
       SELECT $1::uuid, t.p, now() - (t.a || ' seconds')::interval
       FROM unnest($2::text[], $3::int[]) AS t(p, a)`,
      [user.id, paths, agos],
    );
  };
  try {
    await insert();
  } catch (e) {
    if (e instanceof Error && /user_page_views/.test(e.message)) {
      try {
        await ensureNavTable();
        await insert();
      } catch (e2) {
        console.error("page names could not be recorded:", e2);
      }
    } else {
      console.error("page names could not be recorded:", e);
    }
  }
  if (Math.random() < 0.02) {
    try {
      await sql.unsafe(`DELETE FROM user_page_views WHERE created_at < now() - interval '${NAV_RETENTION_DAYS} days'`);
    } catch {
      // clean-up is best-effort
    }
  }
  return new Response(null, { status: 204 });
}

function navDays(url: URL): number {
  const requested = Number(url.searchParams.get("days"));
  return [7, 30, 90].includes(requested) ? requested : 30;
}

async function userNav(url: URL): Promise<Response> {
  const userId = url.searchParams.get("user_id") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return json({ error: "Bad user_id" }, 400);
  const days = navDays(url);
  const empty = { days, user_id: userId, total: 0, first_at: null, last_at: null, pages: [], daily: [], recent: [] };
  try {
    await sql.unsafe(`DELETE FROM user_page_views WHERE created_at < now() - interval '${NAV_RETENTION_DAYS} days'`);
    const interval = String(days);
    const [totals, pages, daily, recent] = await Promise.all([
      sql.unsafe(
        `SELECT COUNT(*)::int AS total, MIN(created_at) AS first_at, MAX(created_at) AS last_at
         FROM user_page_views WHERE user_id = $1 AND created_at >= now() - ($2 || ' days')::interval`,
        [userId, interval],
      ),
      sql.unsafe(
        `SELECT path, COUNT(*)::int AS views, MAX(created_at) AS last_at
         FROM user_page_views WHERE user_id = $1 AND created_at >= now() - ($2 || ' days')::interval
         GROUP BY path ORDER BY views DESC, last_at DESC LIMIT 100`,
        [userId, interval],
      ),
      sql.unsafe(
        `SELECT to_char((created_at AT TIME ZONE 'Europe/Sofia')::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS views
         FROM user_page_views WHERE user_id = $1 AND created_at >= now() - ($2 || ' days')::interval
         GROUP BY 1 ORDER BY 1`,
        [userId, interval],
      ),
      sql.unsafe(
        `SELECT path, created_at AS at FROM user_page_views WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 40`,
        [userId],
      ),
    ]);
    const t = (totals as unknown as { total: number; first_at: string | null; last_at: string | null }[])[0];
    return json({ days, user_id: userId, total: t?.total ?? 0, first_at: t?.first_at ?? null, last_at: t?.last_at ?? null, pages, daily, recent });
  } catch (e) {
    if (e instanceof Error && /user_page_views/.test(e.message)) return json(empty);
    throw e;
  }
}

async function navTop(url: URL): Promise<Response> {
  const days = navDays(url);
  try {
    const pages = await sql.unsafe(
      `SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT user_id)::int AS users
       FROM user_page_views WHERE created_at >= now() - ($1 || ' days')::interval
       GROUP BY path ORDER BY views DESC LIMIT 100`,
      [String(days)],
    );
    return json({ days, pages });
  } catch (e) {
    if (e instanceof Error && /user_page_views/.test(e.message)) return json({ days, pages: [] });
    throw e;
  }
}

export async function handleAnalyticsRoute(
  req: Request,
  path: string[], // ["pv"] | ["summary"]
  user: AuthUser | null,
): Promise<Response> {
  if (req.method === "POST" && path[0] === "pv") return recordView(req);
  if (req.method === "GET" && path[0] === "summary") {
    if (!user || !isAdmin(user)) return json({ error: "Forbidden" }, 403);
    return summary(new URL(req.url));
  }
  // v7.017 — pages opened by the signed-in users
  if (req.method === "POST" && path[0] === "nav") return recordNav(req, user);
  if (req.method === "GET" && (path[0] === "user-nav" || path[0] === "nav-top")) {
    if (!user || !isAdmin(user)) return json({ error: "Forbidden" }, 403);
    return path[0] === "user-nav" ? userNav(new URL(req.url)) : navTop(new URL(req.url));
  }
  return json({ error: "Not found" }, 404);
}
