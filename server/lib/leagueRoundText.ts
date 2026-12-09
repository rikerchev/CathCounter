// v6.081 — the notices about a request of a league to a water body (server/lib/leagueRound.ts): push + e-mail + the text kept in the inbox.
// Language of the recipient (users.language; bg when it is not known). Placeholders: {league} {wb} {round} {n} {period} {asked} {boxes}
// {sectors} {note} ({note} is ' "text"' or empty). The same texts are in the client: src/lib/translations/lr81.js (generated from here).
export interface LeagueRoundText {
  reqTitle: string;
  reqBody: string;
  reqBodyBoxes: string; // v6.084 - the organizer has reserved boxes: the owner only confirms the places and the date
  ansTitle: string;
  offerBody: string;
  counterBody: string;
  declBody: string;
  accTitle: string;
  accBody: string;
}

export const LEAGUE_ROUND_TEXT: Record<string, LeagueRoundText> = {
  "bg": {
    "reqTitle": "Заявка за кръг от лига",
    "reqBody": "{league} иска да ползва {wb} за кръг {round}: {n} състезатели, {period}.{note} Отговорете в „CatchCount League“ — върнете наличните сектори и боксове или предложете друга дата.",
    "reqBodyBoxes": "{league} зае {boxes} бокса в {sectors} сектора на {wb} за кръг {round}: {period}.{note} Потвърдете местата и датата в „CatchCount League“, предложете друга дата или откажете.",
    "ansTitle": "Отговор на заявка за кръг от лига",
    "offerBody": "{wb} потвърди заявката за кръг {round} на {league} ({period}): {boxes} бокса в {sectors} сектора.{note} Приемете предложението в „CatchCount League“.",
    "counterBody": "{wb} предлага друга дата за кръг {round} на {league}: {period} (поискано: {asked}). Налични: {boxes} бокса в {sectors} сектора.{note} Приемете или откажете в „CatchCount League“.",
    "declBody": "{wb} отказа заявката за кръг {round} на {league} ({asked}).{note}",
    "accTitle": "Кръгът от лига е потвърден",
    "accBody": "{league} прие предложението ви за кръг {round} на {wb} ({period}). Състезанието се създава от организатора на лигата."
  },
  "en": {
    "reqTitle": "Request for a league round",
    "reqBody": "{league} wants to use {wb} for round {round}: {n} competitors, {period}.{note} Reply in “CatchCount League” — return the sectors and boxes you have available or suggest another date.",
    "reqBodyBoxes": "{league} reserved {boxes} boxes in {sectors} sectors at {wb} for round {round}: {period}.{note} Confirm the places and the date in “CatchCount League”, suggest another date or decline.",
    "ansTitle": "Answer to a league round request",
    "offerBody": "{wb} confirmed the request for round {round} of {league} ({period}): {boxes} boxes in {sectors} sectors.{note} Accept the offer in “CatchCount League”.",
    "counterBody": "{wb} suggests another date for round {round} of {league}: {period} (requested: {asked}). Available: {boxes} boxes in {sectors} sectors.{note} Accept or decline in “CatchCount League”.",
    "declBody": "{wb} declined the request for round {round} of {league} ({asked}).{note}",
    "accTitle": "League round confirmed",
    "accBody": "{league} accepted your offer for round {round} at {wb} ({period}). The competition is created by the organizer of the league."
  },
  "cs": {
    "reqTitle": "Žádost o kolo ligy",
    "reqBody": "{league} chce využít {wb} pro kolo {round}: {n} závodníků, {period}.{note} Odpovězte v „CatchCount League“ — vraťte dostupné sektory a boxy nebo navrhněte jiný termín.",
    "reqBodyBoxes": "{league} zarezervovala {boxes} boxů v {sectors} sektorech na {wb} pro kolo {round}: {period}.{note} Potvrďte místa a termín v „CatchCount League“, navrhněte jiný termín nebo odmítněte.",
    "ansTitle": "Odpověď na žádost o kolo ligy",
    "offerBody": "{wb} potvrdil žádost o kolo {round} ligy {league} ({period}): {boxes} boxů v {sectors} sektorech.{note} Přijměte nabídku v „CatchCount League“.",
    "counterBody": "{wb} navrhuje jiný termín pro kolo {round} ligy {league}: {period} (požadováno: {asked}). K dispozici: {boxes} boxů v {sectors} sektorech.{note} Přijměte nebo odmítněte v „CatchCount League“.",
    "declBody": "{wb} odmítl žádost o kolo {round} ligy {league} ({asked}).{note}",
    "accTitle": "Kolo ligy potvrzeno",
    "accBody": "{league} přijala vaši nabídku pro kolo {round} na {wb} ({period}). Závod vytvoří organizátor ligy."
  },
  "de": {
    "reqTitle": "Anfrage für eine Ligarunde",
    "reqBody": "{league} möchte {wb} für Runde {round} nutzen: {n} Teilnehmer, {period}.{note} Antworten Sie in „CatchCount League“ — nennen Sie die verfügbaren Sektoren und Boxen oder schlagen Sie ein anderes Datum vor.",
    "reqBodyBoxes": "{league} hat {boxes} Boxen in {sectors} Sektoren bei {wb} für Runde {round} reserviert: {period}.{note} Bestätigen Sie die Plätze und das Datum in „CatchCount League“, schlagen Sie ein anderes Datum vor oder lehnen Sie ab.",
    "ansTitle": "Antwort auf eine Ligarunden-Anfrage",
    "offerBody": "{wb} hat die Anfrage für Runde {round} von {league} bestätigt ({period}): {boxes} Boxen in {sectors} Sektoren.{note} Nehmen Sie das Angebot in „CatchCount League“ an.",
    "counterBody": "{wb} schlägt ein anderes Datum für Runde {round} von {league} vor: {period} (angefragt: {asked}). Verfügbar: {boxes} Boxen in {sectors} Sektoren.{note} Nehmen Sie in „CatchCount League“ an oder lehnen Sie ab.",
    "declBody": "{wb} hat die Anfrage für Runde {round} von {league} abgelehnt ({asked}).{note}",
    "accTitle": "Ligarunde bestätigt",
    "accBody": "{league} hat Ihr Angebot für Runde {round} bei {wb} ({period}) angenommen. Der Wettbewerb wird vom Veranstalter der Liga erstellt."
  },
  "es": {
    "reqTitle": "Solicitud de una jornada de liga",
    "reqBody": "{league} quiere usar {wb} para la jornada {round}: {n} participantes, {period}.{note} Responda en «CatchCount League»: indique los sectores y boxes disponibles o proponga otra fecha.",
    "reqBodyBoxes": "{league} ha reservado {boxes} boxes en {sectors} sectores en {wb} para la jornada {round}: {period}.{note} Confirme los puestos y la fecha en «CatchCount League», proponga otra fecha o rechace.",
    "ansTitle": "Respuesta a la solicitud de jornada de liga",
    "offerBody": "{wb} confirmó la solicitud de la jornada {round} de {league} ({period}): {boxes} boxes en {sectors} sectores.{note} Acepte la oferta en «CatchCount League».",
    "counterBody": "{wb} propone otra fecha para la jornada {round} de {league}: {period} (solicitada: {asked}). Disponibles: {boxes} boxes en {sectors} sectores.{note} Acepte o rechace en «CatchCount League».",
    "declBody": "{wb} rechazó la solicitud de la jornada {round} de {league} ({asked}).{note}",
    "accTitle": "Jornada de liga confirmada",
    "accBody": "{league} aceptó su oferta para la jornada {round} en {wb} ({period}). El concurso lo crea el organizador de la liga."
  },
  "fr": {
    "reqTitle": "Demande pour une manche de ligue",
    "reqBody": "{league} souhaite utiliser {wb} pour la manche {round} : {n} concurrents, {period}.{note} Répondez dans « CatchCount League » — indiquez les secteurs et boxes disponibles ou proposez une autre date.",
    "reqBodyBoxes": "{league} a réservé {boxes} postes dans {sectors} secteurs sur {wb} pour la manche {round} : {period}.{note} Confirmez les places et la date dans « CatchCount League », proposez une autre date ou refusez.",
    "ansTitle": "Réponse à une demande de manche de ligue",
    "offerBody": "{wb} a confirmé la demande pour la manche {round} de {league} ({period}) : {boxes} boxes dans {sectors} secteurs.{note} Acceptez l’offre dans « CatchCount League ».",
    "counterBody": "{wb} propose une autre date pour la manche {round} de {league} : {period} (demandé : {asked}). Disponibles : {boxes} boxes dans {sectors} secteurs.{note} Acceptez ou refusez dans « CatchCount League ».",
    "declBody": "{wb} a refusé la demande pour la manche {round} de {league} ({asked}).{note}",
    "accTitle": "Manche de ligue confirmée",
    "accBody": "{league} a accepté votre offre pour la manche {round} à {wb} ({period}). La compétition est créée par l’organisateur de la ligue."
  },
  "hu": {
    "reqTitle": "Kérés egy ligafordulóra",
    "reqBody": "A(z) {league} a(z) {wb} vízterületet szeretné használni a(z) {round}. fordulóhoz: {n} versenyző, {period}.{note} Válaszoljon a „CatchCount League” részben — küldje vissza a rendelkezésre álló szektorokat és boxokat, vagy javasoljon másik dátumot.",
    "reqBodyBoxes": "A(z) {league} lefoglalt {boxes} boxot {sectors} szektorban a(z) {wb} vízterületen a(z) {round}. fordulóra: {period}.{note} Erősítse meg a helyeket és a dátumot a „CatchCount League” részben, javasoljon másik dátumot, vagy utasítsa el.",
    "ansTitle": "Válasz a ligafordulóra vonatkozó kérésre",
    "offerBody": "A(z) {wb} visszaigazolta a(z) {league} {round}. fordulójára vonatkozó kérést ({period}): {boxes} box {sectors} szektorban.{note} Fogadja el az ajánlatot a „CatchCount League” részben.",
    "counterBody": "A(z) {wb} másik dátumot javasol a(z) {league} {round}. fordulójához: {period} (kért: {asked}). Elérhető: {boxes} box {sectors} szektorban.{note} Fogadja el vagy utasítsa el a „CatchCount League” részben.",
    "declBody": "A(z) {wb} elutasította a(z) {league} {round}. fordulójára vonatkozó kérést ({asked}).{note}",
    "accTitle": "Ligaforduló megerősítve",
    "accBody": "A(z) {league} elfogadta az ajánlatát a(z) {round}. fordulóra a(z) {wb} vízterületen ({period}). A versenyt a liga szervezője hozza létre."
  },
  "it": {
    "reqTitle": "Richiesta per una prova di lega",
    "reqBody": "{league} vuole usare {wb} per la prova {round}: {n} concorrenti, {period}.{note} Rispondi in «CatchCount League»: indica i settori e i box disponibili o proponi un’altra data.",
    "reqBodyBoxes": "{league} ha prenotato {boxes} postazioni in {sectors} settori su {wb} per la prova {round}: {period}.{note} Conferma i posti e la data in «CatchCount League», proponi un’altra data o rifiuta.",
    "ansTitle": "Risposta alla richiesta per una prova di lega",
    "offerBody": "{wb} ha confermato la richiesta per la prova {round} di {league} ({period}): {boxes} box in {sectors} settori.{note} Accetta l’offerta in «CatchCount League».",
    "counterBody": "{wb} propone un’altra data per la prova {round} di {league}: {period} (richiesta: {asked}). Disponibili: {boxes} box in {sectors} settori.{note} Accetta o rifiuta in «CatchCount League».",
    "declBody": "{wb} ha rifiutato la richiesta per la prova {round} di {league} ({asked}).{note}",
    "accTitle": "Prova di lega confermata",
    "accBody": "{league} ha accettato la tua offerta per la prova {round} a {wb} ({period}). La gara viene creata dall’organizzatore della lega."
  },
  "mk": {
    "reqTitle": "Барање за коло од лига",
    "reqBody": "{league} сака да го користи {wb} за коло {round}: {n} натпреварувачи, {period}.{note} Одговорете во „CatchCount League“ — вратете ги достапните сектори и боксови или предложете друг датум.",
    "reqBodyBoxes": "{league} резервираше {boxes} боксови во {sectors} сектори на {wb} за коло {round}: {period}.{note} Потврдете ги местата и датумот во „CatchCount League“, предложете друг датум или одбијте.",
    "ansTitle": "Одговор на барање за коло од лига",
    "offerBody": "{wb} го потврди барањето за коло {round} на {league} ({period}): {boxes} боксови во {sectors} сектори.{note} Прифатете ја понудата во „CatchCount League“.",
    "counterBody": "{wb} предлага друг датум за коло {round} на {league}: {period} (побарано: {asked}). Достапни: {boxes} боксови во {sectors} сектори.{note} Прифатете или одбијте во „CatchCount League“.",
    "declBody": "{wb} го одби барањето за коло {round} на {league} ({asked}).{note}",
    "accTitle": "Колото од лигата е потврдено",
    "accBody": "{league} ја прифати вашата понуда за коло {round} на {wb} ({period}). Натпреварот го создава организаторот на лигата."
  },
  "nl": {
    "reqTitle": "Aanvraag voor een competitieronde",
    "reqBody": "{league} wil {wb} gebruiken voor ronde {round}: {n} deelnemers, {period}.{note} Antwoord in “CatchCount League” — geef de beschikbare sectoren en boxen door of stel een andere datum voor.",
    "reqBodyBoxes": "{league} heeft {boxes} boxen in {sectors} sectoren bij {wb} gereserveerd voor ronde {round}: {period}.{note} Bevestig de plaatsen en de datum in “CatchCount League”, stel een andere datum voor of wijs af.",
    "ansTitle": "Antwoord op een aanvraag voor een competitieronde",
    "offerBody": "{wb} heeft de aanvraag voor ronde {round} van {league} bevestigd ({period}): {boxes} boxen in {sectors} sectoren.{note} Accepteer het aanbod in “CatchCount League”.",
    "counterBody": "{wb} stelt een andere datum voor ronde {round} van {league} voor: {period} (gevraagd: {asked}). Beschikbaar: {boxes} boxen in {sectors} sectoren.{note} Accepteer of weiger in “CatchCount League”.",
    "declBody": "{wb} heeft de aanvraag voor ronde {round} van {league} afgewezen ({asked}).{note}",
    "accTitle": "Competitieronde bevestigd",
    "accBody": "{league} heeft uw aanbod voor ronde {round} bij {wb} ({period}) geaccepteerd. De wedstrijd wordt gemaakt door de organisator van de competitie."
  },
  "pl": {
    "reqTitle": "Zapytanie o rundę ligi",
    "reqBody": "{league} chce skorzystać z {wb} w rundzie {round}: {n} zawodników, {period}.{note} Odpowiedz w „CatchCount League” — podaj dostępne sektory i boksy lub zaproponuj inny termin.",
    "reqBodyBoxes": "{league} zarezerwowała {boxes} stanowisk w {sectors} sektorach na {wb} na rundę {round}: {period}.{note} Potwierdź miejsca i termin w „CatchCount League”, zaproponuj inny termin lub odrzuć.",
    "ansTitle": "Odpowiedź na zapytanie o rundę ligi",
    "offerBody": "{wb} potwierdził zapytanie o rundę {round} ligi {league} ({period}): {boxes} boksów w {sectors} sektorach.{note} Zaakceptuj ofertę w „CatchCount League”.",
    "counterBody": "{wb} proponuje inny termin rundy {round} ligi {league}: {period} (zapytanie: {asked}). Dostępne: {boxes} boksów w {sectors} sektorach.{note} Zaakceptuj lub odrzuć w „CatchCount League”.",
    "declBody": "{wb} odrzucił zapytanie o rundę {round} ligi {league} ({asked}).{note}",
    "accTitle": "Runda ligi potwierdzona",
    "accBody": "{league} przyjęła Twoją ofertę na rundę {round} w {wb} ({period}). Zawody tworzy organizator ligi."
  },
  "ro": {
    "reqTitle": "Cerere pentru o etapă de ligă",
    "reqBody": "{league} dorește să folosească {wb} pentru etapa {round}: {n} concurenți, {period}.{note} Răspundeți în „CatchCount League” — returnați sectoarele și boxele disponibile sau propuneți altă dată.",
    "reqBodyBoxes": "{league} a rezervat {boxes} boxe în {sectors} sectoare la {wb} pentru etapa {round}: {period}.{note} Confirmați locurile și data în „CatchCount League”, propuneți altă dată sau refuzați.",
    "ansTitle": "Răspuns la cererea pentru o etapă de ligă",
    "offerBody": "{wb} a confirmat cererea pentru etapa {round} a {league} ({period}): {boxes} boxe în {sectors} sectoare.{note} Acceptați oferta în „CatchCount League”.",
    "counterBody": "{wb} propune altă dată pentru etapa {round} a {league}: {period} (cerută: {asked}). Disponibile: {boxes} boxe în {sectors} sectoare.{note} Acceptați sau refuzați în „CatchCount League”.",
    "declBody": "{wb} a refuzat cererea pentru etapa {round} a {league} ({asked}).{note}",
    "accTitle": "Etapă de ligă confirmată",
    "accBody": "{league} a acceptat oferta dvs. pentru etapa {round} la {wb} ({period}). Concursul este creat de organizatorul ligii."
  },
  "ru": {
    "reqTitle": "Заявка на этап лиги",
    "reqBody": "{league} хочет использовать {wb} для этапа {round}: {n} участников, {period}.{note} Ответьте в «CatchCount League» — укажите доступные секторы и боксы или предложите другую дату.",
    "reqBodyBoxes": "{league} забронировала {boxes} боксов в {sectors} секторах на {wb} для этапа {round}: {period}.{note} Подтвердите места и дату в «CatchCount League», предложите другую дату или откажите.",
    "ansTitle": "Ответ на заявку на этап лиги",
    "offerBody": "{wb} подтвердил заявку на этап {round} лиги {league} ({period}): {boxes} боксов в {sectors} секторах.{note} Примите предложение в «CatchCount League».",
    "counterBody": "{wb} предлагает другую дату для этапа {round} лиги {league}: {period} (запрошено: {asked}). Доступно: {boxes} боксов в {sectors} секторах.{note} Примите или откажитесь в «CatchCount League».",
    "declBody": "{wb} отклонил заявку на этап {round} лиги {league} ({asked}).{note}",
    "accTitle": "Этап лиги подтверждён",
    "accBody": "{league} приняла ваше предложение на этап {round} на {wb} ({period}). Соревнование создаёт организатор лиги."
  },
  "sk": {
    "reqTitle": "Žiadosť o kolo ligy",
    "reqBody": "{league} chce využiť {wb} pre kolo {round}: {n} pretekárov, {period}.{note} Odpovedzte v „CatchCount League“ — vráťte dostupné sektory a boxy alebo navrhnite iný termín.",
    "reqBodyBoxes": "{league} zarezervovala {boxes} boxov v {sectors} sektoroch na {wb} pre kolo {round}: {period}.{note} Potvrďte miesta a termín v „CatchCount League“, navrhnite iný termín alebo odmietnite.",
    "ansTitle": "Odpoveď na žiadosť o kolo ligy",
    "offerBody": "{wb} potvrdil žiadosť o kolo {round} ligy {league} ({period}): {boxes} boxov v {sectors} sektoroch.{note} Prijmite ponuku v „CatchCount League“.",
    "counterBody": "{wb} navrhuje iný termín pre kolo {round} ligy {league}: {period} (požadované: {asked}). K dispozícii: {boxes} boxov v {sectors} sektoroch.{note} Prijmite alebo odmietnite v „CatchCount League“.",
    "declBody": "{wb} odmietol žiadosť o kolo {round} ligy {league} ({asked}).{note}",
    "accTitle": "Kolo ligy potvrdené",
    "accBody": "{league} prijala vašu ponuku pre kolo {round} na {wb} ({period}). Preteky vytvorí organizátor ligy."
  },
  "sr": {
    "reqTitle": "Zahtev za kolo lige",
    "reqBody": "{league} želi da koristi {wb} za kolo {round}: {n} takmičara, {period}.{note} Odgovorite u „CatchCount League“ — vratite dostupne sektore i bokseve ili predložite drugi datum.",
    "reqBodyBoxes": "{league} je rezervisala {boxes} boksova u {sectors} sektora na {wb} za kolo {round}: {period}.{note} Potvrdite mesta i datum u „CatchCount League“, predložite drugi datum ili odbijte.",
    "ansTitle": "Odgovor na zahtev za kolo lige",
    "offerBody": "{wb} je potvrdio zahtev za kolo {round} lige {league} ({period}): {boxes} boksova u {sectors} sektora.{note} Prihvatite ponudu u „CatchCount League“.",
    "counterBody": "{wb} predlaže drugi datum za kolo {round} lige {league}: {period} (traženo: {asked}). Dostupno: {boxes} boksova u {sectors} sektora.{note} Prihvatite ili odbijte u „CatchCount League“.",
    "declBody": "{wb} je odbio zahtev za kolo {round} lige {league} ({asked}).{note}",
    "accTitle": "Kolo lige potvrđeno",
    "accBody": "{league} je prihvatila vašu ponudu za kolo {round} na {wb} ({period}). Takmičenje kreira organizator lige."
  },
  "tr": {
    "reqTitle": "Lig turu talebi",
    "reqBody": "{league}, {round}. tur için {wb} alanını kullanmak istiyor: {n} yarışmacı, {period}.{note} “CatchCount League” bölümünde yanıtlayın — uygun sektör ve boxları bildirin veya başka bir tarih önerin.",
    "reqBodyBoxes": "{league}, {round}. tur için {wb} alanında {sectors} sektörde {boxes} boks ayırdı: {period}.{note} “CatchCount League” bölümünde yerleri ve tarihi onaylayın, başka bir tarih önerin veya reddedin.",
    "ansTitle": "Lig turu talebine yanıt",
    "offerBody": "{wb}, {league} ligi {round}. tur talebini onayladı ({period}): {sectors} sektörde {boxes} box.{note} Teklifi “CatchCount League” bölümünde kabul edin.",
    "counterBody": "{wb}, {league} ligi {round}. tur için başka bir tarih öneriyor: {period} (istenen: {asked}). Uygun: {sectors} sektörde {boxes} box.{note} “CatchCount League” bölümünde kabul edin veya reddedin.",
    "declBody": "{wb}, {league} ligi {round}. tur talebini reddetti ({asked}).{note}",
    "accTitle": "Lig turu onaylandı",
    "accBody": "{league}, {wb} alanındaki {round}. tur teklifinizi kabul etti ({period}). Yarışmayı lig organizatörü oluşturur."
  },
  "uk": {
    "reqTitle": "Заявка на етап ліги",
    "reqBody": "{league} хоче використати {wb} для етапу {round}: {n} учасників, {period}.{note} Дайте відповідь у «CatchCount League» — вкажіть доступні сектори й бокси або запропонуйте іншу дату.",
    "reqBodyBoxes": "{league} забронювала {boxes} боксів у {sectors} секторах на {wb} для етапу {round}: {period}.{note} Підтвердьте місця й дату в «CatchCount League», запропонуйте іншу дату або відхиліть.",
    "ansTitle": "Відповідь на заявку на етап ліги",
    "offerBody": "{wb} підтвердив заявку на етап {round} ліги {league} ({period}): {boxes} боксів у {sectors} секторах.{note} Прийміть пропозицію в «CatchCount League».",
    "counterBody": "{wb} пропонує іншу дату для етапу {round} ліги {league}: {period} (запитано: {asked}). Доступно: {boxes} боксів у {sectors} секторах.{note} Прийміть або відхиліть у «CatchCount League».",
    "declBody": "{wb} відхилив заявку на етап {round} ліги {league} ({asked}).{note}",
    "accTitle": "Етап ліги підтверджено",
    "accBody": "{league} прийняла вашу пропозицію на етап {round} на {wb} ({period}). Змагання створює організатор ліги."
  }
};

export function leagueRoundText(language: string | null | undefined): LeagueRoundText {
  const code = String(language || "").toLowerCase().slice(0, 2);
  return LEAGUE_ROUND_TEXT[code] || LEAGUE_ROUND_TEXT.bg;
}

export function fillRoundText(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => (k in vars ? vars[k] : ""));
}
