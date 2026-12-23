// v7.037 - registration with a throw-away e-mail address (mailinator, guerrillamail, 10minutemail ...) is refused.
// Such addresses are used by bots and by people who do not want to be reached, and every registration sends an e-mail
// (the code to the stranger and the notice to the admins), which costs the sending quota and reputation.
// Only NEW registrations are checked; accounts that already exist are not touched.
//
// Environment (both optional, comma separated domains):
//   ALLOW_DISPOSABLE_EMAIL_DOMAINS - domains that are let through although they are on the list (for your own tests)
//   BLOCK_EMAIL_DOMAINS            - extra domains to refuse, without a new release

const BUILT_IN = [
  "mailinator.com", "mailinator.net", "mailinator.org", "mailinator2.com", "notmailinator.com", "reallymymail.com", "tradermail.info",
  "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamail.biz", "guerrillamail.de", "guerrillamail.info",
  "guerrillamailblock.com", "sharklasers.com", "grr.la", "pokemail.net", "spam4.me", "guerrillamail.es",
  "10minutemail.com", "10minutemail.net", "10minutemail.org", "20minutemail.com", "minutemail.com",
  "temp-mail.org", "temp-mail.io", "tempmail.com", "tempmail.net", "tempmail.dev", "tempmailo.com", "tempail.com", "tmpmail.org", "tmpmail.net", "tmailor.com",
  "yopmail.com", "yopmail.fr", "yopmail.net", "cool.fr.nf", "jetable.org",
  "getnada.com", "nada.email", "trashmail.com", "trashmail.net", "trashmail.de", "trashmail.io", "wegwerfmail.de",
  "throwawaymail.com", "maildrop.cc", "dispostable.com", "fakeinbox.com", "mailnesia.com", "mintemail.com", "mohmal.com",
  "emailondeck.com", "moakt.com", "moakt.cc", "burnermail.io", "mailcatch.com", "mytemp.email", "discard.email", "discardmail.com",
  "mailsac.com", "inboxkitten.com", "harakirimail.com", "spamgourmet.com", "mailforspam.com", "getairmail.com", "fakemailgenerator.com",
  "emailfake.com", "email-fake.com", "crazymailing.com", "dropmail.me", "33mail.com", "anonaddy.me", "inboxbear.com", "luxusmail.org",
];

function parseList(v: string | undefined): string[] {
  return String(v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
}

/** The domain part of an address, lower case ("" when there is none). */
export function emailDomain(email: unknown): string {
  const s = String(email ?? "").trim().toLowerCase();
  const at = s.lastIndexOf("@");
  return at < 0 ? "" : s.slice(at + 1).replace(/[\s>]+$/, "");
}

function matches(domain: string, list: string[]): boolean {
  // the domain itself or any sub-domain of it (x.mailinator.com)
  return list.some((d) => domain === d || domain.endsWith("." + d));
}

/** true when the address belongs to a throw-away mail service (and was not let through explicitly) */
export function isDisposableEmail(email: unknown): boolean {
  const domain = emailDomain(email);
  if (!domain) return false;
  if (matches(domain, parseList(process.env.ALLOW_DISPOSABLE_EMAIL_DOMAINS))) return false;
  return matches(domain, BUILT_IN) || matches(domain, parseList(process.env.BLOCK_EMAIL_DOMAINS));
}
