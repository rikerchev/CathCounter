import { base44 } from "@/api/base44Client";

// v4.025 — shared helpers for merchants (venues / water bodies) used as banners.

export const MERCHANT_ENTITY = { water_body: "WaterBody", venue: "Venue" };

export function normalizeMerchantUrl(url) {
  if (!url) return "";
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

// The banner data of a merchant, as stored inside custom_ads.merchants.
export function merchantSnapshot(type, m) {
  return {
    type,
    id: m.id,
    name: m.name || "",
    logo_url: m.logo_url || "",
    logo_size: m.logo_size || "auto",
    description: m.ad_description || "",
    link: m.ad_link ? normalizeMerchantUrl(m.ad_link) : normalizeMerchantUrl(m.website),
    bg: m.banner_bg || "",
  };
}

// Admin-only, best effort: after a merchant is saved, push its new banner data
// into every ad that already has it attached, so visitors see the change
// without the admin re-saving each ad.
export async function syncMerchantIntoAds(type, merchant) {
  try {
    if (!merchant?.id) return;
    const ads = await base44.entities.CustomAd.list("sort_order");
    for (const ad of ads || []) {
      let list;
      try {
        list = ad.merchants ? JSON.parse(ad.merchants) : [];
      } catch {
        continue;
      }
      if (!Array.isArray(list) || !list.some((m) => m.type === type && m.id === merchant.id)) continue;
      const snap = merchantSnapshot(type, merchant);
      const next = list.map((m) =>
        m.type === type && m.id === merchant.id
          ? { ...m, name: snap.name, logo_url: snap.logo_url, logo_size: snap.logo_size, description: snap.description, link: snap.link, bg: snap.bg }
          : m
      );
      await base44.entities.CustomAd.update(ad.id, { merchants: JSON.stringify(next) });
    }
  } catch {
    // non-fatal
  }
}
