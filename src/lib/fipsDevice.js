// v7.051 — "the device by the rules of FIPS": the organizer of a competition can switch on Competition.fips_device. Then, while the
// race is on, the app of a PARTICIPANT shows nothing about the other competitors and gives no advice (the rules of FIPSed ban any
// outside help, art. 16.16, and any phone / earpiece in the peg, art. 19.30 - the device is only a record of the angler's own race:
// the timers, the signals and his own catch). The organizer and the administrator see everything as before.
//
// WHEN: from the first time of the race the organizer has set (settling, heavy baiting or the start) until the end of the race (a
// pause does not end it); with no times set - the whole day of the competition. Before and after, everything is shown as usual.
import { raceStatus, parseRaceTimes, parsePause, dayOfCompetition } from "./competitionLink";

export const isFipsDevice = (comp) => !!comp && comp.fips_device === true;

const DAY_MS = 24 * 60 * 60 * 1000;

// is the moment `now` inside the restricted window of a competition with these times (text or object), date and pause
export function inFipsWindow(times, dateIso, pause, now = Date.now()) {
  const baseDay = dayOfCompetition(dateIso);
  if (baseDay == null) return false; // no date - nothing to judge
  const st = raceStatus(parseRaceTimes(times), dateIso, parsePause(pause), now);
  if (st.phase === "none") return now >= baseDay && now < baseDay + DAY_MS;
  // only the end is set: from the beginning of the day until it
  const t = st.times || {};
  if (t.settle == null && t.heavy == null && t.start == null && t.end != null) return now >= baseDay && now < t.end;
  if (!(st.phase === "settle" || st.phase === "heavy" || st.phase === "race")) return false;
  // no end set: the race is over at the end of the day of the competition (never hidden for ever)
  if (t.end == null && now >= baseDay + DAY_MS) return false;
  return true;
}

// a competition record (CompetitionLive, Competitions): restricted for this viewer?
// `privileged` = the viewer is the administrator or the organizer (he never loses anything)
export function fipsRestricted(comp, privileged, now = Date.now()) {
  if (!isFipsDevice(comp) || privileged) return false;
  return inFipsWindow(comp.race_times, comp.date, comp.race_pause, now);
}

// the link of the angler's own session (competition.link of the session store): restricted?
export function fipsRestrictedLink(link, now = Date.now()) {
  if (!link || link.invalid || link.fips !== true) return false;
  return inFipsWindow(link.timers, link.date, link.pause, now);
}
