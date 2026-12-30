// v7.055 — the tackle/rig fields of a catch, in one place: which inventory category feeds each
// field, how the fight time is split into minutes and seconds, and how a session fills in what
// was left empty during the fishing (per spot: the same groundbait / bait / hook / line / feeder /
// rod / distance for all the catches of that spot; the location is never touched).
import { applyTacklePrefs } from "@/lib/tacklePrefs";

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
  for (const key of FILL_KEYS) {
    const counts = new Map();
    for (const c of list) {
      const v = typeof c[key] === "string" ? c[key].trim() : "";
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
  for (const key of FILL_KEYS) if (norm((values || {})[key]) !== "" && norm((values || {})[key]) !== norm((baseline || {})[key])) out.add(key);
  return out;
}

/**
 * What to write: for every catch of the spot, the chosen values of the fields that are empty
 * on that catch (or of all chosen fields with `overwrite`). Returns [{ catch, patch }] without
 * the catches that need nothing. Only FILL_KEYS can be in a patch — never the location.
 */
export function planSpotFill(session, rod, values, overwrite = false, baseline = null) {
  // v7.058 - baseline = the values the dialog started from: with it ONLY the fields the angler changed are written
  // (into all catches of the spot, over the old value too - the change was made on purpose); the rest is not touched.
  const only = baseline ? changedKeys(values, baseline) : null;
  const plan = [];
  for (const c of session || []) {
    if (spotOf(c) !== rod) continue;
    const patch = {};
    for (const key of FILL_KEYS) {
      if (only && !only.has(key)) continue;
      const v = typeof values[key] === "string" ? values[key].trim() : "";
      if (!v) continue;
      if (!only && !overwrite && filled(typeof c[key] === "string" ? c[key] : "")) continue;
      if (c[key] === v) continue;
      patch[key] = v;
    }
    if (Object.keys(patch).length) plan.push({ catch: c, patch });
  }
  return plan;
}
