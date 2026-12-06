// v6.043 — the server side of "a participant cannot unregister from a finished competition" (client rule:
// src/lib/competitionOver.js). Never stricter than the client: completed; registration closed and the competition has
// started; or more than 12 hours after its start.
export function competitionOverServer(comp: { status?: string | null; date?: string | Date | null } | null | undefined, now = Date.now()): boolean {
  if (!comp) return false;
  if (comp.status === "completed") return true;
  const d = comp.date ? new Date(comp.date).getTime() : NaN;
  if (!Number.isFinite(d)) return false;
  if (comp.status === "closed" && now >= d) return true;
  return now > d + 12 * 3600 * 1000;
}
