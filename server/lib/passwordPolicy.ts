// v6.074 — the rule for a password that is SET (registration, new password after "forgot password"): at least 8 characters and at
// least one digit. It is NOT applied when somebody signs in: the passwords made under the old rule (6 characters) keep working until
// their owners change them. The text is Bulgarian like the other server answers; src/lib/authErrors.js shows it in the app language.
export const PASSWORD_RULES_MESSAGE = "Паролата трябва да е поне 8 символа и да съдържа цифра";

export function passwordProblem(password: string): string | null {
  if (password.length < 8 || !/[0-9]/.test(password)) return PASSWORD_RULES_MESSAGE;
  return null;
}
