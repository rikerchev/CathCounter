import { sql } from "../db.js";
import { absoluteUrl } from "../lib/url.js";
import { env } from "../env.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { verifyToken } from "../lib/jwt.js";
import { issueSession, renewSession } from "../lib/sessionPolicy.js";
import { passwordProblem } from "../lib/passwordPolicy.js";
import { checkPhone } from "../lib/phone.js";
import { isDisposableEmail } from "../lib/disposableEmail.js";
import { logRegistrationAttempt, listRegistrationAttempts, RETENTION_DAYS as ATTEMPT_DAYS, type AttemptResult } from "../lib/registrationAttempts.js";
import { phoneAllowedOnline } from "../lib/phoneLookup.js";
import { randomOtpCode, randomToken, sha256Hex } from "../lib/hash.js";
import { sendEmail } from "../lib/email.js";
import { clearEvents, clientIp, isLimited, recordEvent } from "../lib/rateLimit.js";
import { buildGoogleAuthUrl, exchangeGoogleCode, isGoogleConfigured } from "../lib/googleOAuth.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { findRoleGroupId, DEFAULT_GROUP_KEY } from "../lib/roleGroups.js";
import { ipCountry, recordLogin, touchLastSeen, cleanAppVersion } from "../lib/userActivity.js";
import { unsubscribePageText } from "../lib/competitionMailText.js";
import {
  ensureNotifyColumn, isMissingNotifyColumn, setNotifyCompetitions, verifyUnsubscribeToken,
} from "../lib/competitionNotify.js";
import { newsUnsubscribeHtml, setNotifyNews, verifyNewsToken } from "../lib/newsMail.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Not `Response.redirect(url, 302)` — per the Fetch spec, a Response built
// that way has its headers guard set to "immutable", and router.ts's
// withCors() unconditionally does `res.headers.set(...)` on every response
// it returns (including these two Google login redirects). That threw a
// TypeError that never reached router.ts's own try/catch (it happens in
// the `.then(withCors)` step, after route() has already returned), which
// crashed the whole request — the browser saw Vercel's generic platform
// "Internal Server Error" page instead of anything from this app, and
// nobody could sign in (or register) with Google at all, existing users
// included. A plain `new Response(...)` with a Location header behaves
// identically as a redirect but keeps normal, mutable headers.
function redirect(url: string, status = 302): Response {
  return new Response(null, { status, headers: { Location: url } });
}

