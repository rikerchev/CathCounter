import { sql } from "../db.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Same "only a genuinely new signup counts" guard as the peer QR system
// (server/routes/referrals.ts) — see that file's comment on the equivalent
// constant for why.
const NEW_ACCOUNT_WINDOW_MS = 24 * 60 * 60 * 1000;

const MERCHANT_TABLES: Record<string, string> = {
  water_body: "water_bodies",
  venue: "venues",
};

function parseCode(code: string): { type: string; id: string } | null {
  const i = code.indexOf(":");
  if (i === -1) return null;
  const type = code.slice(0, i);
  const id = code.slice(i + 1);
  if (!MERCHANT_TABLES[type] || !id) return null;
  return { type, id };
}

// custom_ads.expires_at is a plain "YYYY-MM-DD" string, computed and owned
// client-side (see entities.generated.ts's comment on that column) — this
// only ever EXTENDS it by whole days, never recomputes it from
// starts_at/duration_months, so it doesn't need to know that billing logic.
function addDaysToDateString(dateStr: string | null, days: number): string {
  const base = dateStr && !isNaN(Date.parse(dateStr)) ? new Date(dateStr) : new Date();
  const start = base.getTime() > Date.now() ? base : new Date();
  const next = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  return next.toISOString().slice(0, 10);
}

// v3.44 — replaces v3.30's weighted-share rotation entirely. A merchant is
// now simply ELIGIBLE or not for the (live, client-side ticking) banner
// carousel — see src/components/AdBannerItem.jsx — based on whether it has
// had at least one QR-code referral within this rolling window. No more
// guaranteed-minimum floor: a merchant with 0 referrals in the last
// ELIGIBILITY_WINDOW_DAYS is skipped entirely, not just shown less often.
// Deliberately binary (not weighted by count) — see the comment on the
// active-merchants handler below for why a count-proportional duration
// would leak the (deliberately private) referral count to any visitor.
const ELIGIBILITY_WINDOW_DAYS = 3;

// v4.026 — the window is now chosen PER merchant, per banner title, by the
// admin in "Собствени реклами" ("бонус дни след регистрация"). A missing or
// invalid value keeps the old 3 days.
function windowDaysFor(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1) return ELIGIBILITY_WINDOW_DAYS;
  return Math.min(n, 365);
}

