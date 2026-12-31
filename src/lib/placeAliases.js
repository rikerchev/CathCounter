import { makeSettlementLookup } from "@/lib/locationNames";
import { nearestSettlement } from "@/lib/settlements";

// v7.067 - the angler's own name for a place ("Костанденец" for "Рибарник с яхта"): kept on this device,
// by the key of the place (catchPlaces.js). Places with the same name are one group; a place alone with such a name is renamed.
const KEY = "placeGroupAliases";

export function readPlaceAliases() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** sets the name of a place; an empty name removes it. Returns the new map. */
export function setPlaceAlias(placeKey, name) {
  const all = readPlaceAliases();
  const v = String(name || "").trim().slice(0, 60);
  if (v) all[placeKey] = v; else delete all[placeKey];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* ignore */ }
  return all;
}

/**
 * the options of buildPlaceIndex: the settlement of a point (v7.068 - the NEAREST SETTLEMENT by the coordinates, from the list of
 * the settlements of Bulgaria that is part of the app; outside of it the answer kept for the spot on this device) + the angler's own names
 */
export function placeIndexOptions() {
  const aliases = readPlaceAliases();
  const cached = makeSettlementLookup();
  const memo = new Map();
  const settlementOf = (co) => {
    const k = `${co.lat.toFixed(4)},${co.lng.toFixed(4)}`; // ~11 m
    if (memo.has(k)) return memo.get(k);
    const r = nearestSettlement(co.lat, co.lng) || cached(co) || null;
    memo.set(k, r);
    return r;
  };
  return { settlementOf, aliasOf: (key) => aliases[key] || "" };
}
