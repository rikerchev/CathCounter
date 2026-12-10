// v6.092 — the competition is a round of a league: its lots are drawn by the organizer of the league (the one who created it), not by the owner of the
// water body. A competition outside a league is drawn by its own organizer as before.
export const isLeagueOrganizer = (comp, leagues, user) =>
  !!(comp && comp.league_id && user && user.id && (leagues || []).some((l) => l.id === comp.league_id && l.created_by_id === user.id));

/** May this user draw the lots of the competition? (the administrator always; a league round - the organizer of the league; else the usual organizer) */
export const canDrawLots = (comp, leagues, user, isAdmin) => {
  if (!comp) return false;
  if (isAdmin) return true;
  return comp.league_id ? isLeagueOrganizer(comp, leagues, user) : true;
};
