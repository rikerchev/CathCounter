// v6.091 — the list of members of a club / an association that organizes a competition (Competition.member_list, JSON [{ name, phone }]).
// The organizer types it as text, one member per line: "Име Фамилия; +359 88 123 4567" (the phone is optional, a comma or a tab works too).
// The server decides who is a member (by the phone when the member has one, else by the name) - the matching here only marks the rows.

const MAX_MEMBERS = 500;
const digits = (v) => String(v ?? "").replace(/\D+/g, "");

/** The text of the textarea -> the JSON saved in Competition.member_list ("" when nobody is listed). */
export function membersFromText(text) {
  const out = [];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw) continue;
    const parts = raw.split(/[;\t]|,(?=\s*[+\d(])/);
    const name = (parts[0] || "").trim().slice(0, 120);
    const phone = parts.slice(1).join(" ").trim().slice(0, 40);
    if (!name && !digits(phone)) continue;
    out.push({ name, phone });
    if (out.length >= MAX_MEMBERS) break;
  }
  return out.length ? JSON.stringify(out) : "";
}

/** The saved JSON -> the lines of the textarea. */
export function membersToText(raw) {
  return parseMembers(raw).map((m) => (m.phone ? `${m.name}; ${m.phone}` : m.name)).join("\n");
}

export function parseMembers(raw) {
  let v = raw;
  if (typeof raw === "string") {
    try { v = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  return v
    .filter((m) => m && typeof m === "object")
    .map((m) => ({ name: String(m.name ?? "").trim(), phone: String(m.phone ?? "").trim() }))
    .filter((m) => m.name || digits(m.phone));
}

const sameName = (a, b) => {
  const x = String(a ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const y = String(b ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return !!x && x === y;
};
// a phone is written in many ways (0888…, +359888…, 00359888…): the last 9 digits are what is compared
const tail = (v) => { const d = digits(v); return d.length >= 7 ? d.slice(-9) : d; };

export function isMemberOf(members, name, phone) {
  return members.some((m) => (digits(m.phone) ? tail(m.phone) === tail(phone) && !!digits(phone) : sameName(m.name, name)));
}
