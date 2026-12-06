// v6.043 — a participant cannot unregister from a competition that has finished (the results and the standings would
// change after the end, and a place freed after the end would wrongly promote a reserve). The organizer and the
// administrator can still remove a participant.
// The competition is finished when: it is marked completed; the end time of the race has passed; the registration is
// closed and the competition has already started; or, without times of the race, 12 hours have passed since its start.
// (The server uses the simpler rule of server/lib/competitionOver.ts, which is never stricter than this one.)
import { raceStatus, parsePause } from "./competitionLink";

export function competitionFinished(comp, now = Date.now()) {
  if (!comp) return false;
  if (comp.status === "completed") return true;
  const st = raceStatus(comp.race_times, comp.date, parsePause(comp.race_pause), now);
  if (st.phase === "ended") return true;
  const d = comp.date ? new Date(comp.date).getTime() : NaN;
  if (!Number.isFinite(d)) return false;
  if (comp.status === "closed" && now >= d) return true;
  return st.phase === "none" && now > d + 12 * 3600 * 1000;
}
