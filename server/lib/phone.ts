// v6.083 — a free, offline check of a phone number (no external service, nothing leaves the server): the country code must exist, the
// length and the beginning of the number must fit the rules of that country, and numbers that were obviously made up (123456789,
// 0000000, 5555555, 12121212 ...) are refused. It cannot prove that the number rings - only an SMS code can - but it stops what
// people type to get past a required field. The same text is in src/lib/phone.js (generated from this file: `esbuild --loader=ts`).
//
// Accepted input: "+49 171 1234567", "0049 171 1234567", "+49 (0) 171 1234567" and, for Bulgaria only, the national form "0888 123 456".
// The result is the E.164 form ("+491711234567"), which is what is stored.

export type PhoneProblem = "empty" | "country_code" | "format" | "fake";
export type PhoneResult = { ok: true; e164: string; iso: string } | { ok: false; reason: PhoneProblem };

interface Rule { iso: string; re: RegExp; trunk0?: boolean }
const R = (iso: string, re: RegExp, trunk0 = true): Rule => ({ iso, re, trunk0 });

// calling code -> rule for the national number (what follows the code, without the trunk "0"). Countries that are not listed here
// are checked in the general way (see GENERIC): the code must exist and the national number must be 6-12 digits.
const RULES: Record<string, Rule> = {
  "1": R("US/CA", /^[2-9]\d{2}[2-9]\d{6}$/, false),
  "7": R("RU/KZ", /^[3-9]\d{9}$/, false),
  "30": R("GR", /^[2689]\d{9}$/, false),
  "31": R("NL", /^[1-9]\d{8}$/),
  "32": R("BE", /^[1-9]\d{7,8}$/),
  "33": R("FR", /^[1-9]\d{8}$/),
  "34": R("ES", /^[5-9]\d{8}$/, false),
  "351": R("PT", /^[2-9]\d{8}$/, false),
  "353": R("IE", /^[1-9]\d{6,8}$/),
  "355": R("AL", /^[2-9]\d{7,8}$/),
  "357": R("CY", /^[2-9]\d{7}$/, false),
  "358": R("FI", /^[1-9]\d{5,9}$/),
  "359": R("BG", /^(8[789]\d{7}|(?!8[789])[2-9]\d{7,8})$/),
  "36": R("HU", /^[1-9]\d{7,8}$/),
  "370": R("LT", /^[3-9]\d{7}$/),
  "371": R("LV", /^[2-9]\d{7}$/, false),
  "372": R("EE", /^[3-9]\d{6,7}$/, false),
  "373": R("MD", /^[2-9]\d{7}$/),
  "380": R("UA", /^[3-9]\d{8}$/),
  "381": R("RS", /^[1-9]\d{7,9}$/),
  "382": R("ME", /^[2-9]\d{7}$/),
  "383": R("XK", /^[2-9]\d{7,8}$/),
  "385": R("HR", /^[1-9]\d{7,8}$/),
  "386": R("SI", /^[1-9]\d{7}$/),
  "387": R("BA", /^[3-9]\d{7}$/),
  "389": R("MK", /^[2-9]\d{7}$/),
  "39": R("IT", /^(3\d{8,9}|0\d{5,10}|8\d{2,9})$/, false),
  "40": R("RO", /^[2-9]\d{8}$/),
  "41": R("CH", /^[2-9]\d{8}$/),
  "420": R("CZ", /^[1-9]\d{8}$/, false),
  "421": R("SK", /^[1-9]\d{8}$/),
  "43": R("AT", /^[1-9]\d{6,12}$/),
  "44": R("GB", /^[1-9]\d{8,9}$/),
  "45": R("DK", /^[2-9]\d{7}$/, false),
  "46": R("SE", /^[1-9]\d{6,9}$/),
  "47": R("NO", /^[2-9]\d{7}$/, false),
  "48": R("PL", /^[1-9]\d{8}$/, false),
  "49": R("DE", /^[1-9]\d{6,12}$/),
  "90": R("TR", /^[2-58]\d{9}$/),
};

