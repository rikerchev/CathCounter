// v5.008 — the reminder to change the keepnet ("живарник"): while the fish caught in the session add up
// to the limit (20 kg by default, editable), the person is reminded to change the keepnet; "Сменен"
// starts the count again from zero. The same in the normal session and in the competition.
//   state.keepnet = { enabled, limit (kg), net (kg in the current keepnet), alerted, changes }
// "enabled" and "limit" are remembered on the device, so the next session starts with them.
export const DEFAULT_KEEPNET_KG = 20;
export const MIN_KEEPNET_KG = 1;
export const MAX_KEEPNET_KG = 500;
const PREF_KEY = "catchcount_keepnet_pref";

export function clampKeepnetKg(v) {
  const n = Number(String(v).replace(",", "."));
  if (!isFinite(n) || n <= 0) return DEFAULT_KEEPNET_KG;
  return Math.min(MAX_KEEPNET_KG, Math.max(MIN_KEEPNET_KG, Math.round(n * 10) / 10));
}

export function readKeepnetPref() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
    return { enabled: !!(p && p.enabled), limit: clampKeepnetKg((p && p.limit) || DEFAULT_KEEPNET_KG) };
  } catch {
    return { enabled: false, limit: DEFAULT_KEEPNET_KG };
  }
}

export function saveKeepnetPref(enabled, limit) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({ enabled: !!enabled, limit: clampKeepnetKg(limit) }));
  } catch {
    // ignore
  }
}

export function defaultKeepnet() {
  const p = readKeepnetPref();
  return { enabled: p.enabled, limit: p.limit, net: 0, alerted: false, changes: 0 };
}

// A state saved by an older version (or another device) has no keepnet: fill it in.
export function normalizeKeepnet(k) {
  if (k && typeof k === "object" && typeof k.net === "number" && typeof k.limit === "number") return k;
  const d = defaultKeepnet();
  return {
    ...d,
    ...(k || {}),
    limit: clampKeepnetKg((k && k.limit) || d.limit),
    net: Number(k && k.net) > 0 ? Number(k.net) : 0,
    alerted: !!(k && k.alerted),
    changes: Number(k && k.changes) || 0,
  };
}

export const roundKg = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
export const keepnetDue = (k) => !!(k && k.enabled && k.net >= k.limit);
