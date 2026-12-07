import { sql } from "../db.js";
import { absoluteUrl } from "../lib/url.js";

// v6.058 — the link preview and the search-engine entry of the PUBLIC page of a league (/league/:id).
//
// The app is a single-page app: every address answers with the same index.html, whose <head> says "CatchCount — риболовен
// дневник…". A link shared in Facebook / Viber / WhatsApp / Telegram is shown from that raw <head> (those crawlers do not run
// JavaScript), so every league looked like the home page. vercel.json now sends ONLY the known preview / search crawlers (by
// User-Agent, see the route there) to this handler, which answers with the very same index.html — the full app, so a person
// opening the link inside such an app still gets the working page — but with the title, the description, the canonical address
// and the share tags of THAT league. Everybody else is served exactly as before, straight from the static file.
//
//   GET /league/:id[?lang=xx]        -> index.html with the head of the league (404 + noindex when there is no such league)
//   GET /sitemap-leagues.xml         -> the public leagues that have at least one accepted round, for search engines
//
// The league is public by design (League read rule = "public"), and only its name, season/series and the generic text below go
// into the head: no payments, no members, no config details.

const SITE = "https://catchcount.app";
const IMAGE = `${SITE}/img/og-catchcount.jpg`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// the language of the shared link (the app adds ?lang=xx when the organizer copies the link) -> og:locale and the sentence
const LANGS: Record<string, { locale: string; text: string }> = {
  bg: { locale: "bg_BG", text: "Класиране, кръгове и регламент на лигата." },
  cs: { locale: "cs_CZ", text: "Pořadí, kola a pravidla ligy." },
  de: { locale: "de_DE", text: "Tabelle, Runden und Regeln der Liga." },
  en: { locale: "en_US", text: "League standings, rounds and rules." },
  es: { locale: "es_ES", text: "Clasificación, jornadas y reglamento de la liga." },
  fr: { locale: "fr_FR", text: "Classement, manches et règlement de la ligue." },
  hu: { locale: "hu_HU", text: "A liga állása, fordulói és szabályzata." },
  it: { locale: "it_IT", text: "Classifica, prove e regolamento della lega." },
  mk: { locale: "mk_MK", text: "Пласман, кола и правилник на лигата." },
  nl: { locale: "nl_NL", text: "Stand, rondes en reglement van de competitie." },
  pl: { locale: "pl_PL", text: "Klasyfikacja, rundy i regulamin ligi." },
  ro: { locale: "ro_RO", text: "Clasamentul, etapele și regulamentul ligii." },
  ru: { locale: "ru_RU", text: "Таблица, туры и регламент лиги." },
  sk: { locale: "sk_SK", text: "Poradie, kolá a pravidlá ligy." },
  sr: { locale: "sr_RS", text: "Poredak, kola i pravilnik lige." },
  tr: { locale: "tr_TR", text: "Lig sıralaması, turlar ve kurallar." },
  uk: { locale: "uk_UA", text: "Таблиця, тури та регламент ліги." },
};

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cut(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`;
}

// season / series out of the (JSON) config of the league; anything unreadable is simply left out
function seasonLine(config: unknown): string {
  let o: any = config;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = null; } }
  if (!o || typeof o !== "object") return "";
  const series = typeof o.series === "string" ? o.series.trim() : "";
  const season = typeof o.season === "string" ? o.season.trim() : "";
  return [series, season].filter(Boolean).join(" · ");
}

// Rewrites the <head> of the app shell for one page. Pure (no I/O), so it is tested on its own.
export function headForLeague(html: string, o: { name: string; line: string; lang: string; id: string; found: boolean }): string {
  const L = LANGS[o.lang] || LANGS.bg;
  const title = o.found && o.name.trim() ? `${cut(o.name, 80)} — CatchCount League` : "CatchCount League";
  const desc = cut(o.found ? `${o.line ? `${o.line}. ` : ""}${L.text} CatchCount.` : L.text, 200);
  const url = `${SITE}/league/${o.id}`;
  const ld = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    description: desc,
    url,
    isPartOf: { "@type": "WebSite", name: "CatchCount", url: `${SITE}/` },
  }).replace(/</g, "\\u003c");
  const block = [
    `<meta name="description" content="${escapeHtml(desc)}" />`,
    `<meta name="robots" content="${o.found ? "index, follow, max-image-preview:large" : "noindex"}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="CatchCount" />`,
    `<meta property="og:locale" content="${L.locale}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(desc)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${IMAGE}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(desc)}" />`,
    `<meta name="twitter:image" content="${IMAGE}" />`,
    `<script type="application/ld+json">${ld}</script>`,
  ].join("\n    ");
  const headEnd = html.search(/<\/head>/i);
  if (headEnd < 0) return html;
  let head = html.slice(0, headEnd);
  const rest = html.slice(headEnd);
  head = head
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`)
    .replace(/<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description|robots)"[^>]*>\s*/gi, "")
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, "")
    // the WebSite block of the home page does not describe this page
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, "")
    .replace(/<html lang="[^"]*"/i, `<html lang="${LANGS[o.lang] ? o.lang : "bg"}"`);
  return `${head}    ${block}\n  ${rest}`;
}

// the app shell is the same for every league: fetched once from this very deployment and kept for a few minutes
let shell: { html: string; at: number } | null = null;
async function appShell(origin: string): Promise<string | null> {
  if (shell && Date.now() - shell.at < 5 * 60 * 1000) return shell.html;
  try {
    const res = await fetch(`${origin}/index.html`, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const html = await res.text();
    if (!/<\/head>/i.test(html) || !/id="root"/.test(html)) return null; // not the app shell (an error page, say)
    shell = { html, at: Date.now() };
    return html;
  } catch {
    return null;
  }
}

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // a preview crawler may ask again and again: the edge keeps the answer for 5 minutes (a renamed league shows within them)
      "cache-control": "public, s-maxage=300, stale-while-revalidate=3600",
      vary: "User-Agent",
    },
  });
}

// last resort when the app shell cannot be read: a small page that still carries the preview tags and sends a person on
function minimalPage(o: { name: string; id: string }): string {
  const url = `${SITE}/league/${o.id}`;
  const title = escapeHtml(o.name ? `${cut(o.name, 80)} — CatchCount League` : "CatchCount League");
  return `<!doctype html><html lang="bg"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${title}</title><meta property="og:title" content="${title}" /><meta property="og:image" content="${IMAGE}" /><meta property="og:url" content="${url}" /><meta name="twitter:card" content="summary_large_image" /><link rel="canonical" href="${url}" /></head><body><p><a href="${url}">${title}</a></p></body></html>`;
}

export async function handleShareRoute(req: Request, path: string[]): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const url = absoluteUrl(req);

  if (path[0] === "sitemap-leagues") {
    try {
      const rows = await sql<{ id: string; updated_at: Date | string | null }[]>`
        SELECT l.id, l.updated_at FROM leagues l
        WHERE EXISTS (SELECT 1 FROM league_rounds r WHERE r.league_id = l.id::text AND r.status = 'accepted')
        ORDER BY l.updated_at DESC NULLS LAST LIMIT 5000
      `;
      const items = rows.map((r) => {
        const d = r.updated_at ? new Date(r.updated_at) : null;
        const lastmod = d && Number.isFinite(d.getTime()) ? `<lastmod>${d.toISOString().slice(0, 10)}</lastmod>` : "";
        return `  <url><loc>${SITE}/league/${r.id}</loc>${lastmod}</url>`;
      });
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join("\n")}\n</urlset>\n`, {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, s-maxage=3600" },
      });
    } catch (e) {
      console.warn("[share] sitemap-leagues failed:", e);
      return new Response("Sitemap unavailable", { status: 503, headers: { "retry-after": "3600" } });
    }
  }

  if (path[0] === "league" && path[1]) {
    const id = path[1];
    if (!UUID_RE.test(id)) return new Response("Not found", { status: 404 });
    const langParam = (url.searchParams.get("lang") || "").toLowerCase().slice(0, 5);
    const lang = LANGS[langParam] ? langParam : "bg";

    let row: { name: string | null; config: unknown } | null = null;
    let readFailed = false;
    try {
      const rows = await sql<{ name: string | null; config: unknown }[]>`SELECT name, config FROM leagues WHERE id = ${id}::uuid LIMIT 1`;
      row = rows[0] ?? null;
    } catch (e) {
      // no league table yet (the feature was never used) or a database hiccup: the page is served without a league head
      console.warn("[share] league lookup failed:", e);
      readFailed = true;
    }

    const shellHtml = await appShell(SITE); // v6.071 - the address of the site, never the Host of the request
    if (!shellHtml) return html(minimalPage({ name: row?.name || "", id }), row || readFailed ? 200 : 404);
    if (readFailed) return html(shellHtml); // untouched app shell: exactly what a person gets
    if (!row) return html(headForLeague(shellHtml, { name: "", line: "", lang, id, found: false }), 404);
    return html(headForLeague(shellHtml, { name: row.name || "", line: seasonLine(row.config), lang, id, found: true }));
  }

  return new Response("Not found", { status: 404 });
}