/**
 * POST /api/merchant-referrals/redeem { code }   (authenticated)
 *   code = "water_body:<id>" | "venue:<id>" — the printed brochure's QR
 *   encodes the merchant directly (see src/lib/brochure.js /
 *   src/pages/TraderVenues.jsx / src/pages/WaterBodyManagement.jsx). A
 *   successful, one-time-per-account redemption logs it in
 *   merchant_referrals and, only if that merchant has both
 *   bonus_days_per_referral > 0 AND a linked_custom_ad_id configured (both
 *   0/unset by default), extends that ad's expires_at by that many days —
 *   never displaces or otherwise touches any other banner.
 *
 * GET /api/merchant-referrals/stats?type=venue&id=<id>   (owner or admin)
 *   -> { referral_count }
 *
 * GET /api/merchant-referrals/registrations?type=venue&id=<id>   (owner or admin)
 *   -> { registrations: [{ referred_id, full_name, email, created_at }, ...] }
 *   v3.51 — every user who ever redeemed THIS merchant's QR/brochure code,
 *   oldest first (so the caller's own row index + 1 is a stable "reg #N",
 *   matching the sequential number the admin/owner asked to see). Same
 *   owner-or-admin access rule as /stats above — the underlying referral
 *   count/list isn't public, only the binary "eligible right now" used by
 *   the live banner (see active-merchants below).
 *
 * POST /api/merchant-referrals/counts { items: [{type,id}, ...] }   (authenticated)
 *   -> { "type:id": count, ... }
 *   v3.53 — one round trip for the "Регистрации (N)" count badge on the
 *   button in TraderVenues.jsx/WaterBodyManagement.jsx's list (rather than
 *   one /stats call per row — this is exactly the same per-key loop
 *   active-merchants below already uses, just authenticated and
 *   owner-scoped instead of public). Same owner-or-admin rule as /stats —
 *   an item the caller doesn't own (and isn't admin for) is silently
 *   left out of the result rather than erroring the whole batch, so one
 *   stray/foreign id never breaks every other row's count.
 *
 * POST /api/merchant-referrals/eligibility-remaining { items: [{type,id}, ...] }   (owner or admin)
 *   -> { "type:id": { eligible, remainingHours }, ... }
 *   v3.68 — same owner-or-admin scoping as /counts above (an item the
 *   caller doesn't own and isn't admin for is left out, not an error).
 *   For each merchant, how many hours are left before it drops out of the
 *   live banner carousel's eligibility (see ELIGIBILITY_WINDOW_DAYS below)
 *   unless it earns a fresh QR referral first — remainingHours is 0 when
 *   already ineligible. Powers the "Търговци в банера" editor in
 *   CustomAds.jsx, which is itself admin-only, so exposing this timing
 *   (unlike the deliberately-opaque /active-merchants below) is safe here.
 *
 * POST /api/merchant-referrals/active-merchants { ads: [{id, merchants: [{type,id},...]}] }
 *   (public, no auth needed) -> { [adId]: ["type:id", ...] }
 *   v3.44 — for each ad with 1+ attached merchants (see custom_ads.merchants,
 *   v3.26), resolves which ones are currently ELIGIBLE for the live banner
 *   carousel (see AdBannerItem.jsx): has had at least one QR-code referral
 *   within the last ELIGIBILITY_WINDOW_DAYS. Deliberately returns only a
 *   plain eligible/not-eligible list — never the underlying counts, or even
 *   a relative ranking — because a merchant's referral count is NOT public
 *   (same rule the /stats endpoint above already enforces owner-or-admin-only
 *   for). A count-PROPORTIONAL on-screen duration (the v3.30 design) would
 *   leak that count too — anyone watching the banner could back-calculate it
 *   from how many seconds it stayed up — so every eligible merchant instead
 *   gets an identical, flat turn length (MERCHANT_TURN_SECONDS in
 *   src/lib/adCache.js), which reveals nothing beyond "eligible right now",
 *   itself already observable just by watching the banner.
 */
