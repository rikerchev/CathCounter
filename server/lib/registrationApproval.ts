import { waitUntil } from "@vercel/functions";
import { sql } from "../db.js";
import { env } from "../env.js";
import { sendEmail } from "./email.js";
import { escapeHtml, mailLangFor } from "./competitionMailText.js";
import { reserveTextFor } from "./reserveMailText.js";
import { checkPhone } from "./phone.js";

// v6.091 — approval of the registrations of a competition by its organizer (a club / an association that wants its own members first).
//  - Competition.approval_mode = "manual": every new registration of an ordinary user is "pending" (CompetitionRegistration.approval) - it
//    takes no place, it is NOT visible to the other users (only to the one who registered, the organizer and the administrator);
//  - Competition.member_list (JSON [{ name, phone }]): the members of the club. A member who registers is approved at once and the places of the
//    members who have not registered yet are held for them (the others can take the rest of the main list, then the reserves);
//  - the organizer approves (main list while it is not full, else the reserves) or declines; a decline when all the places are taken tells
//    the participant that the places are taken. A declined registration is kept as cancelled (approval "rejected").
// The pure rules are here (tested without a database); the notices are an in-app notice + an e-mail, like the reserve promotion.

export const MAX_PENDING = 300;
export const MAX_MEMBERS = 500;

export interface Member { name: string; phone: string }

const digitsOf = (v: unknown): string => String(v ?? "").replace(/\D+/g, "");

/** The phone as one comparable text: the international form when it is a real number, else only its digits. */
export function phoneKey(v: unknown): string {
  const raw = String(v ?? "").trim();
  if (!raw) return "";
  try {
    const c = checkPhone(raw);
    if (c.ok) return digitsOf((c as { e164: string }).e164);
  } catch { /* not a number we can read */ }
  return digitsOf(raw);
}

