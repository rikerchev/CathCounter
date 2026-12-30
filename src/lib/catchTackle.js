// v7.055 — the tackle/rig fields of a catch, in one place: which inventory category feeds each
// field, how the fight time is split into minutes and seconds, and how a session fills in what
// was left empty during the fishing (per spot: the same groundbait / bait / hook / line / feeder /
// rod / distance for all the catches of that spot; the location is never touched).
import { applyTacklePrefs } from "@/lib/tacklePrefs";
import { castToString } from "@/lib/castPoint";

// key = the field of the catch; cat = the only inventory category the drop-down lists
export const TACKLE_FIELDS = [
  { key: "feeder", cat: "groundbait", labelKey: "rod.groundbait1", placeholderKey: "rod.selectGroundbait" },
  { key: "feeder2", cat: "groundbait", labelKey: "rod.groundbait2", placeholderKey: "rod.groundbait2Placeholder", clearKey: "rod.noGroundbait2" },
  { key: "bait", cat: "bait", labelKey: "rod.bait", placeholderKey: "rod.selectBait" },
  { key: "hook_size", cat: "hook", labelKey: "rod.hook", placeholderKey: "rod.selectHook" },
  { key: "line", cat: "line", labelKey: "rod.line", placeholderKey: "rod.selectLine" },
  { key: "feeder_basket", cat: "feeder", labelKey: "rod.feeder", placeholderKey: "rod.selectFeeder", clearKey: "rod.noFeeder" },
  { key: "rod_model", cat: "rod", labelKey: "logCatch.rodModel", placeholderKey: "rod.selectRod" },
];

// what a session can fill in for a spot (the tackle + the distance; NOT the location)
export const FILL_KEYS = [...TACKLE_FIELDS.map((f) => f.key), "distance"];

const catOf = (it) => it.category || "bait";

/** the inventory items of ONE category, in the order/visibility the angler chose for the session lists */
export function tackleItems(all, cat) {
  return applyTacklePrefs(all || []).filter((it) => catOf(it) === cat);
}

/** seconds -> { min, sec } as strings ("" when there is no value) */
export function splitDuration(totalSeconds) {
  const n = Number(totalSeconds);
  if (totalSeconds === "" || totalSeconds == null || !Number.isFinite(n) || n < 0) return { min: "", sec: "" };
  const s = Math.round(n);
  return { min: String(Math.floor(s / 60)), sec: String(s % 60) };
}

/** minutes + seconds (strings) -> total seconds as a string ("" when both are empty) */
export function joinDuration(min, sec) {
  const m = parseInt(min, 10);
  const s = parseInt(sec, 10);
  if (!Number.isFinite(m) && !Number.isFinite(s)) return "";
  return String((Number.isFinite(m) ? Math.max(0, m) : 0) * 60 + (Number.isFinite(s) ? Math.max(0, s) : 0));
}

// v7.060 - the place where the bait landed: one more value of the dialog, "lat,lng" (written as cast_lat / cast_lng)
export const CAST_KEY = "cast_point";
// v7.062 - and the place the angler marked as his own (more exact than the GPS): "lat,lng" written as stand_lat / stand_lng
export const STAND_KEY = "stand_point";
const POINT_FIELDS = { [CAST_KEY]: ["cast_lat", "cast_lng"], [STAND_KEY]: ["stand_lat", "stand_lng"] };
const ALL_KEYS = [...FILL_KEYS, CAST_KEY, STAND_KEY];
const valueOf = (c, key) => (POINT_FIELDS[key] ? castToString(c[POINT_FIELDS[key][0]], c[POINT_FIELDS[key][1]]) : typeof c[key] === "string" ? c[key] : "");

const spotOf = (c) => Number(c.rod) || 1;
const filled = (v) => typeof v === "string" && v.trim() !== "";

/** the spot numbers of a session, ascending */
export function spotNumbers(session) {
  return [...new Set((session || []).map(spotOf))].sort((a, b) => a - b);
}

/** the most frequent filled value of every field among the catches of one spot (the starting point of the dialog) */
export function prefillSpot(session, rod) {
  const out = {};
  const list = (session || []).filter((c) => spotOf(c) === rod);
  for (const key of ALL_KEYS) {
    const counts = new Map();
    for (const c of list) {
      const v = valueOf(c, key).trim();
      if (v) counts.set(v, (counts.get(v) || 0) + 1);
    }
    let best = ""; let bestN = 0;
    for (const [v, n] of counts) if (n > bestN) { best = v; bestN = n; }
    out[key] = best;
  }
  return out;
}

const norm = (v) => (typeof v === "string" ? v.trim() : "");

/** the fields whose (non-empty) value differs from the baseline (what the dialog started from) - an emptied field is never written */
export function changedKeys(values, baseline) {
  const out = new Set();
  for (const key of ALL_KEYS) if (norm((values || {})[key]) !== "" && norm((values || {})[key]) !== norm((baseline || {})[key])) out.add(key);
  return out;
}

/**
 * What to write: for every catch of the spot, the chosen values of the fields that are empty
 * on that catch (or of all chosen fields with `overwrite`). Returns [{ catch, patch }] without
 * the catches that need nothing. Only FILL_KEYS and the two map points can be in a patch — never the location.
 */
export function planSpotFill(session, rod, values, overwrite = false, baseline = null) {
  // v7.058 - baseline = the values the dialog started from: with it ONLY the fields the angler changed are written
  // (into all catches of the spot, over the old value too - the change was made on purpose); the rest is not touched.
  const only = baseline ? changedKeys(values, baseline) : null;
  const plan = [];
  for (const c of session || []) {
    if (spotOf(c) !== rod) continue;
    const patch = {};
    for (const key of ALL_KEYS) {
      if (only && !only.has(key)) continue;
      const v = typeof values[key] === "string" ? values[key].trim() : "";
      if (!v) continue;
      if (!only && !overwrite && filled(valueOf(c, key))) continue;
      if (valueOf(c, key) === v) continue;
      if (POINT_FIELDS[key]) {
        const [la, ln] = v.split(",").map(Number);
        if (!Number.isFinite(la) || !Number.isFinite(ln)) continue;
        patch[POINT_FIELDS[key][0]] = la;
        patch[POINT_FIELDS[key][1]] = ln;
      } else patch[key] = v;
    }
    if (Object.keys(patch).length) plan.push({ catch: c, patch });
  }
  return plan;
}