export async function handleMerchantReferralsRoute(
  req: Request,
  path: string[],
  user: AuthUser | null,
): Promise<Response> {
  const [action] = path;
  const url = new URL(req.url);

  if (action === "redeem" && req.method === "POST") {
    if (!user) return json({ error: "Not authenticated" }, 401);

    const body = await req.json().catch(() => ({}));
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    const parsed = code ? parseCode(code) : null;
    if (!parsed) return json({ error: "Невалиден код за брошура" }, 400);

    const accountAgeMs = Date.now() - new Date(user.created_at).getTime();
    if (accountAgeMs > NEW_ACCOUNT_WINDOW_MS) {
      return json({ error: "Брошурите важат само за нова регистрация" }, 400);
    }

    const table = MERCHANT_TABLES[parsed.type];
    const activeClause = parsed.type === "water_body" ? sql`status = 'approved'` : sql`is_active = TRUE`;
    const merchantRows = await sql<
      { id: string; bonus_days_per_referral: number; linked_custom_ad_id: string | null }[]
    >`
      SELECT id, bonus_days_per_referral, linked_custom_ad_id FROM ${sql(table)}
      WHERE id = ${parsed.id} AND ${activeClause}
    `;
    if (!merchantRows.length) return json({ error: "Невалиден или неактивен код за брошура" }, 400);
    const merchant = merchantRows[0];

    const already = await sql`SELECT id FROM merchant_referrals WHERE referred_id = ${user.id}`;
    if (already.length) return json({ error: "Вече сте използвали покана/брошура" }, 409);

    try {
      await sql`
        INSERT INTO merchant_referrals (merchant_type, merchant_id, referred_id)
        VALUES (${parsed.type}, ${parsed.id}, ${user.id})
      `;
    } catch {
      return json({ error: "Невалиден или вече използван код" }, 409);
    }

    if (merchant.bonus_days_per_referral > 0 && merchant.linked_custom_ad_id) {
      const adRows = await sql<{ expires_at: string | null }[]>`
        SELECT expires_at FROM custom_ads WHERE id = ${merchant.linked_custom_ad_id}
      `;
      if (adRows.length) {
        const nextExpiry = addDaysToDateString(adRows[0].expires_at, merchant.bonus_days_per_referral);
        await sql`
          UPDATE custom_ads SET expires_at = ${nextExpiry}, is_active = TRUE
          WHERE id = ${merchant.linked_custom_ad_id}
        `;
      }
    }

    return json({ success: true });
  }

  if (action === "stats" && req.method === "GET") {
    if (!user) return json({ error: "Not authenticated" }, 401);
    const type = url.searchParams.get("type") || "";
    const id = url.searchParams.get("id") || "";
    if (!MERCHANT_TABLES[type] || !id) return json({ error: "Invalid params" }, 400);

    // Owner-or-admin only — a merchant's referral count isn't public.
    if (!isAdmin(user)) {
      const table = MERCHANT_TABLES[type];
      const owned = await sql`SELECT id FROM ${sql(table)} WHERE id = ${id} AND created_by_id = ${user.id}`;
      if (!owned.length) return json({ error: "Forbidden" }, 403);
    }

    const rows = await sql<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM merchant_referrals WHERE merchant_type = ${type} AND merchant_id = ${id}
    `;
    return json({ referral_count: rows[0]?.n ?? 0 });
  }

  if (action === "registrations" && req.method === "GET") {
    if (!user) return json({ error: "Not authenticated" }, 401);
    const type = url.searchParams.get("type") || "";
    const id = url.searchParams.get("id") || "";
    if (!MERCHANT_TABLES[type] || !id) return json({ error: "Invalid params" }, 400);

    if (!isAdmin(user)) {
      const table = MERCHANT_TABLES[type];
      const owned = await sql`SELECT id FROM ${sql(table)} WHERE id = ${id} AND created_by_id = ${user.id}`;
      if (!owned.length) return json({ error: "Forbidden" }, 403);
    }

    const rows = await sql<
      { referred_id: string; full_name: string | null; email: string; created_at: string }[]
    >`
      SELECT mr.referred_id, u.full_name, u.email, mr.created_at
      FROM merchant_referrals mr
      JOIN users u ON u.id = mr.referred_id
      WHERE mr.merchant_type = ${type} AND mr.merchant_id = ${id}
      ORDER BY mr.created_at ASC
    `;
    return json({ registrations: rows });
  }

  if (action === "counts" && req.method === "POST") {
    if (!user) return json({ error: "Not authenticated" }, 401);

    const body = await req.json().catch(() => ({}));
    const itemsIn: Array<{ type?: string; id?: string }> = Array.isArray(body?.items) ? body.items : [];

    const keys = new Set<string>();
    for (const it of itemsIn) {
      if (it?.type && it?.id && MERCHANT_TABLES[it.type]) keys.add(`${it.type}:${it.id}`);
    }

    const admin = isAdmin(user);
    const result: Record<string, number> = {};
    for (const key of keys) {
      const i = key.indexOf(":");
      const type = key.slice(0, i);
      const id = key.slice(i + 1);
      const table = MERCHANT_TABLES[type];

      if (!admin) {
        const owned = await sql`SELECT id FROM ${sql(table)} WHERE id = ${id} AND created_by_id = ${user.id}`;
        if (!owned.length) continue; // not this caller's — left out, not an error (see doc comment above)
      }

      const rows = await sql<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM merchant_referrals WHERE merchant_type = ${type} AND merchant_id = ${id}
      `;
      result[key] = rows[0]?.n ?? 0;
    }
    return json(result);
  }

  if (action === "eligibility-remaining" && req.method === "POST") {
    if (!user) return json({ error: "Not authenticated" }, 401);

    // v3.68 — owner/admin only (same access rule as /counts and /stats
    // above): unlike /active-merchants below, this DOES expose timing
    // derived from the referral log, so it must never be reachable
    // without auth. Requested for CustomAds.jsx's merchant-attach editor
    // ("Търговци в банера"), which is itself admin-only UI — shows each
    // attached merchant how much longer it stays ELIGIBLE for the live
    // banner carousel (see the doc comment on ELIGIBILITY_WINDOW_DAYS
    // above) before it needs a fresh QR referral to keep showing.
    const body = await req.json().catch(() => ({}));
    const itemsIn: Array<{ type?: string; id?: string; bonus_days?: number }> = Array.isArray(body?.items) ? body.items : [];
    const daysByKey = new Map<string, number>();

    const keys = new Set<string>();
    for (const it of itemsIn) {
      if (it?.type && it?.id && MERCHANT_TABLES[it.type]) {
        keys.add(`${it.type}:${it.id}`);
        daysByKey.set(`${it.type}:${it.id}`, windowDaysFor(it.bonus_days));
      }
    }

    const admin = isAdmin(user);
    const result: Record<string, { eligible: boolean; remainingHours: number }> = {};
    for (const key of keys) {
      const i = key.indexOf(":");
      const type = key.slice(0, i);
      const id = key.slice(i + 1);
      const table = MERCHANT_TABLES[type];
      const windowDays = daysByKey.get(key) ?? ELIGIBILITY_WINDOW_DAYS;
      const windowMs = windowDays * 24 * 60 * 60 * 1000;

      if (!admin) {
        const owned = await sql`SELECT id FROM ${sql(table)} WHERE id = ${id} AND created_by_id = ${user.id}`;
        if (!owned.length) continue; // not this caller's — left out, not an error (see doc comment above)
      }

      // The most recent referral still inside the eligibility window, if
      // any — mirrors exactly what /active-merchants checks (just needs
      // the timestamp here instead of only a boolean).
      const rows = await sql<{ last_at: string | null }[]>`
        SELECT MAX(created_at) AS last_at FROM merchant_referrals
        WHERE merchant_type = ${type} AND merchant_id = ${id}
          AND created_at >= NOW() - (${windowDays}::text || ' days')::interval
      `;
      const lastAt = rows[0]?.last_at ? new Date(rows[0].last_at).getTime() : null;
      if (lastAt === null) {
        result[key] = { eligible: false, remainingHours: 0 };
        continue;
      }
      const remainingMs = lastAt + windowMs - Date.now();
      result[key] = {
        eligible: remainingMs > 0,
        remainingHours: remainingMs > 0 ? Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000))) : 0,
      };
    }
    return json(result);
  }

  if (action === "active-merchants" && req.method === "POST") {
    const body = await req.json().catch(() => ({}));
    const adsIn: Array<{ id?: string; merchants?: Array<{ type?: string; id?: string; bonus_days?: number }> }> =
      Array.isArray(body?.ads) ? body.ads : [];

    // Every distinct (type,id) merchant referenced across all requested
    // ads, so each one's eligibility is only ever looked up once even if
    // it's attached to several banners at once.
    const merchantKeys = new Set<string>();
    for (const ad of adsIn) {
      for (const m of Array.isArray(ad?.merchants) ? ad.merchants : []) {
        if (m?.type && m?.id) merchantKeys.add(`${m.type}:${m.id}:${windowDaysFor(m.bonus_days)}`);
      }
    }
    const eligible: Record<string, boolean> = {};
    for (const key of merchantKeys) {
      const parts = key.split(":");
      const type = parts[0];
      const days = Number(parts[parts.length - 1]);
      const id = parts.slice(1, -1).join(":");
      const rows = await sql<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM merchant_referrals
        WHERE merchant_type = ${type} AND merchant_id = ${id}
          AND created_at >= NOW() - (${days}::text || ' days')::interval
      `;
      eligible[key] = (rows[0]?.n ?? 0) > 0;
    }

    const result: Record<string, string[]> = {};
    for (const ad of adsIn) {
      const list = (Array.isArray(ad?.merchants) ? ad.merchants : []).filter((m) => m?.type && m?.id);
      if (!ad?.id || list.length === 0) continue;
      result[ad.id] = list
        .filter((m) => eligible[`${m.type}:${m.id}:${windowDaysFor(m.bonus_days)}`])
        .map((m) => `${m.type}:${m.id}`);
    }
    return json(result);
  }

  return json({ error: "Not found" }, 404);
}
