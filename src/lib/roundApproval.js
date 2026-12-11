// v6.110 — does a registration for this competition wait for the approval of the organizer?
//  - an ordinary competition: only when the organizer switched the approval on (approval_mode "manual");
//  - a round of a league: ALWAYS, unless the organizer of the league has explicitly switched the automatic registration on (approval_mode "auto").
//    A round that never had a setting (an old one) waits too - nobody is registered by himself unless the organizer wanted it.
export const needsApproval = (comp) => !!comp && (comp.approval_mode === "manual" || (!!comp.league_id && comp.approval_mode !== "auto"));
// the value that is saved when the approval is switched OFF (= automatic registration)
export const approvalOffValue = (comp) => (comp && comp.league_id ? "auto" : "");
