import { waitUntil } from "@vercel/functions";
import { sql } from "../db.js";
import { env } from "../env.js";
import { sendEmail } from "./email.js";
import { escapeHtml, mailLangFor } from "./competitionMailText.js";
import { createMessage } from "../routes/messages.js";

// v6.102 — approval of the registrations in the league itself (LeagueMember). A league with config.approval = "manual" puts every new registration of an ordinary
// user "pending": it is seen only by the one who made it, the organizer of the league and the administrator, and it is not in the standings / lists until the
// organizer approves it. config.memberList (the names of the club / association members) are approved at once.
//  - the organizer is told about a waiting registration (in-app inbox + push);
//  - the participant is told when it is approved or declined (in-app notice + e-mail, in his language).
// Pure helpers first (tested without a database), then the notices (best-effort: a notice never fails the change that caused it).

export interface ListedName { name: string }
const normName = (s: unknown): string => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** The names of the member list of a league (config.memberList: an array or JSON [{ name }]); bad entries are left out. */
export function leagueMemberNames(raw: unknown): string[] {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try { v = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const m of v) {
    const n = normName(m && typeof m === "object" ? (m as any).name : m);
    if (n) out.push(n);
    if (out.length >= 500) break;
  }
  return out;
}

/** Is the name on the member list of the league? (by name only: a registration in a league has no phone) */
export function isListedName(rawList: unknown, name: unknown): boolean {
  const n = normName(name);
  return !!n && leagueMemberNames(rawList).includes(n);
}

/** The settings of the approval as the server reads them from League.config. */
export function leagueApprovalOf(config: unknown): { manual: boolean; list: unknown; closed: boolean } {
  let o: any = config;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { o = null; } }
  if (!o || typeof o !== "object") return { manual: false, list: [], closed: false };
  // closed (v6.103): the organizer has closed the registration - new registrations of ordinary users (in the league and in its rounds) are refused
  return { manual: o.approval === "manual", list: o.memberList, closed: o.registrationClosed === true };
}

export const MAX_PENDING_MEMBERS = 300;

export type MemberEvent = "pending" | "approved" | "declined";

