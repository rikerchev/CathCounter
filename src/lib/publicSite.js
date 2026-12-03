// v5.002 — the address of the public website (the pages Google sees) in the language of the app.
// Bulgarian has its own slugs; the other 16 languages live under /<code>/ (see vercel.json).
const LANGS = ["cs", "de", "en", "es", "fr", "hu", "it", "mk", "nl", "pl", "ro", "ru", "sk", "sr", "tr", "uk"];

export function publicSiteUrl(lang) {
  const code = String(lang || "").toLowerCase().split("-")[0];
  if (code === "bg") return "/ribolovno-prilozhenie";
  return LANGS.includes(code) ? `/${code}/fishing-app` : "/en/fishing-app";
}
