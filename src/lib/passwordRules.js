// v6.074 — the rule for a password that is SET (sign-up, new password after "forgot password"): at least 8 characters and at least one
// digit. The server checks the same (server/lib/passwordPolicy.ts); this only answers sooner. NOT used by the sign-in form: older
// passwords (6 characters) must keep working until their owners change them.
export function passwordOk(password) {
  return typeof password === "string" && password.length >= 8 && /[0-9]/.test(password);
}
