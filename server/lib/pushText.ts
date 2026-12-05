// v6.012 — the text of the push notification about the pause of a race, in the language of the user (users.language;
// bg when it is not known). Same words as the banner in the app (src/lib/translations/pause6.js).
export interface PauseText { pauseTitle: string; pauseBody: string; resumeTitle: string; resumeBody: string }

export const PAUSE_TEXT: Record<string, PauseText> = {
  bg: {
    pauseTitle: "СЪСТЕЗАНИЕТО Е ПАУЗИРАНО",
    pauseBody: "Прекратете улова и изчакайте указания на организатора.",
    resumeTitle: "Състезанието е подновено",
    resumeBody: "Състезанието е подновено — може да продължите улова.",
  },
  en: {
    pauseTitle: "THE COMPETITION IS PAUSED",
    pauseBody: "Stop fishing and wait for the organizer's instructions.",
    resumeTitle: "Competition resumed",
    resumeBody: "The competition is resumed — you may fish again.",
  },
  cs: {
    pauseTitle: "SOUTĚŽ JE POZASTAVENA",
    pauseBody: "Přestaňte lovit a počkejte na pokyny pořadatele.",
    resumeTitle: "Soutěž obnovena",
    resumeBody: "Soutěž je obnovena — můžete lovit dál.",
  },
  de: {
    pauseTitle: "DER WETTBEWERB IST PAUSIERT",
    pauseBody: "Hören Sie auf zu angeln und warten Sie auf die Anweisungen des Veranstalters.",
    resumeTitle: "Wettbewerb fortgesetzt",
    resumeBody: "Der Wettbewerb wird fortgesetzt — Sie dürfen wieder angeln.",
  },
  es: {
    pauseTitle: "LA COMPETICIÓN ESTÁ EN PAUSA",
    pauseBody: "Deje de pescar y espere las instrucciones del organizador.",
    resumeTitle: "Competición reanudada",
    resumeBody: "La competición se ha reanudado: puede volver a pescar.",
  },
  fr: {
    pauseTitle: "LA COMPÉTITION EST EN PAUSE",
    pauseBody: "Cessez de pêcher et attendez les instructions de l'organisateur.",
    resumeTitle: "Compétition reprise",
    resumeBody: "La compétition a repris : vous pouvez pêcher de nouveau.",
  },
  hu: {
    pauseTitle: "A VERSENY SZÜNETEL",
    pauseBody: "Hagyja abba a horgászatot, és várja meg a szervező utasításait.",
    resumeTitle: "Verseny folytatva",
    resumeBody: "A verseny folytatódik — újra horgászhat.",
  },
  it: {
    pauseTitle: "LA GARA È IN PAUSA",
    pauseBody: "Smetti di pescare e attendi le istruzioni dell'organizzatore.",
    resumeTitle: "Gara ripresa",
    resumeBody: "La gara è ripresa: puoi tornare a pescare.",
  },
  mk: {
    pauseTitle: "НАТПРЕВАРОТ Е ПАУЗИРАН",
    pauseBody: "Престанете со риболов и почекајте упатства од организаторот.",
    resumeTitle: "Натпреварот е продолжен",
    resumeBody: "Натпреварот е продолжен — можете да продолжите со риболов.",
  },
  nl: {
    pauseTitle: "DE WEDSTRIJD IS GEPAUZEERD",
    pauseBody: "Stop met vissen en wacht op de instructies van de organisator.",
    resumeTitle: "Wedstrijd hervat",
    resumeBody: "De wedstrijd is hervat — u mag weer vissen.",
  },
  pl: {
    pauseTitle: "ZAWODY SĄ WSTRZYMANE",
    pauseBody: "Przerwij łowienie i czekaj na polecenia organizatora.",
    resumeTitle: "Zawody wznowione",
    resumeBody: "Zawody zostały wznowione — możesz łowić dalej.",
  },
  ro: {
    pauseTitle: "COMPETIȚIA ESTE PE PAUZĂ",
    pauseBody: "Încetați pescuitul și așteptați indicațiile organizatorului.",
    resumeTitle: "Competiție reluată",
    resumeBody: "Competiția a fost reluată — puteți pescui din nou.",
  },
  ru: {
    pauseTitle: "СОРЕВНОВАНИЕ НА ПАУЗЕ",
    pauseBody: "Прекратите ловлю и ждите указаний организатора.",
    resumeTitle: "Соревнование возобновлено",
    resumeBody: "Соревнование возобновлено — можно продолжать ловлю.",
  },
  sk: {
    pauseTitle: "SÚŤAŽ JE POZASTAVENÁ",
    pauseBody: "Prestaňte loviť a počkajte na pokyny organizátora.",
    resumeTitle: "Súťaž obnovená",
    resumeBody: "Súťaž je obnovená — môžete loviť ďalej.",
  },
  sr: {
    pauseTitle: "ТАКМИЧЕЊЕ ЈЕ ПАУЗИРАНО",
    pauseBody: "Прекините пецање и сачекајте упутства организатора.",
    resumeTitle: "Такмичење настављено",
    resumeBody: "Такмичење је настављено — можете да наставите са пецањем.",
  },
  tr: {
    pauseTitle: "YARIŞMA DURAKLATILDI",
    pauseBody: "Avlanmayı bırakın ve organizatörün talimatlarını bekleyin.",
    resumeTitle: "Yarışma sürdürüldü",
    resumeBody: "Yarışma sürdürüldü — yeniden avlanabilirsiniz.",
  },
  uk: {
    pauseTitle: "ЗМАГАННЯ НА ПАУЗІ",
    pauseBody: "Припиніть ловлю і чекайте вказівок організатора.",
    resumeTitle: "Змагання відновлено",
    resumeBody: "Змагання відновлено — можна продовжувати ловлю.",
  },
};

export function pauseText(language: string | null | undefined): PauseText {
  const code = String(language || "").toLowerCase().slice(0, 2);
  return PAUSE_TEXT[code] || PAUSE_TEXT.bg;
}
