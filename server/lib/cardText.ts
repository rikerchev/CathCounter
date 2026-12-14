// v6.125 — texts of the notices about subscription cards (language of the user: users.language; bg when unknown).
// Placeholders: {name} who asks, {card} the card, {wb} the water, {from}/{to} the days the card is valid (DD.MM.YYYY).
export interface CardText { reqTitle: string; reqBody: string; okTitle: string; okBody: string; noTitle: string; noBody: string }
export const CARD_TEXT: Record<string, CardText> = {
 "bg": {
  "reqTitle": "Нова заявка за абонаментна карта",
  "reqBody": "{name} иска карта „{card}“ за {wb}. Одобри или откажи в „Управление на водоеми“.",
  "okTitle": "Абонаментната карта е одобрена",
  "okBody": "Вашата карта „{card}“ за {wb} е активна от {from} до {to} (пон–пт). Резервирайте място безплатно от „Резервации“.",
  "noTitle": "Заявката за карта е отказана",
  "noBody": "Заявката ви за карта „{card}“ за {wb} не е одобрена."
 },
 "en": {
  "reqTitle": "New subscription card request",
  "reqBody": "{name} asks for the card “{card}” at {wb}. Approve or decline it in Water body management.",
  "okTitle": "Subscription card approved",
  "okBody": "Your card “{card}” at {wb} is active from {from} to {to} (Mon–Fri). Reserve a box free of charge in Reservations.",
  "noTitle": "Card request declined",
  "noBody": "Your request for the card “{card}” at {wb} was not approved."
 },
 "cs": {
  "reqTitle": "Nová žádost o permanentku",
  "reqBody": "{name} žádá o kartu „{card}“ pro {wb}. Schvalte nebo zamítněte ve správě vod.",
  "okTitle": "Permanentka schválena",
  "okBody": "Vaše karta „{card}“ pro {wb} platí od {from} do {to} (po–pá). Rezervujte box zdarma v Rezervacích.",
  "noTitle": "Žádost o kartu zamítnuta",
  "noBody": "Vaše žádost o kartu „{card}“ pro {wb} nebyla schválena."
 },
 "de": {
  "reqTitle": "Neue Anfrage für eine Abokarte",
  "reqBody": "{name} möchte die Karte „{card}“ für {wb}. Genehmigen oder lehnen Sie in der Gewässerverwaltung ab.",
  "okTitle": "Abokarte genehmigt",
  "okBody": "Ihre Karte „{card}“ für {wb} ist von {from} bis {to} gültig (Mo–Fr). Reservieren Sie kostenlos einen Platz unter Reservierungen.",
  "noTitle": "Kartenanfrage abgelehnt",
  "noBody": "Ihre Anfrage für die Karte „{card}“ für {wb} wurde nicht genehmigt."
 },
 "es": {
  "reqTitle": "Nueva solicitud de abono",
  "reqBody": "{name} solicita el abono «{card}» de {wb}. Apruébalo o recházalo en la gestión de aguas.",
  "okTitle": "Abono aprobado",
  "okBody": "Tu abono «{card}» de {wb} está activo del {from} al {to} (lun–vie). Reserva un puesto gratis en Reservas.",
  "noTitle": "Solicitud de abono rechazada",
  "noBody": "Tu solicitud del abono «{card}» de {wb} no fue aprobada."
 },
 "fr": {
  "reqTitle": "Nouvelle demande de carte d'abonnement",
  "reqBody": "{name} demande la carte « {card} » pour {wb}. Approuvez ou refusez dans la gestion des plans d'eau.",
  "okTitle": "Carte d'abonnement approuvée",
  "okBody": "Votre carte « {card} » pour {wb} est active du {from} au {to} (lun–ven). Réservez un poste gratuitement dans Réservations.",
  "noTitle": "Demande de carte refusée",
  "noBody": "Votre demande de la carte « {card} » pour {wb} n'a pas été approuvée."
 },
 "hu": {
  "reqTitle": "Új bérletkérelem",
  "reqBody": "{name} a(z) „{card}” bérletet kéri ({wb}). Hagyja jóvá vagy utasítsa el a vízkezelőben.",
  "okTitle": "Bérlet jóváhagyva",
  "okBody": "A(z) „{card}” bérlete ({wb}) {from} és {to} között érvényes (H–P). Foglaljon ingyen helyet a Foglalásoknál.",
  "noTitle": "Bérletkérelem elutasítva",
  "noBody": "A(z) „{card}” bérletre ({wb}) beadott kérelmét nem hagyták jóvá."
 },
 "it": {
  "reqTitle": "Nuova richiesta di abbonamento",
  "reqBody": "{name} chiede la tessera «{card}» per {wb}. Approva o rifiuta in Gestione specchi d'acqua.",
  "okTitle": "Abbonamento approvato",
  "okBody": "La tua tessera «{card}» per {wb} è attiva dal {from} al {to} (lun–ven). Prenota una postazione gratis in Prenotazioni.",
  "noTitle": "Richiesta di abbonamento rifiutata",
  "noBody": "La tua richiesta della tessera «{card}» per {wb} non è stata approvata."
 },
 "mk": {
  "reqTitle": "Ново барање за претплатна картичка",
  "reqBody": "{name} бара картичка „{card}“ за {wb}. Одобри или одбиј во управување со водите.",
  "okTitle": "Претплатната картичка е одобрена",
  "okBody": "Вашата картичка „{card}“ за {wb} е активна од {from} до {to} (пон–пет). Резервирајте место бесплатно во Резервации.",
  "noTitle": "Барањето за картичка е одбиено",
  "noBody": "Вашето барање за картичка „{card}“ за {wb} не е одобрено."
 },
 "nl": {
  "reqTitle": "Nieuwe aanvraag abonnementskaart",
  "reqBody": "{name} vraagt de kaart „{card}” aan voor {wb}. Keur goed of af in Waterbeheer.",
  "okTitle": "Abonnementskaart goedgekeurd",
  "okBody": "Uw kaart „{card}” voor {wb} is actief van {from} tot {to} (ma–vr). Reserveer gratis een plek bij Reserveringen.",
  "noTitle": "Kaartaanvraag afgewezen",
  "noBody": "Uw aanvraag voor de kaart „{card}” voor {wb} is niet goedgekeurd."
 },
 "pl": {
  "reqTitle": "Nowy wniosek o kartę abonamentową",
  "reqBody": "{name} prosi o kartę „{card}” dla {wb}. Zatwierdź lub odrzuć w zarządzaniu łowiskami.",
  "okTitle": "Karta abonamentowa zatwierdzona",
  "okBody": "Twoja karta „{card}” dla {wb} jest aktywna od {from} do {to} (pn–pt). Zarezerwuj stanowisko za darmo w Rezerwacjach.",
  "noTitle": "Wniosek o kartę odrzucony",
  "noBody": "Twój wniosek o kartę „{card}” dla {wb} nie został zatwierdzony."
 },
 "ro": {
  "reqTitle": "Cerere nouă de abonament",
  "reqBody": "{name} cere cardul „{card}” pentru {wb}. Aprobă sau refuză în gestionarea apelor.",
  "okTitle": "Abonament aprobat",
  "okBody": "Cardul tău „{card}” pentru {wb} este activ între {from} și {to} (lun–vin). Rezervă gratuit un loc în Rezervări.",
  "noTitle": "Cerere de abonament refuzată",
  "noBody": "Cererea ta pentru cardul „{card}” la {wb} nu a fost aprobată."
 },
 "ru": {
  "reqTitle": "Новая заявка на абонемент",
  "reqBody": "{name} просит абонемент «{card}» для {wb}. Одобрите или отклоните в управлении водоёмами.",
  "okTitle": "Абонемент одобрен",
  "okBody": "Ваш абонемент «{card}» для {wb} действует с {from} по {to} (пн–пт). Бронируйте место бесплатно в разделе «Бронирования».",
  "noTitle": "Заявка на абонемент отклонена",
  "noBody": "Ваша заявка на абонемент «{card}» для {wb} не одобрена."
 },
 "sk": {
  "reqTitle": "Nová žiadosť o permanentku",
  "reqBody": "{name} žiada o kartu „{card}“ pre {wb}. Schváľte alebo zamietnite v správe vôd.",
  "okTitle": "Permanentka schválená",
  "okBody": "Vaša karta „{card}“ pre {wb} platí od {from} do {to} (po–pi). Rezervujte box zadarmo v Rezerváciách.",
  "noTitle": "Žiadosť o kartu zamietnutá",
  "noBody": "Vaša žiadosť o kartu „{card}“ pre {wb} nebola schválená."
 },
 "sr": {
  "reqTitle": "Novi zahtev za pretplatnu kartu",
  "reqBody": "{name} traži karticu „{card}“ za {wb}. Odobrite ili odbijte u upravljanju vodama.",
  "okTitle": "Pretplatna kartica odobrena",
  "okBody": "Vaša kartica „{card}“ za {wb} važi od {from} do {to} (pon–pet). Rezervišite mesto besplatno u Rezervacijama.",
  "noTitle": "Zahtev za karticu odbijen",
  "noBody": "Vaš zahtev za karticu „{card}“ za {wb} nije odobren."
 },
 "tr": {
  "reqTitle": "Yeni abonman kartı talebi",
  "reqBody": "{name}, {wb} için “{card}” kartını istiyor. Su yönetiminden onaylayın veya reddedin.",
  "okTitle": "Abonman kartı onaylandı",
  "okBody": "{wb} için “{card}” kartınız {from} – {to} arasında geçerli (Pzt–Cum). Rezervasyonlar bölümünden ücretsiz yer ayırın.",
  "noTitle": "Kart talebi reddedildi",
  "noBody": "{wb} için “{card}” kartı talebiniz onaylanmadı."
 },
 "uk": {
  "reqTitle": "Нова заявка на абонемент",
  "reqBody": "{name} просить абонемент «{card}» для {wb}. Схваліть або відхиліть в управлінні водоймами.",
  "okTitle": "Абонемент схвалено",
  "okBody": "Ваш абонемент «{card}» для {wb} діє з {from} по {to} (пн–пт). Бронюйте місце безкоштовно в розділі «Бронювання».",
  "noTitle": "Заявку на абонемент відхилено",
  "noBody": "Вашу заявку на абонемент «{card}» для {wb} не схвалено."
 }
};
export function cardText(language: string | null | undefined): CardText {
  const code = String(language || "").toLowerCase().slice(0, 2);
  return CARD_TEXT[code] || CARD_TEXT.bg;
}
