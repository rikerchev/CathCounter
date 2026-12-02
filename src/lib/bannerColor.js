// v4.025 — banner background for a merchant's own ad banner.
// The background is taken automatically from the uploaded logo (the colour of
// its edges), the admin may override it. Text colour follows the background.

export const DEFAULT_BANNER_BG = "#0e7490";

function parseHex(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function isHexColor(value) {
  return !!parseHex(value);
}

export function normalizeBannerBg(value) {
  const rgb = parseHex(value);
  if (!rgb) return DEFAULT_BANNER_BG;
  return "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
}

// Text colour readable on top of `bg` (white on dark, dark slate on light).
export function textColorForBg(bg) {
  const rgb = parseHex(bg);
  if (!rgb) return "#ffffff";
  const [r, g, b] = rgb;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#0f172a" : "#ffffff";
}

function toHex(r, g, b) {
  return "#" + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
}

// Detects the background colour of a logo from the colour of its border
// pixels. Resolves to a hex string, or null when the logo has a transparent
// background (or cannot be read) — the caller then keeps the default colour.
export function detectLogoBackground(src) {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const max = 96;
          const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight, 1));
          const w = Math.max(2, Math.round(img.naturalWidth * scale));
          const h = Math.max(2, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, w, h);
          const data = ctx.getImageData(0, 0, w, h).data;
          const ring = 2;
          const buckets = new Map();
          let total = 0;
          let opaque = 0;
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              if (x >= ring && x < w - ring && y >= ring && y < h - ring) continue;
              const i = (y * w + x) * 4;
              total++;
              if (data[i + 3] < 200) continue;
              opaque++;
              const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
              const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
              b.n++;
              b.r += data[i];
              b.g += data[i + 1];
              b.b += data[i + 2];
              buckets.set(key, b);
            }
          }
          if (total === 0 || opaque / total < 0.5 || buckets.size === 0) return resolve(null);
          let best = null;
          for (const b of buckets.values()) if (!best || b.n > best.n) best = b;
          resolve(toHex(best.r / best.n, best.g / best.n, best.b / best.n));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

export function detectLogoBackgroundFromFile(file) {
  const url = URL.createObjectURL(file);
  return detectLogoBackground(url).finally(() => URL.revokeObjectURL(url));
}
