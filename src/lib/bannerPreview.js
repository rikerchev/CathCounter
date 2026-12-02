import { useEffect, useSyncExternalStore } from "react";

// v4.027 — "show this merchant's banner in the real top banner slot". A merchant
// detail page (Водоеми / Търговски обекти / управление) calls
// useBannerPreview(merchant); AdBanner.jsx (the top stack in Layout) then shows
// that merchant's banner INSTEAD of the normal ads, rendered by the very same
// AdBannerItem the visitors see. Leaving the page (or going back to the list)
// removes the preview and the normal ads return.

let current = null;
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn());
}

export function setBannerPreview(next) {
  current = next || null;
  emit();
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function usePreviewBanner() {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

// The same shape a custom ad carries, so AdBannerItem renders it unchanged.
export function previewAdFor(p) {
  return {
    id: "__merchant_preview",
    title: "",
    description: "",
    banner_size: "normal",
    own_content_duration_seconds: 0,
    merchants: JSON.stringify([
      {
        type: p.type,
        id: p.id,
        name: p.name || "",
        logo_url: p.logoUrl || "",
        logo_size: p.logoSize || "auto",
        description: p.description || "",
        link: "",
        bg: p.bg || "",
        forced: true,
      },
    ]),
  };
}

// Call with the selected merchant (or null). `type` is "water_body" | "venue".
export function useBannerPreview(type, m) {
  const id = m?.id || "";
  const name = m?.name || "";
  const logoUrl = m?.logo_url || "";
  const logoSize = m?.logo_size || "auto";
  const description = m?.ad_description || "";
  const bg = m?.banner_bg || "";
  useEffect(() => {
    if (!id) {
      setBannerPreview(null);
      return undefined;
    }
    setBannerPreview({ type, id, name, logoUrl, logoSize, description, bg });
    return () => setBannerPreview(null);
  }, [type, id, name, logoUrl, logoSize, description, bg]);
}