// [title + body of "waits for approval" (to the organizer), title + body of "approved", title + body of "declined"]; {l} = league, {n} = name
const TEXT: Record<string, string[]> = {
  bg: ["Ново записване чака одобрение", "{n} се записа в лигата „{l}“ и чака вашето одобрение.", "Записването е одобрено — {l}", "Записването на {n} в лигата „{l}“ е одобрено от организатора.", "Записването не е одобрено — {l}", "Организаторът не одобри записването на {n} в лигата „{l}“."],
  en: ["A new registration awaits approval", "{n} registered in the league \"{l}\" and waits for your approval.", "Registration approved — {l}", "The registration of {n} in the league \"{l}\" was approved by the organizer.", "Registration not approved — {l}", "The organizer did not approve the registration of {n} in the league \"{l}\"."],
  cs: ["Nová registrace čeká na schválení", "{n} se zaregistroval(a) do ligy „{l}“ a čeká na vaše schválení.", "Registrace schválena — {l}", "Registraci {n} do ligy „{l}“ schválil organizátor.", "Registrace neschválena — {l}", "Organizátor neschválil registraci {n} do ligy „{l}“."],
  de: ["Neue Anmeldung wartet auf Bestätigung", "{n} hat sich für die Liga „{l}“ angemeldet und wartet auf Ihre Bestätigung.", "Anmeldung bestätigt — {l}", "Die Anmeldung von {n} für die Liga „{l}“ wurde vom Veranstalter bestätigt.", "Anmeldung nicht bestätigt — {l}", "Der Veranstalter hat die Anmeldung von {n} für die Liga „{l}“ nicht bestätigt."],
  es: ["Una nueva inscripción espera aprobación", "{n} se inscribió en la liga «{l}» y espera tu aprobación.", "Inscripción aprobada — {l}", "El organizador aprobó la inscripción de {n} en la liga «{l}».", "Inscripción no aprobada — {l}", "El organizador no aprobó la inscripción de {n} en la liga «{l}»."],
  fr: ["Une nouvelle inscription attend votre approbation", "{n} s'est inscrit(e) à la ligue « {l} » et attend votre approbation.", "Inscription approuvée — {l}", "L'organisateur a approuvé l'inscription de {n} à la ligue « {l} ».", "Inscription non approuvée — {l}", "L'organisateur n'a pas approuvé l'inscription de {n} à la ligue « {l} »."],
  hu: ["Új jelentkezés vár jóváhagyásra", "{n} jelentkezett a(z) „{l}” ligába, és a jóváhagyására vár.", "Jelentkezés jóváhagyva — {l}", "A szervező jóváhagyta {n} jelentkezését a(z) „{l}” ligába.", "Jelentkezés nem jóváhagyott — {l}", "A szervező nem hagyta jóvá {n} jelentkezését a(z) „{l}” ligába."],
  it: ["Una nuova iscrizione attende approvazione", "{n} si è iscritto/a alla lega «{l}» e attende la tua approvazione.", "Iscrizione approvata — {l}", "L'organizzatore ha approvato l'iscrizione di {n} alla lega «{l}».", "Iscrizione non approvata — {l}", "L'organizzatore non ha approvato l'iscrizione di {n} alla lega «{l}»."],
  mk: ["Нова пријава чека одобрување", "{n} се пријави во лигата „{l}“ и чека ваше одобрување.", "Пријавата е одобрена — {l}", "Организаторот ја одобри пријавата на {n} во лигата „{l}“.", "Пријавата не е одобрена — {l}", "Организаторот не ја одобри пријавата на {n} во лигата „{l}“."],
  nl: ["Een nieuwe aanmelding wacht op goedkeuring", "{n} heeft zich aangemeld voor de competitie „{l}” en wacht op je goedkeuring.", "Aanmelding goedgekeurd — {l}", "De organisator heeft de aanmelding van {n} voor de competitie „{l}” goedgekeurd.", "Aanmelding niet goedgekeurd — {l}", "De organisator heeft de aanmelding van {n} voor de competitie „{l}” niet goedgekeurd."],
  pl: ["Nowe zgłoszenie czeka na zatwierdzenie", "{n} zgłosił(a) się do ligi „{l}” i czeka na Twoje zatwierdzenie.", "Zgłoszenie zatwierdzone — {l}", "Organizator zatwierdził zgłoszenie {n} do ligi „{l}”.", "Zgłoszenie niezatwierdzone — {l}", "Organizator nie zatwierdził zgłoszenia {n} do ligi „{l}”."],
  ro: ["O înscriere nouă așteaptă aprobarea", "{n} s-a înscris în liga „{l}” și așteaptă aprobarea ta.", "Înscriere aprobată — {l}", "Organizatorul a aprobat înscrierea lui {n} în liga „{l}”.", "Înscriere neaprobată — {l}", "Organizatorul nu a aprobat înscrierea lui {n} în liga „{l}”."],
  ru: ["Новая заявка ждёт одобрения", "{n} записался(лась) в лигу «{l}» и ждёт вашего одобрения.", "Заявка одобрена — {l}", "Организатор одобрил заявку {n} в лигу «{l}».", "Заявка не одобрена — {l}", "Организатор не одобрил заявку {n} в лигу «{l}»."],
  sk: ["Nová registrácia čaká na schválenie", "{n} sa zaregistroval(a) do ligy „{l}“ a čaká na vaše schválenie.", "Registrácia schválená — {l}", "Registráciu {n} do ligy „{l}“ schválil organizátor.", "Registrácia neschválená — {l}", "Organizátor neschválil registráciu {n} do ligy „{l}“."],
  sr: ["Нова пријава чека одобрење", "{n} се пријавио/ла у лигу „{l}“ и чека ваше одобрење.", "Пријава је одобрена — {l}", "Организатор је одобрио пријаву {n} у лигу „{l}“.", "Пријава није одобрена — {l}", "Организатор није одобрио пријаву {n} у лигу „{l}“."],
  tr: ["Yeni bir kayıt onay bekliyor", "{n}, “{l}” ligine kaydoldu ve onayınızı bekliyor.", "Kayıt onaylandı — {l}", "{n} için “{l}” ligi kaydı organizatör tarafından onaylandı.", "Kayıt onaylanmadı — {l}", "Organizatör {n} için “{l}” ligi kaydını onaylamadı."],
  uk: ["Нова заявка чекає на схвалення", "{n} записався(лась) до ліги «{l}» і чекає на ваше схвалення.", "Заявку схвалено — {l}", "Організатор схвалив заявку {n} до ліги «{l}».", "Заявку не схвалено — {l}", "Організатор не схвалив заявку {n} до ліги «{l}»."],
};

