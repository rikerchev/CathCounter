// v4.005 — weight typed by hand: "." and "," both work as the decimal mark, and the
// zero before it may be left out (".3" and ",3" are 0.3).

// While typing: only digits and ONE decimal mark (the first one wins; "," is kept as
// typed, it is read as "." later).
export function sanitizeWeightInput(raw) {
  let out = "";
  let hasMark = false;
  for (const ch of String(raw == null ? "" : raw)) {
    if (ch >= "0" && ch <= "9") out += ch;
    else if ((ch === "." || ch === ",") && !hasMark) {
      hasMark = true;
      out += ch;
    }
  }
  return out;
}

// The number (kg), or undefined when nothing usable was typed.
export function parseWeight(raw) {
  const s = String(raw == null ? "" : raw).trim().replace(",", ".");
  if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s)) return undefined;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : undefined;
}
