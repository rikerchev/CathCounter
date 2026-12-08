// v6.083 — optional ONLINE check of a phone number (Veriphone, free plan: 1 000 checks a month, no card). Only the number is sent - never the name,
// the e-mail or anything else that says whose number it is. The check says whether the number is valid for its country / operator ranges; it can NOT
// say whether somebody answers on it (that is only possible with an SMS code, which is not free).
//  - without the key PHONE_LOOKUP_KEY nothing is called at all (the offline check of lib/phone.ts is always done);
//  - any problem of the service (no answer in 3 s, out of credits, an unknown answer, a network error) means "unknown" and the number is let through;
//  - only a clear "this number is not valid" ("invalid") may block, and PHONE_LOOKUP_BLOCK=false turns even that into a log line only;
//  - an answer is remembered for a day, so a repeated number costs no second check.
import { env } from "../env.js";

export type LookupResult = "valid" | "invalid" | "unknown";

const TTL_MS = 24 * 3600 * 1000;
const cache = new Map<string, { at: number; v: LookupResult }>();

export function lookupEnabled(): boolean {
  return env.PHONE_LOOKUP_KEY.trim().length > 0;
}
export function lookupBlocks(): boolean {
  return env.PHONE_LOOKUP_BLOCK.trim().toLowerCase() !== "false";
}

export async function lookupPhone(e164: string, fetchImpl: typeof fetch = fetch): Promise<LookupResult> {
  if (!lookupEnabled() || !/^\+\d{7,15}$/.test(e164)) return "unknown";
  const hit = cache.get(e164);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.v;
  let result: LookupResult = "unknown";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 3000);
  try {
    const res = await fetchImpl(`https://api.veriphone.io/v2/verify?phone=${encodeURIComponent(e164)}`, {
      headers: { Authorization: `Bearer ${env.PHONE_LOOKUP_KEY.trim()}` },
      signal: ctl.signal,
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { status?: string; phone_valid?: unknown } | null;
      if (data && data.status === "success" && data.phone_valid === true) result = "valid";
      else if (data && data.status === "success" && data.phone_valid === false) result = "invalid";
    } else {
      console.warn(`[phone-lookup] the service answered ${res.status} - the number is let through`);
    }
  } catch (e) {
    console.warn("[phone-lookup] no usable answer - the number is let through:", (e as Error)?.name || "error");
  } finally {
    clearTimeout(timer);
  }
  if (result !== "unknown") {
    if (cache.size > 500) cache.clear();
    cache.set(e164, { at: Date.now(), v: result });
  }
  return result;
}

// true = the number may be used; false = the online check says it is not valid and blocking is on
export async function phoneAllowedOnline(e164: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const r = await lookupPhone(e164, fetchImpl);
  if (r !== "invalid") return true;
  console.warn(`[phone-lookup] a number was reported as not valid (${e164.slice(0, 4)}…)${lookupBlocks() ? " - refused" : " - only logged (PHONE_LOOKUP_BLOCK=false)"}`);
  return !lookupBlocks();
}