export const MEMBER_NOTICE_LANGUAGES = Object.keys(TEXT);

export function memberNoticeText(lang: string, event: MemberEvent): { title: string; body: string } {
  const a = TEXT[lang] || TEXT.en;
  if (event === "pending") return { title: a[0], body: a[1] };
  if (event === "approved") return { title: a[2], body: a[3] };
  return { title: a[4], body: a[5] };
}

async function userInfo(id: string): Promise<{ email: string | null; lang: string }> {
  let email: string | null = null;
  let language: string | null = null;
  let country: string | null = null;
  try {
    const u = await sql<{ email: string | null; language: string | null; last_country: string | null; country: string | null }[]>`SELECT email, language, last_country, country FROM users WHERE id = ${id}`;
    if (u[0]) { email = u[0].email; language = u[0].language; country = u[0].country || u[0].last_country; }
  } catch {
    try {
      const u = await sql<{ email: string | null }[]>`SELECT email FROM users WHERE id = ${id}`;
      email = u[0]?.email ?? null;
    } catch { /* no account data */ }
  }
  return { email, lang: mailLangFor(language, country) };
}

/** The notice of a registration in a league that waits / was approved / was declined. Best-effort: it never fails the change that caused it. */
export async function notifyLeagueMember(event: MemberEvent, member: { id?: string | null; name?: string | null; league_id?: string | null; created_by_id?: string | null }, actorId: string | null): Promise<void> {
  const job = async () => {
    try {
      const leagueId = String(member.league_id ?? "");
      const leagues = await sql<{ name: string | null; created_by_id: string | null }[]>`SELECT name, created_by_id FROM leagues WHERE id = ${leagueId}`;
      const league = leagues[0];
      if (!league) return;
      const leagueName = String(league.name || "");
      const n = String(member.name || "—");
      const recipient = event === "pending" ? league.created_by_id : member.created_by_id;
      if (!recipient || recipient === actorId) return; // nobody is told about his own action
      const { email, lang } = await userInfo(recipient);
      const tx = memberNoticeText(lang, event);
      const title = tx.title.replace("{l}", leagueName);
      const body = tx.body.replace("{l}", leagueName).replace("{n}", n);
      if (event === "pending") {
        try {
          await createMessage({
            senderId: actorId,
            senderName: "",
            scope: "league",
            scopeId: leagueId,
            scopeTitle: leagueName,
            kind: "leagueMember",
            title,
            body,
            link: "/leagues",
            units: [{ id: `u:${recipient}`, name: "—", userId: recipient }],
            extKey: `lm-pending:${String(member.id ?? "")}`,
            push: true,
          });
        } catch (e) {
          console.warn("[league member pending] inbox message failed:", (e as Error).message);
        }
        return;
      }
      const link = "/leagues";
      try {
        await sql`INSERT INTO notifications (user_id, type, title, message, link, read, created_by_id) VALUES (${recipient}, 'info', ${title}, ${body}, ${link}, FALSE, ${actorId ?? recipient})`;
      } catch { /* best-effort */ }
      if (email) {
        try {
          const base = env.PUBLIC_APP_URL.replace(/\/+$/, "");
          await sendEmail({ to: email, subject: title, html: `<p>${escapeHtml(body)}</p><p><a href="${base}${link}">${escapeHtml(leagueName)}</a></p>` });
        } catch { /* best-effort */ }
      }
    } catch { /* best-effort */ }
  };
  try { waitUntil(job()); } catch { await job(); }
}