/** The member list as saved by the organizer ([{ name, phone }] as JSON or an array); bad entries are left out. */
export function parseMembers(raw: unknown): Member[] {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try { v = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  const out: Member[] = [];
  for (const m of v) {
    if (!m || typeof m !== "object") continue;
    const name = String((m as any).name ?? "").trim().slice(0, 120);
    const phone = String((m as any).phone ?? "").trim().slice(0, 40);
    if (!name && !phoneKey(phone)) continue;
    out.push({ name, phone });
    if (out.length >= MAX_MEMBERS) break;
  }
  return out;
}

const sameName = (a: unknown, b: unknown): boolean => {
  const x = String(a ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const y = String(b ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return !!x && x === y;
};

/** Is the registrant on the list? By the phone when the member has one, else by the name. */
export function matchesMember(m: Member, name: unknown, phone: unknown): boolean {
  const pk = phoneKey(m.phone);
  if (pk) return phoneKey(phone) === pk;
  return sameName(m.name, name);
}
export const isMember = (members: Member[], name: unknown, phone: unknown): boolean => members.some((m) => matchesMember(m, name, phone));

/** The places that are still held for members: those on the list that have no approved registration yet. */
export function heldForMembers(members: Member[], approved: { name: unknown; phone: unknown }[]): number {
  return members.filter((m) => !approved.some((r) => matchesMember(m, r.name, r.phone))).length;
}

/**
 * Which list a registrant gets: "main", "reserve" or null (no free place).
 * `hold` = places held for members who have not registered; a member may use them, the others only what is left.
 */
export function decideSlot(a: { max: number; maxReserves: number; main: number; reserve: number; hold: number; member: boolean }): "main" | "reserve" | null {
  const limitMain = a.member ? a.max : Math.max(0, a.max - Math.max(0, a.hold));
  if (a.main < limitMain) return "main";
  if (a.reserve < a.maxReserves) return "reserve";
  return null;
}

export type ApprovalEvent = "okMain" | "okReserve" | "no" | "full";

// [subject of "approved", body "main list", body "reserve list", subject "declined", body "declined", subject "places taken", body "places taken"]
// {t} = title of the competition, {n} = name of the participant
const TEXT: Record<string, string[]> = {
  bg: ["Записването е одобрено — {t}", "Записването на {n} за „{t}“ е одобрено от организатора. Вие сте в основния списък.", "Записването на {n} за „{t}“ е одобрено от организатора. Вие сте в списъка с резерви.", "Записването не е одобрено — {t}", "Организаторът не одобри записването на {n} за „{t}“.", "Местата са заети — {t}", "Всички места в „{t}“ са заети и записването на {n} не може да бъде одобрено."],
  en: ["Registration approved — {t}", "The registration of {n} for \"{t}\" was approved by the organizer. You are on the main list.", "The registration of {n} for \"{t}\" was approved by the organizer. You are on the reserve list.", "Registration not approved — {t}", "The organizer did not approve the registration of {n} for \"{t}\".", "No places left — {t}", "All the places in \"{t}\" are taken, so the registration of {n} cannot be approved."],
  cs: ["Registrace schválena — {t}", "Registraci {n} do soutěže „{t}“ schválil organizátor. Jste v hlavním seznamu.", "Registraci {n} do soutěže „{t}“ schválil organizátor. Jste v seznamu náhradníků.", "Registrace neschválena — {t}", "Organizátor neschválil registraci {n} do soutěže „{t}“.", "Místa jsou obsazena — {t}", "Všechna místa v soutěži „{t}“ jsou obsazena, registraci {n} nelze schválit."],
  de: ["Anmeldung bestätigt — {t}", "Die Anmeldung von {n} für „{t}“ wurde vom Veranstalter bestätigt. Sie stehen auf der Hauptliste.", "Die Anmeldung von {n} für „{t}“ wurde vom Veranstalter bestätigt. Sie stehen auf der Reserveliste.", "Anmeldung nicht bestätigt — {t}", "Der Veranstalter hat die Anmeldung von {n} für „{t}“ nicht bestätigt.", "Keine Plätze mehr — {t}", "Alle Plätze in „{t}“ sind vergeben, die Anmeldung von {n} kann nicht bestätigt werden."],
  es: ["Inscripción aprobada — {t}", "El organizador aprobó la inscripción de {n} en «{t}». Estás en la lista principal.", "El organizador aprobó la inscripción de {n} en «{t}». Estás en la lista de reserva.", "Inscripción no aprobada — {t}", "El organizador no aprobó la inscripción de {n} en «{t}».", "Plazas agotadas — {t}", "Todas las plazas de «{t}» están ocupadas, por lo que la inscripción de {n} no se puede aprobar."],
  fr: ["Inscription approuvée — {t}", "L'organisateur a approuvé l'inscription de {n} à « {t} ». Vous êtes sur la liste principale.", "L'organisateur a approuvé l'inscription de {n} à « {t} ». Vous êtes sur la liste de réserve.", "Inscription non approuvée — {t}", "L'organisateur n'a pas approuvé l'inscription de {n} à « {t} ».", "Plus de places — {t}", "Toutes les places de « {t} » sont prises, l'inscription de {n} ne peut pas être approuvée."],
  hu: ["Jelentkezés jóváhagyva — {t}", "A szervező jóváhagyta {n} jelentkezését a(z) „{t}” versenyre. Ön a fő listán van.", "A szervező jóváhagyta {n} jelentkezését a(z) „{t}” versenyre. Ön a tartalék listán van.", "Jelentkezés nem jóváhagyva — {t}", "A szervező nem hagyta jóvá {n} jelentkezését a(z) „{t}” versenyre.", "Elfogytak a helyek — {t}", "A(z) „{t}” verseny minden helye betelt, {n} jelentkezése nem hagyható jóvá."],
  it: ["Iscrizione approvata — {t}", "L'organizzatore ha approvato l'iscrizione di {n} a «{t}». Sei nella lista principale.", "L'organizzatore ha approvato l'iscrizione di {n} a «{t}». Sei nella lista di riserva.", "Iscrizione non approvata — {t}", "L'organizzatore non ha approvato l'iscrizione di {n} a «{t}».", "Posti esauriti — {t}", "Tutti i posti di «{t}» sono occupati, l'iscrizione di {n} non può essere approvata."],
  mk: ["Пријавата е одобрена — {t}", "Организаторот ја одобри пријавата на {n} за „{t}“. Вие сте во главната листа.", "Организаторот ја одобри пријавата на {n} за „{t}“. Вие сте во листата на резерви.", "Пријавата не е одобрена — {t}", "Организаторот не ја одобри пријавата на {n} за „{t}“.", "Местата се зафатени — {t}", "Сите места во „{t}“ се зафатени и пријавата на {n} не може да се одобри."],
  nl: ["Aanmelding goedgekeurd — {t}", "De organisator heeft de aanmelding van {n} voor „{t}” goedgekeurd. Je staat op de hoofdlijst.", "De organisator heeft de aanmelding van {n} voor „{t}” goedgekeurd. Je staat op de reservelijst.", "Aanmelding niet goedgekeurd — {t}", "De organisator heeft de aanmelding van {n} voor „{t}” niet goedgekeurd.", "Geen plaatsen meer — {t}", "Alle plaatsen in „{t}” zijn bezet, dus de aanmelding van {n} kan niet worden goedgekeurd."],
  pl: ["Zgłoszenie zatwierdzone — {t}", "Organizator zatwierdził zgłoszenie {n} do zawodów „{t}”. Jesteś na liście głównej.", "Organizator zatwierdził zgłoszenie {n} do zawodów „{t}”. Jesteś na liście rezerwowej.", "Zgłoszenie niezatwierdzone — {t}", "Organizator nie zatwierdził zgłoszenia {n} do zawodów „{t}”.", "Brak wolnych miejsc — {t}", "Wszystkie miejsca w zawodach „{t}” są zajęte, zgłoszenia {n} nie można zatwierdzić."],
  ro: ["Înscriere aprobată — {t}", "Organizatorul a aprobat înscrierea lui {n} la „{t}”. Ești pe lista principală.", "Organizatorul a aprobat înscrierea lui {n} la „{t}”. Ești pe lista de rezerve.", "Înscriere neaprobată — {t}", "Organizatorul nu a aprobat înscrierea lui {n} la „{t}”.", "Locurile sunt ocupate — {t}", "Toate locurile din „{t}” sunt ocupate, înscrierea lui {n} nu poate fi aprobată."],
  ru: ["Заявка одобрена — {t}", "Организатор одобрил заявку {n} на «{t}». Вы в основном списке.", "Организатор одобрил заявку {n} на «{t}». Вы в списке резерва.", "Заявка не одобрена — {t}", "Организатор не одобрил заявку {n} на «{t}».", "Мест нет — {t}", "Все места в «{t}» заняты, заявку {n} нельзя одобрить."],
  sk: ["Registrácia schválená — {t}", "Organizátor schválil registráciu {n} do súťaže „{t}“. Ste v hlavnom zozname.", "Organizátor schválil registráciu {n} do súťaže „{t}“. Ste v zozname náhradníkov.", "Registrácia neschválená — {t}", "Organizátor neschválil registráciu {n} do súťaže „{t}“.", "Miesta sú obsadené — {t}", "Všetky miesta v súťaži „{t}“ sú obsadené, registráciu {n} nemožno schváliť."],
  sr: ["Пријава је одобрена — {t}", "Организатор је одобрио пријаву {n} за „{t}“. Ви сте на главној листи.", "Организатор је одобрио пријаву {n} за „{t}“. Ви сте на листи резерви.", "Пријава није одобрена — {t}", "Организатор није одобрио пријаву {n} за „{t}“.", "Места су попуњена — {t}", "Сва места на „{t}“ су попуњена и пријава {n} не може да се одобри."],
  tr: ["Kayıt onaylandı — {t}", "{n} için “{t}” kaydı organizatör tarafından onaylandı. Ana listedesiniz.", "{n} için “{t}” kaydı organizatör tarafından onaylandı. Yedek listesindesiniz.", "Kayıt onaylanmadı — {t}", "Organizatör {n} için “{t}” kaydını onaylamadı.", "Yerler doldu — {t}", "“{t}” yarışmasındaki tüm yerler dolu, {n} kaydı onaylanamaz."],
  uk: ["Заявку схвалено — {t}", "Організатор схвалив заявку {n} на «{t}». Ви в основному списку.", "Організатор схвалив заявку {n} на «{t}». Ви в списку резерву.", "Заявку не схвалено — {t}", "Організатор не схвалив заявку {n} на «{t}».", "Місць немає — {t}", "Усі місця в «{t}» зайняті, заявку {n} не можна схвалити."],
};

export function approvalTextFor(lang: string, event: ApprovalEvent): { subject: string; body: string } {
  const a = TEXT[lang] || TEXT.en;
  if (event === "okMain") return { subject: a[0], body: a[1] };
  if (event === "okReserve") return { subject: a[0], body: a[2] };
  if (event === "no") return { subject: a[3], body: a[4] };
  return { subject: a[5], body: a[6] };
}
export const APPROVAL_LANGUAGES = Object.keys(TEXT);

/** The notice of a decision for the participant (in-app + e-mail, in his language). Best-effort: it never fails the change that caused it. */
export async function notifyRegistration(event: ApprovalEvent, reg: { participant_name?: string | null; created_by_id?: string | null; registered_by_email?: string | null }, comp: { id: string; title?: string | null }, actorId: string | null): Promise<void> {
  const job = async () => {
    try {
      if (!reg.created_by_id || reg.created_by_id === actorId) return; // the organizer who registered somebody himself is not told about his own action
      const base = env.PUBLIC_APP_URL.replace(/\/+$/, "");
      const link = `/competitions?comp=${comp.id}`;
      let email = reg.registered_by_email || null;
      let language: string | null = null;
      let country: string | null = null;
      try {
        const u = await sql<{ email: string | null; language: string | null; last_country: string | null; country: string | null }[]>`SELECT email, language, last_country, country FROM users WHERE id = ${reg.created_by_id}`;
        if (u[0]) { email = u[0].email || email; language = u[0].language; country = u[0].country || u[0].last_country; }
      } catch {
        try {
          const u = await sql<{ email: string | null }[]>`SELECT email FROM users WHERE id = ${reg.created_by_id}`;
          if (u[0]?.email) email = u[0].email;
        } catch { /* no account data */ }
      }
      const lang = mailLangFor(language, country);
      const tx = approvalTextFor(lang, event);
      const title = String(comp.title || "");
      const subject = tx.subject.replace("{t}", title);
      const body = tx.body.replace("{t}", title).replace("{n}", reg.participant_name || "—");
      try {
        await sql`INSERT INTO notifications (user_id, type, title, message, link, read, created_by_id) VALUES (${reg.created_by_id}, 'competition', ${subject}, ${body}, ${link}, FALSE, ${actorId ?? reg.created_by_id})`;
      } catch { /* best-effort */ }
      if (email) {
        try {
          await sendEmail({ to: email, subject, html: `<p>${escapeHtml(body)}</p><p><a href="${base}${link}">${escapeHtml(reserveTextFor(lang).cta)}</a></p>` });
        } catch { /* best-effort */ }
      }
    } catch { /* best-effort */ }
  };
  try { waitUntil(job()); } catch { await job(); }
}
