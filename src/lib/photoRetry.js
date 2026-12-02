// v4.024 — a catch photo that fails to load (a 504 / network blip while the database
// connection of the server was waking up) is asked for again, quietly, a few times,
// instead of staying a broken picture. Works for every <img> whose address contains
// "catch-photos" (direct, or through the thumbnail proxy). Installed once at start.
const DELAYS_MS = [1500, 4000, 9000];

export function installPhotoRetry() {
  if (typeof document === "undefined" || window.__photoRetryInstalled) return;
  window.__photoRetryInstalled = true;
  document.addEventListener(
    "error",
    (e) => {
      const img = e.target;
      if (!img || img.tagName !== "IMG") return;
      const src = img.currentSrc || img.src || "";
      if (!src.includes("catch-photos")) return;
      const n = Number(img.dataset.photoRetry || 0);
      if (n >= DELAYS_MS.length) return;
      img.dataset.photoRetry = String(n + 1);
      const base = src.replace(/([?&])pr=\d+&?/, "$1").replace(/[?&]$/, "");
      setTimeout(() => {
        // the picture may have been removed or replaced meanwhile
        if (!img.isConnected) return;
        img.src = `${base}${base.includes("?") ? "&" : "?"}pr=${n + 1}`;
      }, DELAYS_MS[n]);
    },
    true,
  );
}
