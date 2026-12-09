// v6.070 — a message of the inbox that is made of fixed texts (reservations: changed / answered / new / cancelled) is shown in the
// language of the app of the READER, not in the language that was saved on the account of the recipient when it was sent.
// The server keeps { k, v, hint } in the column i18n (see server/routes/messages.ts); the texts are in translations/res70.js.
// An older message (no i18n) and any other kind of message are shown as they were saved.
const KEYS = {
  renamed: ["title", "renamed"],
  moved: ["title", "moved"],
  reassigned: ["title", "reassigned"],
  cancelled: ["title", "cancelled"],
  edited: ["title", "edited"],
  answerConfirmed: ["answerTitle", "answerConfirmed"],
  answerDeclined: ["answerTitle", "answerDeclined"],
  newRes: ["newResTitle", "newResBody"],
  cancelRes: ["cancelResTitle", "cancelResBody"],
  // v6.081 — the request of a league to a water body (translations/lr81.js)
  lrReq: ["lrReqTitle", "lrReqBody"],
  lrReqB: ["lrReqTitle", "lrReqBBody"], // v6.084 - the organizer reserved boxes
  lrOffer: ["lrAnsTitle", "lrOfferBody"],
  lrCounter: ["lrAnsTitle", "lrCounterBody"],
  lrDecl: ["lrAnsTitle", "lrDeclBody"],
  lrAcc: ["lrAccTitle", "lrAccBody"],
};

function fill(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (_m, k) => (vars && vars[k] != null ? String(vars[k]) : ""));
}

export function localizeMessage(m, t) {
  const fallback = { title: (m && m.title) || "", body: (m && m.body) || "" };
  if (!m || !m.i18n) return fallback;
  let d = m.i18n;
  if (typeof d === "string") {
    try { d = JSON.parse(d); } catch { return fallback; }
  }
  const pair = d && KEYS[d.k];
  if (!pair) return fallback;
  const titleKey = `rm.${pair[0]}`;
  const bodyKey = `rm.${pair[1]}`;
  const title = t(titleKey);
  const body = t(bodyKey);
  if (!title || !body || title === titleKey || body === bodyKey) return fallback;
  let text = fill(body, d.v || {});
  if (d.hint) {
    const hint = t("rm.confirmHint");
    if (hint && hint !== "rm.confirmHint") text += `\n${hint}`;
  }
  return { title, body: text };
}
