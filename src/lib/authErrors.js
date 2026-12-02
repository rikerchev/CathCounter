// v4.039 — the server answers some sign-in / sign-up errors in Bulgarian
// (routes/auth.ts). Map the known ones to translated texts so a visitor in
// another language doesn't get a Bulgarian error; anything else is shown as is.
const KNOWN = {
  "Този имейл вече е регистриран": "auth.errEmailTaken",
  "Невалиден или изтекъл код": "auth.errCodeExpired",
  "Грешен имейл или парола": "login.invalidCredentials",
  "Линкът е невалиден или изтекъл": "auth.errLinkExpired",
  "Трябва да приемете общите условия": "auth.errTerms",
  "Име и телефон са задължителни": "auth.errFields",
};

export function translateAuthError(message, t) {
  const key = KNOWN[String(message || "").trim()];
  return key ? t(key) : message;
}
