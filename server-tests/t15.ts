// v7.049 — the cleaning of a sponsor banner on the server (server/lib/sponsorApproval.ts) must be the same as on the client
// (src/lib/sponsorBanners.js): otherwise a banner that the client sends back unchanged would look "changed" to the server and lose its approval.
import { guardSponsorWrite } from "../server/lib/sponsorApproval.js";
// @ts-ignore - plain JS module of the client
import { parseSponsors } from "../src/lib/sponsorBanners.js";
const links = ["https://a.bg/x", "http://a.bg", "site.bg", "www.site.bg/p?x=1", "site.bg:8080", "javascript:alert(1)", "JaVaScRiPt:1", "data:text/html,x", "mailto:a@b.bg", "ftp://a.bg", "//evil", "localhost", "  https://a.bg  ", "", "a".repeat(501), "https://a.bg/ü", "https://a b.bg", "a.bg/path with space"];
const logos = ["https://x.bg/a.png", "/img/a.png", "//evil.com/a.png", "javascript:x", "data:image/png;base64,AA", "", "x".repeat(601), "http://x.bg/a b.png"];
const bgs = ["#ABCDEF", "abc", "#abc", "#12345", "red", "#ffeeaa", "", "red;x", "#GGGGGG"];
let n = 0, bad = 0;
for (const link of links) for (const logo of logos) for (const bg of bgs) for (const name of ["A", "", "  B  ", "x".repeat(200)]) for (const size of ["auto", "32x16", "99x99"]) {
  const item = { name, description: "d".repeat(300), logo_url: logo, logo_size: size, link, bg };
  const c = parseSponsors({ items: [item] }).items.map(({ status, ...x }: any) => x);
  const s = JSON.parse(guardSponsorWrite({ items: [item] }, null, true) || '{"items":[]}').items.map(({ status, ...x }: any) => x);
  n++;
  if (JSON.stringify(c) !== JSON.stringify(s)) { bad++; if (bad < 5) console.log("DIFF", JSON.stringify(item).slice(0, 100), JSON.stringify(c), JSON.stringify(s)); }
}
if (bad === 0) console.log(`ok   client and server clean ${n} inputs the same way`); else console.log(`FAIL ${bad} of ${n} inputs are cleaned differently`);
console.log(`${bad === 0 ? 1 : 0} ok, ${bad === 0 ? 0 : 1} FAIL`);
process.exit(bad ? 1 : 0);
