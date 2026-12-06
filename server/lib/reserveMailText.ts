// v6.038 — the notice (in-app + e-mail) a participant gets when a place became free in a competition and he moved from
// the reserve list to the main list. 17 languages, the same way as competitionMailText.ts (the recipient's own app
// language, else the language of his country, else English). {t} = title of the competition, {n} = name of the participant.

export interface ReserveMailText {
  subject: string; // "{t}" = title
  body: string;    // "{n}", "{t}"
  cta: string;     // button text
}

export const RESERVE_MAIL: Record<string, ReserveMailText> = {
  bg: { subject: "Вие сте в основния списък — {t}", body: "Освободи се място в състезание „{t}“ и {n} премина от резервите в основния списък на участниците. Мястото е потвърдено.", cta: "Виж състезанието" },
  en: { subject: "You are on the main list — {t}", body: "A place became free in the competition \"{t}\" and {n} moved from the reserve list to the main list of participants. The place is confirmed.", cta: "Open the competition" },
  cs: { subject: "Jste v hlavním seznamu — {t}", body: "V soutěži „{t}“ se uvolnilo místo a {n} přešel/přešla ze seznamu náhradníků do hlavního seznamu účastníků. Místo je potvrzeno.", cta: "Zobrazit soutěž" },
  de: { subject: "Sie stehen auf der Hauptliste — {t}", body: "Im Wettbewerb „{t}“ wurde ein Platz frei, und {n} ist von der Reserveliste auf die Hauptliste der Teilnehmer nachgerückt. Der Platz ist bestätigt.", cta: "Wettbewerb öffnen" },
  es: { subject: "Estás en la lista principal — {t}", body: "Se ha liberado una plaza en la competición «{t}» y {n} ha pasado de la lista de reserva a la lista principal de participantes. La plaza está confirmada.", cta: "Ver la competición" },
  fr: { subject: "Vous êtes sur la liste principale — {t}", body: "Une place s'est libérée dans la compétition « {t} » et {n} est passé(e) de la liste de réserve à la liste principale des participants. La place est confirmée.", cta: "Voir la compétition" },
  hu: { subject: "Ön a fő listán van — {t}", body: "Felszabadult egy hely a(z) „{t}” versenyen, és {n} a tartalék listáról átkerült a résztvevők fő listájára. A hely megerősítve.", cta: "A verseny megnyitása" },
  it: { subject: "Sei nella lista principale — {t}", body: "Si è liberato un posto nella competizione «{t}» e {n} è passato/a dalla lista di riserva alla lista principale dei partecipanti. Il posto è confermato.", cta: "Apri la competizione" },
  mk: { subject: "Вие сте во главната листа — {t}", body: "Се ослободи место во натпреварот „{t}“ и {n} помина од резервите во главната листа на учесници. Местото е потврдено.", cta: "Погледни го натпреварот" },
  nl: { subject: "Je staat op de hoofdlijst — {t}", body: "In de wedstrijd „{t}” is een plek vrijgekomen en {n} is van de reservelijst naar de hoofdlijst van deelnemers gegaan. De plek is bevestigd.", cta: "Wedstrijd openen" },
  pl: { subject: "Jesteś na liście głównej — {t}", body: "W zawodach „{t}” zwolniło się miejsce i {n} przeszedł/przeszła z listy rezerwowej na główną listę uczestników. Miejsce jest potwierdzone.", cta: "Otwórz zawody" },
  ro: { subject: "Ești pe lista principală — {t}", body: "S-a eliberat un loc în competiția „{t}” iar {n} a trecut de pe lista de rezerve pe lista principală a participanților. Locul este confirmat.", cta: "Deschide competiția" },
  ru: { subject: "Вы в основном списке — {t}", body: "В соревновании «{t}» освободилось место, и {n} перешёл(-ла) из резерва в основной список участников. Место подтверждено.", cta: "Открыть соревнование" },
  sk: { subject: "Ste v hlavnom zozname — {t}", body: "V súťaži „{t}“ sa uvoľnilo miesto a {n} prešiel/prešla zo zoznamu náhradníkov do hlavného zoznamu účastníkov. Miesto je potvrdené.", cta: "Zobraziť súťaž" },
  sr: { subject: "Ви сте на главној листи — {t}", body: "Ослободило се место на такмичењу „{t}“ и {n} је прешао/прешла са листе резерви на главну листу учесника. Место је потврђено.", cta: "Погледај такмичење" },
  tr: { subject: "Ana listedesiniz — {t}", body: "“{t}” yarışmasında bir yer boşaldı ve {n} yedek listesinden ana katılımcı listesine geçti. Yer onaylandı.", cta: "Yarışmayı aç" },
  uk: { subject: "Ви в основному списку — {t}", body: "У змаганні «{t}» звільнилося місце, і {n} перейшов(-ла) із резерву до основного списку учасників. Місце підтверджено.", cta: "Відкрити змагання" },
};

export function reserveTextFor(lang: string): ReserveMailText {
  return RESERVE_MAIL[lang] || RESERVE_MAIL.en;
}