// every assigned calling code (1-3 digits); the codes are prefix-free, so the first match is the only one
const CODES = new Set(("1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98 " +
  "211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 244 245 246 247 248 249 250 251 252 253 254 255 256 257 258 260 261 262 263 264 265 266 267 268 269 290 291 297 298 299 " +
  "350 351 352 353 354 355 356 357 358 359 370 371 372 373 374 375 376 377 378 379 380 381 382 383 385 386 387 389 420 421 423 " +
  "500 501 502 503 504 505 506 507 508 509 590 591 592 593 594 595 596 597 598 599 670 672 673 674 675 676 677 678 679 680 681 682 683 685 686 687 688 689 690 691 692 " +
  "850 852 853 855 856 880 886 960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 992 993 994 995 996 998").split(" "));

const GENERIC = /^\d{6,12}$/;

function splitCode(digits: string): { code: string; nsn: string } | null {
  for (const n of [1, 2, 3]) {
    const code = digits.slice(0, n);
    if (CODES.has(code)) return { code, nsn: digits.slice(n) };
  }
  return null;
}

/** True for a national number that was obviously made up. */
export function looksFake(nsn: string): boolean {
  if (/^(\d)\1+$/.test(nsn)) return true; // 0000000, 5555555
  if (/(\d)\1{5,}/.test(nsn)) return true; // six equal digits in a row
  if (/^(\d{2,4})\1+$/.test(nsn)) return true; // 12121212, 123123123
  if (new Set(nsn.split("")).size <= 2 && nsn.length >= 7) return true; // 0101010, 5050505
  // an ascending or descending run of seven digits or more: 1234567, 987654321, 0123456789
  let up = 1, down = 1;
  for (let i = 1; i < nsn.length; i++) {
    const d = Number(nsn[i]) - Number(nsn[i - 1]);
    up = d === 1 ? up + 1 : 1;
    down = d === -1 ? down + 1 : 1;
    if (up >= 7 || down >= 7) return true;
  }
  return false;
}

export function checkPhone(raw: unknown): PhoneResult {
  let s = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  if (!s) return { ok: false, reason: "empty" };
  s = s.replace(/\(0\)/g, ""); // "+49 (0) 171 ..." - the trunk zero in brackets
  if (/[^\d\s().\-\/+]/.test(s)) return { ok: false, reason: "format" };
  s = s.replace(/[\s().\-\/]/g, "");
  if (/\+/.test(s.slice(1)) || !/^\+?\d+$/.test(s)) return { ok: false, reason: "format" };
  let digits: string;
  if (s.startsWith("+")) digits = s.slice(1);
  else if (s.startsWith("00")) digits = s.slice(2);
  else if (s.startsWith("0")) digits = "359" + s.slice(1); // the national form of Bulgaria; the rule of Bulgaria decides below
  else return { ok: false, reason: "country_code" };
  if (digits.length < 7 || digits.length > 15) return { ok: false, reason: digits.length > 15 ? "format" : s.startsWith("0") && !s.startsWith("00") ? "country_code" : "format" };
  const local = !s.startsWith("+") && !s.startsWith("00");
  const sp = splitCode(digits);
  if (!sp) return { ok: false, reason: "country_code" };
  let { code, nsn } = sp;
  const rule = RULES[code];
  if (rule && rule.trunk0 && nsn.startsWith("0")) nsn = nsn.slice(1);
  if (rule ? !rule.re.test(nsn) : !GENERIC.test(nsn)) {
    // a national number that starts with 0 and is not Bulgarian is a number of another country written without its code
    return { ok: false, reason: local && !/^8[789]/.test(nsn) ? "country_code" : "format" };
  }
  if (looksFake(nsn)) return { ok: false, reason: "fake" };
  if (code === "1" && /^\d{3}55501\d\d$/.test(nsn)) return { ok: false, reason: "fake" }; // 555-01xx: numbers reserved for films
  return { ok: true, e164: `+${code}${nsn}`, iso: rule ? rule.iso : "" };
}
