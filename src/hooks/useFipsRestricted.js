import { useEffect, useState } from "react";
import { fipsRestricted, fipsRestrictedLink } from "@/lib/fipsDevice";

// v7.051 — "the device by the rules of FIPS" (see lib/fipsDevice.js). The answer is recomputed every 15 seconds, so the screen
// opens by itself when the race ends (and closes when it starts), without a reload.
export function useFipsNow(ms = 15000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

// the link of the angler's own session (competition.link)
export function useFipsRestrictedLink(link) {
  const now = useFipsNow();
  return fipsRestrictedLink(link, now);
}

// a competition record + whether the viewer is the administrator / the organizer
export function useFipsRestricted(comp, privileged) {
  const now = useFipsNow();
  return fipsRestricted(comp, !!privileged, now);
}
