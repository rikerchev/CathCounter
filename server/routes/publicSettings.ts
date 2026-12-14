import { getPaymentInfo, getAdSenseInfo, getConfig } from "../lib/settings.js";
import { sql } from "../db.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * GET /api/settings/payment -> { revolut, bank, note }
 * Public on purpose: advertisers/renters need this to know how to pay,
 * before and without needing admin rights. No secrets live in these keys.
 *
 * GET /api/settings/adsense -> { enabled, publisherId }
 * Public on purpose (v2.68): the frontend needs this before it can decide
 * whether to load the AdSense script for the current (non-premium) visitor.
 * Not a secret — a publisher ID is visible in the page source the moment
 * AdSense actually runs anyway.
 *
 * GET /api/settings/menu-order -> { order: MenuOrder | null }
 * Public on purpose (v2.88): drives the display order of EVERY user's own
 * sidebar/mobile nav (Layout.jsx), not just the admin's — see
 * src/lib/menuOrder.js for the shape and the client-side default fallback
 * used when `order` is null (nothing saved yet). Writing it stays admin-only
 * via the existing PUT /api/admin/settings (adminSettings.ts) — no new
 * write endpoint needed.
 *
 * GET /api/settings/ads-version -> { version: string | null }
 * v3.64 — public, deliberately tiny: just the latest `updated_at` across
 * custom_ads and ad_slots (whichever is newer), no ad content at all. Lets
 * useEligibleAds.js poll this cheaply and often (every
 * AD_VERSION_POLL_INTERVAL_MS — see src/lib/adCache.js) to detect that an
 * admin changed something (a new/edited banner in "Собствени реклами", a
 * slot's source in "Управление на реклами", ...) and, ONLY then, trigger
 * the real (heavier) CustomAd.list()+AdSlot.list() resync right away —
 * instead of every open device waiting up to AD_SYNC_INTERVAL_MS (10 min)
 * or a page navigation to notice. `version` is `null` when neither table
 * has any row yet (fresh install) — the client just treats that as "no
 * signal yet" and keeps its existing throttled/navigation-based sync as
 * the fallback.
 */
export async function handlePublicSettingsRoute(req: Request, path: string[]): Promise<Response> {
  if (path[0] === "payment") {
    if (req.method !== "GET") return json({ error: "Not found" }, 404);
    return json(await getPaymentInfo());
  }
  if (path[0] === "adsense") {
    if (req.method !== "GET") return json({ error: "Not found" }, 404);
    return json(await getAdSenseInfo());
  }
  if (path[0] === "menu-order") {
    if (req.method !== "GET") return json({ error: "Not found" }, 404);
    const raw = await getConfig("MENU_ORDER");
    let order: unknown = null;
    if (raw) {
      try {
        order = JSON.parse(raw);
      } catch {
        order = null;
      }
    }
    return json({ order });
  }
  if (path[0] === "ads-version") {
    if (req.method !== "GET") return json({ error: "Not found" }, 404);
    // GREATEST() over two possibly-empty tables: COALESCE falls back to the
    // Unix epoch for whichever table has no rows yet (fresh install), so
    // this always returns a single comparable value, never NULL — the
    // client only cares whether it CHANGES between polls, not its absolute
    // value, so an epoch baseline is harmless and never triggers a false
    // resync on its own.
    const rows = await sql<{ version: string }[]>`
      SELECT GREATEST(
        COALESCE((SELECT MAX(updated_at) FROM custom_ads), 'epoch'::timestamptz),
        COALESCE((SELECT MAX(updated_at) FROM ad_slots), 'epoch'::timestamptz)
      ) AS version
    `;
    // v6.089 - the edge of Vercel keeps the answer 30 s (and serves an older one for up to 60 s while it asks again), so
    // thousands of open apps cost one call of the function every half minute, not one each. Only this number is cached
    // (no user data in it); a change of an ad reaches the devices within about a minute, as before.
    return new Response(JSON.stringify({ version: rows[0]?.version ?? null }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "public, s-maxage=30, stale-while-revalidate=60" },
    });
  }
  if (path[0] === "i18n") {
    if (req.method !== "GET") return json({ error: "Not found" }, 404);
    // v6.129 - everything the app needs to show translation overrides and the language list, in ONE public answer that is the same for
    // every visitor (both tables are public to read already: Translation / AppLanguage read rule "public"). The edge of Vercel keeps it
    // 5 minutes (and serves an older one for up to 10 more while it asks again), so opening the app no longer costs a call of the
    // function and two reads of the database each time. An admin edit reaches the other devices within a few minutes; the admin
    // pages ask for a fresh copy with ?fresh=<time>.
    const translations = await sql<{ key: string; values: string | null }[]>`
      SELECT "key", "values" FROM translations ORDER BY updated_at DESC LIMIT 500
    `;
    const languages = await sql<Record<string, unknown>[]>`
      SELECT id, code, name, native_name, is_active, sort_order FROM app_languages
      WHERE is_active = true ORDER BY sort_order ASC NULLS LAST LIMIT 50
    `;
    return new Response(JSON.stringify({ translations, languages }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "public, s-maxage=300, stale-while-revalidate=600" },
    });
  }
  if (path[0] === "online-pay") {
    if (req.method !== "GET") return json({ error: "Not found" }, 404);
    // v6.132 - online payment is in development and test: nobody can pay online yet. This only says for which water bodies the owner has allowed it,
    // so the app can show "in development and test" there (ids only, nothing else; the same for every visitor, kept 5 minutes at the edge).
    let ids: string[] = [];
    try {
      const rows = await sql<{ id: string }[]>`SELECT water_body_id AS id FROM water_body_billing WHERE online_pay_allowed = true`;
      ids = rows.map((r) => r.id);
    } catch {
      ids = []; // the update of the database (v6.132) is not applied yet
    }
    return new Response(JSON.stringify({ status: "test", water_body_ids: ids }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "public, s-maxage=300, stale-while-revalidate=600" },
    });
  }
  return json({ error: "Not found" }, 404);
}
