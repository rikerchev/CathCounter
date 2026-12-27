// v7.047 — the menus an own ad (Собствени реклами) can be shown in. The list of menus is kept in `custom_ads.placements`
// (comma separated, free text). The older single column `custom_ads.placement` is a fixed list in the database (a CHECK) and
// is not widened: a menu added after it ("leagues" - CatchCount League) is only in `placements`; when an ad has no menu of the
// old list, `placement` stays "all" and the ad is still shown ONLY in the menus of `placements` (adCache.js reads that list first).
export const PLACEMENTS_ONLY_IN_LIST = ["leagues"];

/** The value for the old single column `placement`: "all", or the first chosen menu that the database accepts. */
export function dbPlacementFor(chosen, knownKeys) {
  const list = Array.isArray(chosen) ? chosen : [];
  if (list.includes("all")) return "all";
  const ok = (k) => knownKeys.includes(k) && !PLACEMENTS_ONLY_IN_LIST.includes(k);
  return list.find(ok) || "all";
}
