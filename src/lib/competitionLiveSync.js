// v6.003 — writes the live catch of Competition mode to the registration it is linked to
// (see src/lib/competitionLink.js). The logic is here with its dependencies handed in, so it can be tested;
// hooks/useCompetitionLiveSync.js runs it.
import { computeLiveCatch, liveSig, stringifyLive, needsSync, refreshLink } from "./competitionLink";

// deps: { store: { getCompetition, patchCompetitionLink }, api: { update(id, data) }, now() }
// Returns "none" (nothing to do), "ok", "offline", "invalid" (the registration is gone / not ours any more)
// or "error" (it will be tried again).
export async function syncLiveOnce(deps) {
  const { store, api } = deps;
  const comp = store.getCompetition();
  if (!needsSync(comp)) return "none";
  const link = comp.link;
  const live = computeLiveCatch(comp);
  const sig = liveSig(live);
  try {
    const row = await api.update(link.regId, { live_catch: stringifyLive(live, deps.now ? deps.now() : Date.now()) });
    // the answer is the registration: it also brings the sector / box / status as they are now
    const fresh = row && row.id === link.regId ? refreshLink(store.getCompetition().link || link, row) : null;
    store.patchCompetitionLink({ ...(fresh || {}), syncedSig: sig, syncedAt: deps.now ? deps.now() : Date.now(), error: "" });
    return "ok";
  } catch (e) {
    const status = e && e.status;
    if (status === 404 || status === 403) {
      // the registration was removed, or it was given to somebody else: stop writing, the angler is told
      store.patchCompetitionLink({ invalid: true, error: String((e && e.message) || status) });
      return "invalid";
    }
    if (!status) return "offline";
    store.patchCompetitionLink({ error: String((e && e.message) || status) });
    return "error";
  }
}

// the sector / box of the registration as it is now (the draw may be made after the angler linked)
export async function refreshLinkOnce(deps) {
  const { store, api } = deps;
  const comp = store.getCompetition();
  const link = comp && comp.link;
  if (!comp.enabled || !link) return "none";
  try {
    const row = await api.get(link.regId);
    if (!row || row.id !== link.regId) return "none";
    store.patchCompetitionLink(refreshLink(store.getCompetition().link || link, row));
    return "ok";
  } catch (e) {
    if (e && (e.status === 404 || e.status === 403)) {
      store.patchCompetitionLink({ invalid: true, error: String((e && e.message) || e.status) });
      return "invalid";
    }
    return "offline";
  }
}