// v3.165 — tiny standalone page shown after following the unsubscribe link in a
// competition announcement e-mail (no login needed, so it is plain HTML).
// v3.166 — in the language of the e-mail (`l` in the link).
function unsubscribePage(lang: string, kind: "confirm" | "done" | "invalid", form?: { action: string }): Response {
  const pt = unsubscribePageText(lang);
  const title = kind === "confirm" ? pt.title : kind === "done" ? pt.doneTitle : "Invalid link";
  const text = kind === "confirm" ? pt.confirm : kind === "done" ? pt.done
    : "This unsubscribe link is invalid or incomplete. You can switch the notifications off in the app: Profile → Competition notifications.";
  const appUrl = env.PUBLIC_APP_URL.replace(/\/+$/, "");
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>` +
    `<style>body{font-family:system-ui,sans-serif;background:#f1f5f9;margin:0;padding:24px;color:#0f172a}main{max-width:460px;margin:40px auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 1px 4px rgba(0,0,0,.08)}h1{font-size:20px;margin:0 0 12px}p{line-height:1.5;color:#334155}button,a.btn{display:inline-block;margin-top:8px;background:#0891b2;color:#fff;border:0;border-radius:10px;padding:12px 18px;font-size:15px;text-decoration:none;cursor:pointer}</style></head>` +
    `<body><main><h1>${title}</h1><p>${text}</p>` +
    (form ? `<form method="POST" action="${form.action}"><button type="submit">${pt.button}</button></form>` : "") +
    `<p><a class="btn" href="${appUrl}">${pt.app}</a></p></main></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

const OTP_TTL_MINUTES = 15;
const RESET_TTL_MINUTES = 60;

// v6.071 — the limits of the sign-in flows (see lib/rateLimit.ts). All counted in the database, so they hold across
// serverless instances. The per-e-mail limits are counted together with the IP, so a stranger cannot lock the real owner
// of an e-mail out by failing on purpose from another address; the IP-only limit stops one address from trying many accounts.
const TOO_MANY = "Твърде много опити. Опитайте отново след малко.";
function tooMany(): Response {
  return new Response(JSON.stringify({ error: TOO_MANY }), { status: 429, headers: { "content-type": "application/json", "retry-after": "900" } });
}
const normEmail = (e: unknown) => String(e ?? "").trim().toLowerCase().slice(0, 200);
// HTML-escape for text that a stranger typed and that goes into an e-mail (name, phone, message)
function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function issueOtp(email: string, purpose: "verify_email" | "password_reset") {
  const code = randomOtpCode();
  const hash = await sha256Hex(code);
  const expires = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);
  // v6.071 — only the newest code of an e-mail is valid (every resend used to ADD one more valid code, which made guessing easier)
  await sql`UPDATE otp_codes SET consumed_at = now() WHERE email = ${email} AND purpose = ${purpose} AND consumed_at IS NULL`;
  await sql`
    INSERT INTO otp_codes (email, code_hash, purpose, expires_at)
    VALUES (${email}, ${hash}, ${purpose}, ${expires})
  `;
  return code;
}

// True only for the very first account ever created — used so a freshly
// migrated database doesn't need a manual "make me admin" step: whoever
// registers (or signs in with Google) first is trusted by definition, since
// nobody else could have gotten there first, so they skip email
// verification entirely and become admin straight away.
async function isFirstUser(): Promise<boolean> {
  const rows = await sql<{ count: number }[]>`SELECT COUNT(*)::int AS count FROM users`;
  return (rows[0]?.count ?? 0) === 0;
}

function publicUser(u0: AuthUser) {
  // v6.130 - what the sign-in answer carries: never the password hash, the Google id or the single-device session id
  // (the sign-in handlers pass the raw database row)
  const { password_hash: _ph, google_id: _gi, session_sid: _ss, ...rest } = u0 as unknown as Record<string, unknown>; // eslint-disable-line @typescript-eslint/no-unused-vars
  const u = rest as unknown as AuthUser;
  // v7.039 - the sign-in handlers pass the raw row: say only whether there is a password (the /me answer already carries has_password)
  if (!("has_password" in (u as unknown as Record<string, unknown>))) (u as unknown as Record<string, unknown>).has_password = !!(_ph as string | null | undefined);
  // Never send password_hash/google_id to the client.
  // v3.05 — login (`SELECT *`) and insertNewUser's migration-not-applied
  // fallback both return a raw row that simply has no "phone" key at all
  // when that column doesn't exist yet, unlike getUserFromRequest/selectUser
  // (middleware/auth.ts) which always normalizes it (null +
  // phone_migration_pending: true). Normalize it here too, so App.jsx's
  // PhoneGate.jsx sees the same signal no matter which endpoint returned the
  // user — otherwise the very first account to register on a freshly
  // deployed-but-not-yet-migrated instance would get gated for a phone it
  // has no way yet to save, locking itself out before it can even reach the
  // admin migration button.
  // Cast to a plain record for the presence check: AuthUser's type declares
  // `phone` as always present, so TS would otherwise narrow the negative
  // branch to `never` (the type promises it can't happen) even though the
  // raw DB row actually can lack the column at runtime.
  if (!("phone" in (u as unknown as Record<string, unknown>))) {
    return { ...u, phone: null, phone_migration_pending: true } as AuthUser;
  }
  return u;
}

// A misconfigured or unreachable SMTP server must never block an auth flow
// that has already committed its real work (account created, OTP/token
// stored in the DB). Without this, e.g. registration would time out and
// look completely broken to the user just because email delivery is
// broken/slow — the account still needs to exist so a fixed SMTP config or
// a manual admin action can recover it later.
async function trySendEmail(opts: Parameters<typeof sendEmail>[0]) {
  try {
    await sendEmail(opts);
  } catch (e) {
    console.error(`[auth] Failed to send email to ${opts.to}:`, e);
  }
}

// v3.03 — used by notifyAdminsOfNewUser below (v3.117: used to also be
// shared with notifyAdminsOfPhoneAdded, since removed — see that function's
// replacement comment). Queried fresh each time (not cached) so a role
// change takes effect immediately, same reasoning as getUserFromRequest.
// Best-effort only — never blocks the caller's real work.
async function notifyAdmins(subject: string, html: string): Promise<void> {
  try {
    const admins = await sql<{ email: string }[]>`
      SELECT email FROM users
      WHERE role = 'admin' OR 'admin' = ANY(COALESCE(roles, ARRAY[]::text[]))
    `;
    if (!admins.length) return;
    await sendEmail({ to: admins.map((a: { email: string }) => a.email), subject, html });
  } catch (e) {
    console.error(`[auth] Failed to notify admins (${subject}):`, e);
  }
}

// v3.03 — "known за всеки нов потребител" (the site owner's request): every
// admin account (via either `role` or `roles`, same check as isAdmin())
// gets an email whenever someone new registers or signs in with Google for
// the first time.
//
// v3.117 — the site owner asked to drop the SEPARATE "user added a phone
// number" email (notifyAdminsOfPhoneAdded, removed below) — every new
// account has to add one anyway (required at registration, or forced
// through PhoneGate.jsx right after a first Google sign-in), so a second
// email just for that was pure noise. What they actually wanted surfaced
// here instead: `referredBy`, an optional ready-made line naming whose
// invite link or merchant QR/brochure the new account came in through (see
// resolveReferralLabel() below) — resolved once, at registration time, and
// folded into this one single email rather than needing a second message
// later.
async function notifyAdminsOfNewUser(newUser: {
  email: string;
  full_name?: string | null;
  phone?: string | null;
  referredBy?: string | null;
}): Promise<void> {
  // v6.071 — what a stranger typed at registration is escaped before it goes into the e-mail to the administrators
  const who = esc(newUser.full_name ? `${newUser.full_name} (${newUser.email})` : newUser.email);
  const phoneLine = newUser.phone ? `<p><b>Телефон:</b> ${esc(newUser.phone)}</p>` : "";
  const referredByLine = newUser.referredBy ? `<p><b>Регистриран чрез:</b> ${esc(newUser.referredBy)}</p>` : "";
  await notifyAdmins(
    "Нов потребител в CatchCount",
    `<p>Регистрира се нов потребител: <b>${who}</b>.</p>${phoneLine}${referredByLine}`,
  );
}

// v3.117 — resolves a pending ?ref=<userId> (peer invite) or
// ?merchant=<type:id> (printed brochure/QR) code into a human-readable
// label for the SINGLE "new user" email above — a read-only lookup, not a
// redemption: the real redemption (bonus-granting, "already used"/24h
// checks) still happens entirely separately, via POST /api/referrals/redeem
// or /api/merchant-referrals/redeem (src/lib/AuthContext.jsx, right after
// login) — so this label can legitimately say "came in via X's invite" even
// on the rare request where the real redemption later fails (e.g. the
// invite turns out to already be used) — the person genuinely did follow
// that link, which is exactly what the site owner asked to see. Returns
// null when neither code is present or resolves to anything real, so the
// caller just omits the line.
async function resolveReferralLabel(opts: { ref?: string | null; merchant?: string | null }): Promise<string | null> {
  const ref = opts.ref ? String(opts.ref).trim() : "";
  const merchant = opts.merchant ? String(opts.merchant).trim() : "";
  try {
    if (ref) {
      const rows = await sql<{ full_name: string | null; email: string }[]>`
        SELECT full_name, email FROM users WHERE id = ${ref}
      `;
      if (rows.length) {
        return `покана на ${rows[0].full_name || rows[0].email}`;
      }
    }
    if (merchant) {
      const [type, id] = merchant.split(":");
      if (id && (type === "venue" || type === "water_body")) {
        const rows = type === "venue"
          ? await sql<{ name: string | null }[]>`SELECT name FROM venues WHERE id = ${id}`
          : await sql<{ name: string | null }[]>`SELECT name FROM water_bodies WHERE id = ${id}`;
        if (rows.length && rows[0].name) {
          return `брошура/QR на ${rows[0].name}`;
        }
      }
    }
  } catch (e) {
    console.error("resolveReferralLabel error:", e);
  }
  return null;
}

// v3.03 — insert a freshly registering account, tolerating either or both of
// the two newest, migration-gated columns (phone, terms_accepted_at) not
// existing in the DB yet — code and schema deploy as two separate steps, see
// adminMigrations.ts. Tries the fullest insert first, then narrows by
// exactly which column Postgres says is missing, same reasoning as
// middleware/auth.ts's selectUser.
//
// v3.59 — every brand-new account now also gets its starting `role` mirrored
// into the multi-role `roles[]` array at creation (not just left at the
// schema default `'{}'`). Before this, a fresh account only ever showed
// "Потребител" in Profile.jsx's "Мои роли" list as a client-side fallback
// label (src/pages/Profile.jsx: `roles.length === 0` → show placeholder
// text) — never as an actual role. Functionally nothing was broken
// (src/lib/roles.js's effectiveRoles() already folds the scalar `role` into
// the roles list wherever it's read), but the account's OWN roles[] column
// staying empty forever was confusing to look at directly (e.g. in the
// database, or any future screen that reads `user.roles` without going
// through effectiveRoles()) and didn't match what the person actually sees
// in their profile. Every insert below now sets roles to a single-element
// array containing that same starting role — 'user' for an ordinary
// registration, 'admin' for the very first account, or whatever an admin's
// invite explicitly requests (see the invite endpoint further down).
async function insertNewUser(opts: {
  email: string;
  passwordHash: string;
  full_name: string;
  phone: string;
  role: string;
  verified: boolean;
  menu_group_id?: string | null;
}): Promise<AuthUser> {
  const { email, passwordHash, full_name, phone, role, verified, menu_group_id = null } = opts;
  const roles = [role];
  try {
    const rows = await sql<AuthUser[]>`
      INSERT INTO users (email, password_hash, full_name, phone, role, roles, email_verified, terms_accepted_at, menu_group_id)
      VALUES (${email}, ${passwordHash}, ${full_name}, ${phone}, ${role}, ${roles}, ${verified}, now(), ${menu_group_id})
      RETURNING *
    `;
    return rows[0];
  } catch (e) {
    if (e instanceof Error && /phone/.test(e.message)) {
      try {
        const rows = await sql<AuthUser[]>`
          INSERT INTO users (email, password_hash, full_name, role, roles, email_verified, terms_accepted_at, menu_group_id)
          VALUES (${email}, ${passwordHash}, ${full_name}, ${role}, ${roles}, ${verified}, now(), ${menu_group_id})
          RETURNING *
        `;
        return rows[0];
      } catch (e2) {
        if (e2 instanceof Error && /terms_accepted_at/.test(e2.message)) {
          const rows = await sql<AuthUser[]>`
            INSERT INTO users (email, password_hash, full_name, role, roles, email_verified, menu_group_id)
            VALUES (${email}, ${passwordHash}, ${full_name}, ${role}, ${roles}, ${verified}, ${menu_group_id})
            RETURNING *
          `;
          return rows[0];
        }
        throw e2;
      }
    }
    if (e instanceof Error && /terms_accepted_at/.test(e.message)) {
      const rows = await sql<AuthUser[]>`
        INSERT INTO users (email, password_hash, full_name, phone, role, roles, email_verified, menu_group_id)
        VALUES (${email}, ${passwordHash}, ${full_name}, ${phone}, ${role}, ${roles}, ${verified}, ${menu_group_id})
        RETURNING *
      `;
      return rows[0];
    }
    throw e;
  }
}

export async function handleAuthRoute(
  req: Request,
  path: string[],
  user: AuthUser | null,
): Promise<Response> {
  const [action] = path;
  const url = absoluteUrl(req);

  // ---- POST /api/auth/register { email, password, acceptedTerms, full_name, phone } ----
  if (action === "register" && req.method === "POST") {
    // v3.117 — `ref`/`merchant`: the SAME pending ?ref=/?merchant= code
    // Register.jsx already has sitting in sessionStorage (see
    // src/lib/referral.js) at the moment this form is submitted, sent along
    // here purely so the new-user email below can say who/what the account
    // came in through. Optional and read-only here — see
    // resolveReferralLabel()'s own comment for why this never touches
    // actual redemption (that still happens straight after login, via
    // src/lib/AuthContext.jsx).
    const { email, password, acceptedTerms, full_name, phone, ref, merchant } = await req.json();
    if (!email || !password) return json({ error: "Missing email or password" }, 400);
    if (typeof email !== "string" || typeof password !== "string") return json({ error: "Invalid input" }, 400);
    // v6.074 — at least 8 characters and a digit (lib/passwordPolicy.ts); a sign-in is NOT checked against it
    const regProblem = passwordProblem(password);
    if (regProblem) return json({ error: regProblem }, 400);
    // v6.071 — at most 10 registrations / re-sent codes per hour from one address
    const regIp = clientIp(req);
    if (await isLimited("register", regIp, 10, 60)) return tooMany();
    await recordEvent("register", regIp);
    // v7.038 - every attempt from here on is written down for Администрация -> Опити за регистрация (best effort, never throws)
    const att = (result: AttemptResult, detail = "") => logRegistrationAttempt(req, { email, full_name, phone, result, detail });
    // v7.037 - a throw-away address (mailinator, guerrillamail ...) cannot register; the front end shows `error` as it is
    if (isDisposableEmail(email)) {
      await att("blocked_disposable");
      return json({ error: "Този имейл адрес е за еднократна употреба. Моля, регистрирайте се с Вашия постоянен имейл адрес. / This is a disposable e-mail address. Please register with your permanent e-mail address.", code: "disposable_email" }, 400);
    }
    // v2.98 — the checkbox is required client-side too (Register.jsx), this
    // is the actual enforcement. A Google sign-in has no registration form
    // of its own to carry a checkbox, so those accounts (and every account
    // that existed before v2.98) are instead caught by the app-wide
    // TermsGate.jsx the first time they use the app post-login.
    if (!acceptedTerms) {
      await att("invalid", "без приети условия");
      return json({ error: "Трябва да приемете общите условия" }, 400);
    }
    // v3.03 — Name + Phone, shown right after the terms checkbox
    // (Register.jsx), so the organizer of any competition this person later
    // registers for always has a direct-contact option (see also
    // Competitions.jsx's auto-fill of these on the first registration).
    if (!full_name || !String(full_name).trim() || !phone || !String(phone).trim()) {
      await att("invalid", "липсва име или телефон");
      return json({ error: "Име и телефон са задължителни" }, 400);
    }
    // v6.083 — the number must look like a real one (country code, length of the country, no repeated / sequential digits); stored as +359888123456
    const regPhoneCheck = checkPhone(phone);
    if (!regPhoneCheck.ok) {
      await att("invalid", `телефон: ${(regPhoneCheck as { reason: string }).reason}`);
      return json({ error: "Invalid phone number", code: "invalid_phone", reason: (regPhoneCheck as { reason: string }).reason }, 400);
    }

    const existing = await sql<{ id: string; email_verified: boolean }[]>`
      SELECT id, email_verified FROM users WHERE email = ${email}
    `;
    if (existing.length) {
      if (existing[0].email_verified) {
        await att("exists");
        return json({ error: "Този имейл вече е регистриран" }, 409);
      }
      // An unverified account for this email already exists — most likely
      // a previous registration whose confirmation code never arrived (bad
      // SMTP config) or whose response the client never saw (a timeout).
      // Re-send a fresh code instead of dead-ending the user with
      // "already registered" and no way forward. The stored password is
      // left untouched — only the emailed OTP can actually unlock it.
      const code = await issueOtp(email, "verify_email");
      await trySendEmail({
        to: email,
        subject: "Потвърдете имейла си — CatchCount",
        text: `Вашият код за потвърждение е: ${code} (валиден ${OTP_TTL_MINUTES} минути)`,
      });
      await att("resent");
      return json({ success: true });
    }

    // v6.083 — optional online check (only the number leaves; fails open) - after the checks that need no credit
    if (!(await phoneAllowedOnline(regPhoneCheck.e164))) {
      await att("invalid", "телефон: проверката онлайн го отхвърли");
      return json({ error: "Invalid phone number", code: "invalid_phone", reason: "lookup" }, 400);
    }

    const first = await isFirstUser();
    const passwordHash = await hashPassword(password);
    // Email verification — re-enabled in v2.51 now that SMTP is configured
    // and confirmed working (Admin → Настройка на интеграциите → „Изпрати
    // тестов имейл“). The first account ever created (nobody else could
    // have registered yet) still skips it and logs straight in as admin,
    // same as Google sign-in always has — everyone else must confirm a
    // one-time code emailed to them before they can log in (issueOtp +
    // trySendEmail + `return json({ success: true })` below, mirroring the
    // "existing unverified account" branch above it).
    // v3.117 — every brand-new account starts in the shared "Потребители"
    // system group instead of ungrouped (see server/lib/roleGroups.ts) —
    // best-effort: findRoleGroupId() already returns null on its own if the
    // migration creating that group hasn't been applied yet, which
    // insertNewUser below treats exactly like "no group", same as before
    // this existed.
    const menuGroupId = await findRoleGroupId(DEFAULT_GROUP_KEY);
    const u = await insertNewUser({
      email,
      passwordHash,
      full_name: String(full_name).trim(),
      phone: regPhoneCheck.e164,
      role: first ? "admin" : "user",
      verified: first,
      menu_group_id: menuGroupId,
    });

    // Best-effort, never blocks registration — see notifyAdminsOfNewUser.
    const referredBy = await resolveReferralLabel({ ref, merchant });
    void notifyAdminsOfNewUser({ email: u.email, full_name: u.full_name, phone: u.phone, referredBy });
    await att("created");

    if (first) {
      await recordLogin(u.id, ipCountry(req));
      const token = await issueSession(u as never);
      return json({ access_token: token, user: publicUser(u) });
    }

    const code = await issueOtp(email, "verify_email");
    await trySendEmail({
      to: email,
      subject: "Потвърдете имейла си — CatchCount",
      text: `Вашият код за потвърждение е: ${code} (валиден ${OTP_TTL_MINUTES} минути)`,
    });
    return json({ success: true });
  }

  // ---- POST /api/auth/resend-otp { email } ----
  if (action === "resend-otp" && req.method === "POST") {
    const { email } = await req.json();
    if (typeof email !== "string" || !email) return json({ error: "Missing email" }, 400);
    // v6.071 — only for an account that still waits for its e-mail to be confirmed (the code is a one-time way IN to that
    // account, never to an already confirmed one); at most 3 codes per 10 minutes and 6 per hour for an e-mail, 20 per hour for an address.
    // The answer is the same in every case, so it does not tell whether the e-mail is registered.
    const ek = normEmail(email);
    const ip = clientIp(req);
    if ((await isLimited("otp_send", ek, 3, 10)) || (await isLimited("otp_send", ek, 6, 60)) || (await isLimited("otp_send_ip", ip, 20, 60))) return tooMany();
    await recordEvent("otp_send", ek);
    await recordEvent("otp_send_ip", ip);
    const pending = await sql<{ id: string }[]>`SELECT id FROM users WHERE lower(email) = ${ek} AND email_verified = FALSE`;
    if (!pending.length) return json({ success: true });
    const code = await issueOtp(email, "verify_email");
    await trySendEmail({
      to: email,
      subject: "Нов код за потвърждение — CatchCount",
      text: `Вашият нов код е: ${code} (валиден ${OTP_TTL_MINUTES} минути)`,
    });
    return json({ success: true });
  }

  // ---- POST /api/auth/verify-otp { email, otpCode } -> { access_token } ----
  if (action === "verify-otp" && req.method === "POST") {
    const { email, otpCode } = await req.json();
    if (typeof email !== "string" || typeof otpCode !== "string" || !email || !otpCode) return json({ error: "Невалиден или изтекъл код" }, 400);
    // v6.071 — 5 wrong codes in 15 minutes (per e-mail + address, and 30 per address) close the door for a while; after 5 wrong
    // codes for an e-mail from anywhere the code itself is cancelled, so a new one has to be asked for.
    const ek = normEmail(email);
    const ip = clientIp(req);
    if ((await isLimited("otp_fail", `${ek}|${ip}`, 5, 15)) || (await isLimited("otp_fail_ip", ip, 30, 15))) return tooMany();
    const hash = await sha256Hex(otpCode.trim());
    // only an account that still waits for its e-mail to be confirmed can be opened with a code
    const rows = await sql`
      SELECT o.id FROM otp_codes o JOIN users u ON u.email = o.email
      WHERE o.email = ${email} AND o.code_hash = ${hash} AND o.purpose = 'verify_email'
        AND o.consumed_at IS NULL AND o.expires_at > now() AND u.email_verified = FALSE
      ORDER BY o.created_at DESC LIMIT 1
    `;
    if (!rows.length) {
      await recordEvent("otp_fail", `${ek}|${ip}`);
      await recordEvent("otp_fail_ip", ip);
      await recordEvent("otp_fail_email", ek);
      if (await isLimited("otp_fail_email", ek, 8, 15)) {
        await sql`UPDATE otp_codes SET consumed_at = now() WHERE email = ${email} AND purpose = 'verify_email' AND consumed_at IS NULL`;
      }
      return json({ error: "Невалиден или изтекъл код" }, 400);
    }

    await sql`UPDATE otp_codes SET consumed_at = now() WHERE id = ${rows[0].id}`;
    const userRows = await sql<AuthUser[]>`
      UPDATE users SET email_verified = TRUE WHERE email = ${email} RETURNING *
    `;
    const u = userRows[0];
    await recordLogin(u.id, ipCountry(req));
    const token = await issueSession(u as never);
    return json({ access_token: token });
  }

  // ---- POST /api/auth/login { email, password } -> { access_token } ----
  if (action === "login" && req.method === "POST") {
    const { email, password, remember } = await req.json();
    if (typeof email !== "string" || typeof password !== "string") return json({ error: "Грешен имейл или парола" }, 401);
    // v6.071 — 8 wrong passwords in 15 minutes for an e-mail from one address, 40 from one address in total
    const lk = `${normEmail(email)}|${clientIp(req)}`;
    const lip = clientIp(req);
    if ((await isLimited("login_fail", lk, 8, 15)) || (await isLimited("login_fail_ip", lip, 40, 15))) return tooMany();
    const rows = await sql<Array<AuthUser & { password_hash: string | null }>>`
      SELECT * FROM users WHERE email = ${email}
    `;
    const u = rows[0];
    if (!u || !u.password_hash || !(await verifyPassword(password, u.password_hash))) {
      await recordEvent("login_fail", lk);
      await recordEvent("login_fail_ip", lip);
      return json({ error: "Грешен имейл или парола" }, 401);
    }
    await clearEvents("login_fail", lk);
    await recordLogin(u.id, ipCountry(req));
    // v6.130 - "stay signed in" (default yes); who may have more than one device and for how long: lib/sessionPolicy.ts
    const token = await issueSession(u as never, { remember: remember !== false });
    return json({ access_token: token, user: publicUser(u) });
  }

  // ---- POST /api/auth/refresh -> { access_token }  (v6.130: the same session, a new lifetime) ----
  // The app calls it only while the person uses it (a click, a key, a touch), never from background polling, so a privileged
  // account (administrator / merchant / advertiser) that is left alone for an hour is signed out by the token itself.
  if (action === "refresh" && req.method === "POST") {
    if (!user) return json({ error: "Not authenticated" }, 401);
    const tok = ((req.headers.get("authorization") || "").match(/^Bearer (.+)$/) || [])[1] || "";
    const old = verifyToken(tok);
    if (!old) return json({ error: "Not authenticated" }, 401);
    return json({ access_token: renewSession(user, old) });
  }

  // ---- GET /api/auth/google?returnTo=...&ref=...&merchant=... -> redirect to Google ----
  // v3.117 — `ref`/`merchant` (optional): the same pending referral/merchant
  // codes the email/password register handler above now accepts, carried
  // through the OAuth round trip inside `state` (there's no request BODY on
  // a GET redirect, and the client-side sessionStorage copy in
  // src/lib/referral.js isn't readable from this server-side callback) —
  // see src/api/base44Client.js's loginWithProvider() for where these are
  // actually attached. Bundled as JSON rather than just appending more
  // characters to the bare path `state` used to be, so the callback below
  // can tell all three apart again after the trip through Google and back.
  if (action === "google" && !path[1] && req.method === "GET") {
    if (!(await isGoogleConfigured())) return json({ error: "Google login not configured" }, 501);
    const returnTo = url.searchParams.get("returnTo") || "/";
    const ref = url.searchParams.get("ref") || null;
    const merchant = url.searchParams.get("merchant") || null;
    const state = encodeURIComponent(JSON.stringify({ returnTo, ref, merchant }));
    return redirect(await buildGoogleAuthUrl(state));
  }

  // ---- GET /api/auth/google/callback?code=...&state=... ----
  if (action === "google" && path[1] === "callback" && req.method === "GET") {
    const code = url.searchParams.get("code");
    const rawState = url.searchParams.get("state") || "/";
    if (!code) return json({ error: "Missing code" }, 400);

    // v3.117 — `rawState` is JSON (see the initiate handler just above) for
    // every flow started after this version; falls back to treating it as
    // a bare path for the rare flow already mid-flight exactly at deploy
    // time (the old shape), so an in-progress sign-in never breaks over a
    // code deploy landing between the two requests.
    let returnTo = "/";
    let ref: string | null = null;
    let merchant: string | null = null;
    try {
      const decoded = JSON.parse(decodeURIComponent(rawState));
      returnTo = decoded?.returnTo || "/";
      ref = decoded?.ref || null;
      merchant = decoded?.merchant || null;
    } catch {
      returnTo = decodeURIComponent(rawState);
    }

    const profile = await exchangeGoogleCode(code);
    // v6.071 — Google says this e-mail is not confirmed: such an account cannot be linked to (or opened as) the account of that e-mail
    if ((profile as { email_verified?: unknown }).email_verified === false) return json({ error: "Google email is not verified" }, 403);
    let rows = await sql<AuthUser[]>`SELECT * FROM users WHERE google_id = ${profile.sub}`;
    if (!rows.length) {
      rows = await sql<AuthUser[]>`SELECT * FROM users WHERE email = ${profile.email}`;
      if (rows.length) {
        // v6.071 — an account that was never confirmed (somebody may have registered this e-mail with a password of his own) loses
        // that password when the real owner of the e-mail signs in with Google, so nobody keeps a way in through it
        const wasUnconfirmed = rows[0].email_verified === false;
        rows = await sql<AuthUser[]>`
          UPDATE users SET google_id = ${profile.sub}, email_verified = TRUE,
            password_hash = CASE WHEN ${wasUnconfirmed} THEN NULL ELSE password_hash END
          WHERE id = ${rows[0].id} RETURNING *
        `;
      } else {
        const first = await isFirstUser();
        const googleRole = first ? "admin" : "user";
        // v3.117 — same starting system group as the email/password path
        // (insertNewUser() above) — see server/lib/roleGroups.ts.
        const menuGroupId = await findRoleGroupId(DEFAULT_GROUP_KEY);
        // v3.59 — see insertNewUser()'s own comment above: mirror the
        // starting role into roles[] here too, so a brand-new Google
        // sign-up gets the exact same treatment as one through the
        // email/password form just above.
        rows = await sql<AuthUser[]>`
          INSERT INTO users (email, google_id, full_name, role, roles, email_verified, menu_group_id)
          VALUES (${profile.email}, ${profile.sub}, ${profile.name ?? null}, ${googleRole}, ${[googleRole]}, TRUE, ${menuGroupId})
          RETURNING *
        `;
        // v3.03 — a Google sign-in has no registration form of its own to
        // collect Name/Phone (profile.name is whatever Google itself has),
        // and no acceptedTerms checkbox either (see TermsGate.jsx) — a brand
        // new account this way still counts as "a new user" for the site
        // owner's admin-notification request, same as the email/password
        // path above.
        // v3.117 — `referredBy` resolved from the ref/merchant carried
        // through `state` above — see resolveReferralLabel()'s own comment.
        const referredBy = await resolveReferralLabel({ ref, merchant });
        void notifyAdminsOfNewUser({ email: rows[0].email, full_name: rows[0].full_name, phone: null, referredBy });
      }
    }
    const u = rows[0];
    await recordLogin(u.id, ipCountry(req));
    const token = await issueSession(u as never);

    // Full-page browser redirect back to the SPA; the frontend's base44Client
    // shim reads the token from the URL fragment and stores it (mirrors how
    // base44's own `access_token=` URL param + app-params.js bootstrap worked).
    // v6.071 — the token goes ONLY back to this app: a returnTo that points to another site (an absolute address, "//host", "/\\host")
    // is replaced by the start page, otherwise a crafted sign-in link would hand the token of the person to a stranger's site
    const appOrigin = new URL(env.PUBLIC_APP_URL).origin;
    let dest: URL;
    try {
      dest = new URL(returnTo, env.PUBLIC_APP_URL);
    } catch {
      dest = new URL("/", env.PUBLIC_APP_URL);
    }
    if (dest.origin !== appOrigin || !/^\/(?![/\\])/.test(returnTo)) dest = new URL("/", env.PUBLIC_APP_URL);
    dest.hash = `access_token=${token}`;
    return redirect(dest.toString());
  }

  // ---- POST /api/auth/reset-password-request { email } ----
  if (action === "reset-password-request" && req.method === "POST") {
    const { email } = await req.json();
    if (typeof email !== "string" || !email) return json({ success: true });
    // v6.071 — at most 3 links per hour for an e-mail, 20 per hour from an address (the answer stays the same)
    const rk = normEmail(email);
    const rip = clientIp(req);
    if ((await isLimited("reset_req", rk, 3, 60)) || (await isLimited("reset_req_ip", rip, 20, 60))) return json({ success: true });
    await recordEvent("reset_req", rk);
    await recordEvent("reset_req_ip", rip);
    const rows = await sql`SELECT id FROM users WHERE email = ${email}`;
    if (rows.length) {
      const token = randomToken();
      const hash = await sha256Hex(token);
      const expires = new Date(Date.now() + RESET_TTL_MINUTES * 60_000);
      // v6.073 — a new link cancels the older ones that were not used yet (only the newest e-mail works)
      await sql`UPDATE otp_codes SET consumed_at = now() WHERE email = ${email} AND purpose = 'password_reset' AND consumed_at IS NULL`;
      await sql`
        INSERT INTO otp_codes (email, code_hash, purpose, expires_at)
        VALUES (${email}, ${hash}, 'password_reset', ${expires})
      `;
      const link = `${env.PUBLIC_APP_URL}/reset-password?token=${token}`;
      await trySendEmail({
        to: email,
        subject: "Възстановяване на парола — CatchCount",
        html: `<p>Натиснете <a href="${link}">тук</a>, за да зададете нова парола. Линкът е валиден ${RESET_TTL_MINUTES} минути.</p>`,
      });
    }
    // Always return success — never reveal whether an email is registered.
    return json({ success: true });
  }

  // ---- POST /api/auth/reset-password { resetToken, newPassword } ----
  if (action === "reset-password" && req.method === "POST") {
    const { resetToken, newPassword } = await req.json();
    if (typeof resetToken !== "string" || typeof newPassword !== "string" || !resetToken) return json({ error: "Линкът е невалиден или изтекъл" }, 400);
    const newProblem = passwordProblem(newPassword);
    if (newProblem) return json({ error: newProblem }, 400);
    if (await isLimited("reset_fail_ip", clientIp(req), 20, 15)) return tooMany();
    const hash = await sha256Hex(resetToken);
    const rows = await sql`
      SELECT id, email FROM otp_codes
      WHERE code_hash = ${hash} AND purpose = 'password_reset'
        AND consumed_at IS NULL AND expires_at > now()
      LIMIT 1
    `;
    if (!rows.length) {
      await recordEvent("reset_fail_ip", clientIp(req));
      return json({ error: "Линкът е невалиден или изтекъл" }, 400);
    }

    const passwordHash = await hashPassword(newPassword);
    await sql`UPDATE users SET password_hash = ${passwordHash} WHERE email = ${rows[0].email}`;
    // v6.073 — after a successful change every other link of this address that is still open is closed too
    await sql`UPDATE otp_codes SET consumed_at = now() WHERE email = ${rows[0].email} AND purpose = 'password_reset' AND consumed_at IS NULL`;
    return json({ success: true });
  }

  // ---- GET/POST /api/auth/unsubscribe-news?u=<user id>&t=<token>&l=<lang> ----
  // v7.008 - the unsubscribe link of the e-mails of the administrator (Администрация -> Имейли; news and reminders). Same idea as
  // unsubscribe-competitions below: authenticated by the HMAC token, GET only asks (mail scanners that pre-open links change nothing),
  // POST (the button, or the one-click List-Unsubscribe-Post of the mail client) switches users.notify_news off.
  if (action === "unsubscribe-news" && (req.method === "GET" || req.method === "POST")) {
    const params = absoluteUrl(req).searchParams;
    const uid = params.get("u") || "";
    const tok = params.get("t") || "";
    const l = (params.get("l") || "en").toLowerCase().replace(/[^a-z-]/g, "").slice(0, 8) || "en";
    const page = (kind: "confirm" | "done" | "invalid", act?: string) =>
      new Response(newsUnsubscribeHtml(l, kind, act), { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    if (!verifyNewsToken(uid, tok)) return page("invalid");
    if (req.method === "GET") {
      return page("confirm", `/api/auth/unsubscribe-news?u=${encodeURIComponent(uid)}&t=${encodeURIComponent(tok)}&l=${encodeURIComponent(l)}`);
    }
    try {
      await setNotifyNews(uid, false);
    } catch (e) {
      console.error("unsubscribe-news failed:", e);
      return page("invalid");
    }
    return page("done");
  }

  // ---- GET/POST /api/auth/unsubscribe-competitions?u=<user id>&t=<token> ----
  // v3.165 — the unsubscribe link in the new-competition e-mails (also the
  // List-Unsubscribe header's one-click POST). Authenticated by the HMAC token,
  // not by login. GET only shows a confirmation button (so mail scanners that
  // pre-open links cannot unsubscribe anyone); POST does the actual change.
  if (action === "unsubscribe-competitions" && (req.method === "GET" || req.method === "POST")) {
    const params = absoluteUrl(req).searchParams;
    const uid = params.get("u") || "";
    const tok = params.get("t") || "";
    const l = (params.get("l") || "en").toLowerCase().replace(/[^a-z-]/g, "").slice(0, 8) || "en";
    if (!verifyUnsubscribeToken(uid, tok)) return unsubscribePage(l, "invalid");
    if (req.method === "GET") {
      return unsubscribePage(l, "confirm", {
        action: `/api/auth/unsubscribe-competitions?u=${encodeURIComponent(uid)}&t=${encodeURIComponent(tok)}&l=${encodeURIComponent(l)}`,
      });
    }
    try {
      await setNotifyCompetitions(uid, false);
    } catch (e) {
      console.error("unsubscribe-competitions failed:", e);
      return unsubscribePage(l, "invalid");
    }
    return unsubscribePage(l, "done");
  }

  // ---- GET /api/auth/me ----
  if (action === "me" && req.method === "GET") {
    if (!user) return json({ error: "Not authenticated" }, 401);
    // v3.163 — "last seen" for Admin → Управление на потребители (throttled).
    // v4.002 — the answer must never wait for this bookkeeping: at most 1.5 s, then
    // the user is returned anyway (the UPDATE finishes or fails on its own).
    await Promise.race([
      touchLastSeen(user.id, ipCountry(req), cleanAppVersion(url.searchParams.get("cv"))).catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
    return json(publicUser(user));
  }

  // ---- PUT /api/auth/me { ...patch } ----
  if (action === "me" && req.method === "PUT") {
    if (!user) return json({ error: "Not authenticated" }, 401);
    const patch = await req.json();
    // v3.03 — "phone" added so a Google-OAuth account (no phone from Google)
    // or anyone who skipped/needs to change it can fill it in later from
    // Profile.jsx, not just at registration time.
    // v3.160 — "language": the app language the user is currently using, kept
    // for marketing / reminder e-mails (shown in Admin → Управление на
    // потребители). Sent by src/hooks/useLanguageSync.js.
    const allowed = ["full_name", "phone", "country", "menu_group_id", "language", "notify_competitions", "notify_organizer"] as const;
    const set: Record<string, unknown> = {};
    for (const k of allowed) if (k in patch) set[k] = patch[k];
    // v6.083 — a NEW or CHANGED phone number is checked (format + optional online check); a number that is already saved is never re-checked, so an
    // old account is not locked out and saving the name or the language never fails because of an old number
    if ("phone" in set) {
      const same = typeof set.phone === "string" && set.phone.trim() === String((user as { phone?: string | null }).phone ?? "").trim();
      if (same) delete set.phone;
      else {
        const pc = checkPhone(set.phone);
        if (!pc.ok) return json({ error: "Invalid phone number", code: "invalid_phone", reason: (pc as { reason: string }).reason }, 400);
        if (!(await phoneAllowedOnline(pc.e164))) return json({ error: "Invalid phone number", code: "invalid_phone", reason: "lookup" }, 400);
        set.phone = pc.e164;
      }
    }
    if ("language" in set) {
      const lang = typeof set.language === "string" ? set.language.trim().toLowerCase() : "";
      if (/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(lang)) set.language = lang;
      else delete set.language;
    }
    // v3.165 — Профил → Известия за състезания (boolean only).
    if ("notify_competitions" in set) {
      if (typeof set.notify_competitions === "boolean") {
        // make sure the column exists before the generic UPDATE below
        await ensureNotifyColumn();
      } else {
        delete set.notify_competitions;
      }
    }
    // v6.024 — Профил → Известия за организатор (boolean only; the switch is shown to the administrator)
    if ("notify_organizer" in set) {
      if (typeof set.notify_organizer === "boolean") await ensureNotifyColumn();
      else delete set.notify_organizer;
    }
    set.updated_at = new Date();
    const keys = Object.keys(set);
    // v3.117 — this used to also fire a separate "user added a phone number"
    // admin email the first time `hadNoPhone` flipped to having one (see
    // notifyAdminsOfPhoneAdded, removed — every new user has to set a phone
    // anyway, so that second email was pure noise next to the one real
    // "new user registered" email below).
    try {
      const rows = await sql<AuthUser[]>`
        UPDATE users SET ${sql(set, ...keys)} WHERE id = ${user.id} RETURNING *
      `;
      return json(publicUser(rows[0]));
    } catch (e) {
      if (isMissingNotifyColumn(e) && ("notify_competitions" in set || "notify_organizer" in set)) {
        // v3.165 — column could not be added: save the rest of the patch.
        const { notify_competitions: _nc, notify_organizer: _no, ...rest } = set;
        const restKeys = Object.keys(rest);
        const rows = await sql<AuthUser[]>`
          UPDATE users SET ${sql(rest, ...restKeys)} WHERE id = ${user.id} RETURNING *
        `;
        return json(publicUser(rows[0]));
      }
      // v3.160 migration not applied yet. v3.162 — instead of silently dropping
      // the language (nothing then ever showed up in Admin → Управление на
      // потребители until an admin remembered to click the migration), add the
      // column right here (the same harmless statement the migration runs) and
      // retry. Only if that is not possible, drop the language and save the rest.
      if (e instanceof Error && /language/.test(e.message) && "language" in set) {
        try {
          await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS language TEXT`);
          const rows = await sql<AuthUser[]>`
            UPDATE users SET ${sql(set, ...keys)} WHERE id = ${user.id} RETURNING *
          `;
          return json(publicUser(rows[0]));
        } catch (e2) {
          console.error("users.language could not be added/saved:", e2);
        }
        const { language: _language, ...rest } = set;
        const restKeys = Object.keys(rest);
        const rows = await sql<AuthUser[]>`
          UPDATE users SET ${sql(rest, ...restKeys)} WHERE id = ${user.id} RETURNING *
        `;
        return json(publicUser(rows[0]));
      }
      // v3.03 migration not applied yet — retry without "phone" rather than
      // failing the whole update just because one optional field can't be
      // saved yet (see adminMigrations.ts).
      if (e instanceof Error && /phone/.test(e.message) && "phone" in set) {
        const { phone: _phone, ...rest } = set;
        const restKeys = Object.keys(rest);
        const rows = await sql<AuthUser[]>`
          UPDATE users SET ${sql(rest, ...restKeys)} WHERE id = ${user.id} RETURNING *
        `;
        return json(publicUser(rows[0]));
      }
      throw e;
    }
  }

  // ---- POST /api/auth/accept-terms ----
  // v2.98 — records acceptance for an already-logged-in account: existing
  // accounts (created before this feature) and Google sign-ins (no
  // registration-form checkbox of their own) both reach this via
  // TermsGate.jsx, which blocks the rest of the app until it succeeds.
  if (action === "accept-terms" && req.method === "POST") {
    if (!user) return json({ error: "Not authenticated" }, 401);
    try {
      const rows = await sql<AuthUser[]>`
        UPDATE users SET terms_accepted_at = now() WHERE id = ${user.id} RETURNING *
      `;
      return json(publicUser(rows[0]));
    } catch (e) {
      if (e instanceof Error && /terms_accepted_at/.test(e.message)) {
        // v2.98 migration not applied yet — nothing to record; the gate
        // wouldn't have shown ("pending-migration" sentinel, see
        // middleware/auth.ts) so this shouldn't normally be reachable, but
        // fail soft instead of a raw 500 either way.
        return json({ error: "Функцията все още се активира. Опитайте по-късно." }, 503);
      }
      throw e;
    }
  }

  // ---- POST /api/auth/set-password { password } -> { access_token, user } (v7.039) ----
  // For an account that has NO password yet (made with Google): the person sets one, so e-mail + password sign-in works too (the Android
  // app cannot use Google sign-in). An account that already has a password is refused (a change goes through "Забравена парола").
  // The sign-in token carries a fingerprint of the password, so the answer brings a new token for this device (other devices sign in again).
  if (action === "set-password" && req.method === "POST") {
    if (!user) return json({ error: "Not authenticated" }, 401);
    const { password } = await req.json().catch(() => ({}));
    if (typeof password !== "string") return json({ error: "Invalid input" }, 400);
    if (await isLimited("set_password", user.id, 10, 60)) return tooMany();
    await recordEvent("set_password", user.id);
    const problem = passwordProblem(password);
    if (problem) return json({ error: problem }, 400);
    const cur = await sql<{ password_hash: string | null }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
    if (!cur.length) return json({ error: "Not authenticated" }, 401);
    if (cur[0].password_hash) return json({ error: "Паролата вече е зададена. За промяна ползвайте „Забравена парола“.", code: "password_exists" }, 409);
    const hash = await hashPassword(password);
    // only while there is still no password: two parallel requests cannot overwrite each other
    const rows = await sql<Array<AuthUser & { password_hash: string | null }>>`
      UPDATE users SET password_hash = ${hash} WHERE id = ${user.id} AND (password_hash IS NULL OR password_hash = '') RETURNING *
    `;
    if (!rows.length) return json({ error: "Паролата вече е зададена. За промяна ползвайте „Забравена парола“.", code: "password_exists" }, 409);
    const oldTok = verifyToken(((req.headers.get("authorization") || "").match(/^Bearer (.+)$/) || [])[1] || "");
    const token = await issueSession(rows[0] as never, { remember: oldTok?.rm !== 0 });
    return json({ access_token: token, user: publicUser(rows[0]) });
  }

  // ---- GET /api/auth/registration-attempts?days=1|7|30|90&result=... (admin only) - v7.038 ----
  if (action === "registration-attempts" && req.method === "GET") {
    if (!isAdmin(user)) return json({ error: "Forbidden" }, 403);
    const q = new URL(req.url).searchParams;
    const d = Number(q.get("days"));
    const days = [1, 7, 30, ATTEMPT_DAYS].includes(d) ? d : 7;
    const out = await listRegistrationAttempts(days, q.get("result"));
    return json({ days, retention_days: ATTEMPT_DAYS, ...out });
  }

  // ---- POST /api/auth/invite { email, role } (admin only) ----
  if (action === "invite" && req.method === "POST") {
    if (!isAdmin(user)) return json({ error: "Forbidden" }, 403);
    const { email, role } = await req.json();
    const existing = await sql`SELECT id FROM users WHERE email = ${email}`;
    if (existing.length) return json({ error: "Вече съществува потребител с този имейл" }, 409);

    // v3.59 — same roles[] mirroring as insertNewUser()/the Google sign-up
    // path above, for an account an admin creates directly via invite.
    const inviteRole = role || "user";
    await sql`
      INSERT INTO users (email, role, roles, email_verified)
      VALUES (${email}, ${inviteRole}, ${[inviteRole]}, FALSE)
    `;
    const token = randomToken();
    const hash = await sha256Hex(token);
    const expires = new Date(Date.now() + 24 * 60 * 60_000);
    await sql`
      INSERT INTO otp_codes (email, code_hash, purpose, expires_at)
      VALUES (${email}, ${hash}, 'password_reset', ${expires})
    `;
    const link = `${env.PUBLIC_APP_URL}/reset-password?token=${token}`;
    await trySendEmail({
      to: email,
      subject: "Поканени сте в CatchCount",
      html: `<p>Създаден Ви е акаунт в CatchCount. Натиснете <a href="${link}">тук</a>, за да зададете парола (валидно 24 часа).</p>`,
    });
    return json({ success: true });
  }

  return json({ error: "Not found" }, 404);
}
