// v7.043 - compare the version of the app a user opened last ("7.040") with the current one ("7.043").
// A version is "major.minor" with whole numbers (7.043 = 7, 43; 7.1 = 7, 1); a text that is not a version is "unknown".
export function parseAppVersion(v) {
  const m = /^(\d{1,3})\.(\d{1,4})$/.exec(typeof v === "string" ? v.trim() : "");
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** true = `seen` is older than `current`; false = the same or newer; null = one of them is not a version */
export function isOlderVersion(seen, current) {
  const a = parseAppVersion(seen);
  const b = parseAppVersion(current);
  if (!a || !b) return null;
  return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
}
