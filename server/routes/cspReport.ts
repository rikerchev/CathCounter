// v6.082 — the reports of the browser about the Content-Security-Policy-Report-Only header (see vercel.json). Nothing is blocked by that
// header: the browser only tells what the policy WOULD have blocked, and this route writes one short line per report into the Vercel
// log ("[csp-report] script-src-elem blocked=https://... page=/..."), so that after a week or two it is clear whether the policy can be
// turned into a real one (Content-Security-Policy) without breaking AdSense, the sign-in with Google, the maps or the fonts.
// Public (the browser sends it without a login), so it stays small: the body is cut at 8 KB, nothing is stored in the database and an
// instance writes at most 30 lines a minute.

let windowStart = 0;
let written = 0;

function clip(v: unknown, n = 160): string {
  return String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").slice(0, n);
}

/** Origin + path only (no query string: it may hold tokens) of a URL from a report. */
function cleanUrl(v: unknown): string {
  const s = String(v ?? "");
  if (!/^https?:\/\//i.test(s)) return clip(s, 40); // "inline", "eval", "data", "blob" ...
  try {
    const u = new URL(s);
    return clip(`${u.origin}${u.pathname}`);
  } catch {
    return clip(s, 60);
  }
}

export async function handleCspReportRoute(req: Request): Promise<Response> {
  const none = () => new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; written = 0; }
  if (written >= 30) return none();
  let text = "";
  try { text = (await req.text()).slice(0, 8192); } catch { return none(); }
  let data: any;
  try { data = JSON.parse(text); } catch { return none(); }
  // two shapes: { "csp-report": {...} } (report-uri) and [ { type: "csp-violation", body: {...} } ] (Reporting API)
  const items: any[] = Array.isArray(data) ? data.map((x) => x && x.body) : [data && (data["csp-report"] || data)];
  for (const r of items.slice(0, 5)) {
    if (!r || typeof r !== "object") continue;
    if (written >= 30) break;
    written++;
    const directive = clip(r["effective-directive"] || r["violated-directive"] || r.effectiveDirective || r.violatedDirective, 60);
    const blocked = cleanUrl(r["blocked-uri"] ?? r.blockedURL ?? r.blockedUri);
    const page = cleanUrl(r["document-uri"] ?? r.documentURL ?? r.documentUri);
    console.warn(`[csp-report] ${directive} blocked=${blocked} page=${page}`);
  }
  return none();
}
