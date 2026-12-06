import { sql } from "../db.js";
import { sendEmail } from "./email.js";

// v6.046 — the mail provider (Brevo) marks an SMTP key that has not been used for 3 months as inactive, after which
// every e-mail of the app (draw results, reserve promotion, notices to the organizers ...) would stop silently. The daily
// keep-alive cron (server/router.ts) calls this: on the 1st day of every month (UTC) one short message goes to the
// administrators, so the key is always used. It needs no action from them. A failure only goes to the log.
export async function mailKeepAlive(now = new Date()): Promise<"skipped" | "sent" | "no-admins" | "failed"> {
  if (now.getUTCDate() !== 1) return "skipped";
  try {
    const admins = await sql<{ email: string | null }[]>`
      SELECT email FROM users WHERE role = 'admin' OR 'admin' = ANY(roles)
    `;
    const to = admins.map((a) => a.email).filter((e): e is string => Boolean(e));
    if (to.length === 0) return "no-admins";
    await sendEmail({
      to,
      subject: "CatchCount: месечна проверка на имейл услугата",
      text:
        "Това е автоматично месечно съобщение на CatchCount. То поддържа активен SMTP ключа за имейл " +
        "(доставчици като Brevo маркират като неактивен ключ, който не е ползван 3 месеца).\n\n" +
        "Не е нужно да правите нищо.",
    });
    return "sent";
  } catch (e) {
    console.error("[mail-keep-alive] failed:", e);
    return "failed";
  }
}
