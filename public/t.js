// v5.002 — the "Демо" tab: one more item at the end of the menu of EVERY public page (all of
// them load this file), in the language of the page. It opens the demo of the app in a NEW
// browser tab (/?demo=1&lang=xx — see src/lib/demo/demoBoot.js). It is added here, by script,
// so that the 150+ pages need no change and search engines do not follow it (rel=nofollow).
(function () {
  try {
    var label = { bg: "Демо", mk: "Демо", ru: "Демо", uk: "Демо", fr: "Démo", hu: "Demó" };
    var known = "bg cs de en es fr hu it mk nl pl ro ru sk sr tr uk".split(" ");
    var lang = ((document.documentElement.getAttribute("lang") || "en").toLowerCase().split("-")[0]);
    if (known.indexOf(lang) < 0) lang = "en";
    var nav = document.querySelector("nav.main");
    if (!nav || nav.querySelector("a.demo-tab")) return;
    var a = document.createElement("a");
    a.className = "demo-tab";
    // the pages carry their own inline CSS, so the look is set here: a pill in the brand colour
    a.style.cssText = "color:var(--brand);border:1.5px solid var(--brand);border-radius:999px;padding:0 12px";
    a.href = "/?demo=1&lang=" + lang;
    a.target = "_blank";
    a.rel = "noopener nofollow";
    a.textContent = label[lang] || "Demo";
    nav.appendChild(a);
  } catch (e) {
    /* never break the page */
  }
})();

// v3.164 — privacy-friendly page-view counter for the public pages (no cookie,
// nothing stored on the device). Sends the page path and the referrer to
// /api/analytics/pv; see server/routes/analytics.ts.
(function () {
  try {
    if (navigator.doNotTrack === "1") return;
    var path = location.pathname.replace(/\/+$/, "") || "/";
    var body = JSON.stringify({ p: path, r: document.referrer || "" });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/analytics/pv", new Blob([body], { type: "text/plain" }));
    } else {
      fetch("/api/analytics/pv", { method: "POST", body: body, keepalive: true, headers: { "Content-Type": "text/plain" } });
    }
  } catch (e) {
    /* never break the page */
  }
})();
