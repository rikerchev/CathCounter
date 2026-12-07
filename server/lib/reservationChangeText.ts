// v6.063 — the text of the notice a person gets when the owner of a water changes the box he has reserved (renamed,
// moved on the map, removed and replaced by another box, removed and the reservation cancelled). Language of the user
// (users.language; bg when it is not known). Placeholders: {wb} water, {from} old box, {to} new box, {date} DD.MM.YYYY,
// {olddate} the day before the change (only `edited`: the owner changed one reservation by hand).
export interface ChangeText {
  title: string;
  renamed: string;
  moved: string;
  reassigned: string;
  cancelled: string;
  edited: string;
}

export const CHANGE_TEXT: Record<string, ChangeText> = {
  bg: {
    title: "Промяна по вашата резервация",
    renamed: "{wb}: вашият бокс {from} вече е с номер {to} ({date}).",
    moved: "{wb}: боксът ви {from} е преместен на картата ({date}). Вижте новото му място в „Резервации“.",
    reassigned: "{wb}: боксът ви {from} е премахнат. Новият ви бокс за {date} е {to}.",
    cancelled: "{wb}: боксът ви {from} е премахнат и резервацията за {date} е отменена.",
    edited: "{wb}: собственикът промени резервацията ви. Беше: бокс {from}, {olddate}. Сега: бокс {to}, {date}.",
  },
  en: {
    title: "Change to your reservation",
    renamed: "{wb}: your box {from} is now numbered {to} ({date}).",
    moved: "{wb}: your box {from} was moved on the map ({date}). See its new place in “Reservations”.",
    reassigned: "{wb}: your box {from} was removed. Your new box for {date} is {to}.",
    cancelled: "{wb}: your box {from} was removed and the reservation for {date} was cancelled.",
    edited: "{wb}: the owner changed your reservation. Before: box {from}, {olddate}. Now: box {to}, {date}.",
  },
  cs: {
    title: "Změna vaší rezervace",
    renamed: "{wb}: váš box {from} má nově číslo {to} ({date}).",
    moved: "{wb}: váš box {from} byl přesunut na mapě ({date}). Nové místo uvidíte v „Rezervacích“.",
    reassigned: "{wb}: váš box {from} byl odstraněn. Váš nový box na {date} je {to}.",
    cancelled: "{wb}: váš box {from} byl odstraněn a rezervace na {date} byla zrušena.",
    edited: "{wb}: majitel změnil vaši rezervaci. Dříve: box {from}, {olddate}. Nyní: box {to}, {date}.",
  },
  de: {
    title: "Änderung Ihrer Reservierung",
    renamed: "{wb}: Ihr Platz {from} hat jetzt die Nummer {to} ({date}).",
    moved: "{wb}: Ihr Platz {from} wurde auf der Karte verschoben ({date}). Den neuen Ort sehen Sie unter „Reservierungen“.",
    reassigned: "{wb}: Ihr Platz {from} wurde entfernt. Ihr neuer Platz für den {date} ist {to}.",
    cancelled: "{wb}: Ihr Platz {from} wurde entfernt und die Reservierung für den {date} wurde storniert.",
    edited: "{wb}: Der Betreiber hat Ihre Reservierung geändert. Vorher: Platz {from}, {olddate}. Jetzt: Platz {to}, {date}.",
  },
  es: {
    title: "Cambio en su reserva",
    renamed: "{wb}: su puesto {from} ahora es el número {to} ({date}).",
    moved: "{wb}: su puesto {from} se ha movido en el mapa ({date}). Vea su nueva ubicación en «Reservas».",
    reassigned: "{wb}: su puesto {from} se ha eliminado. Su nuevo puesto para el {date} es {to}.",
    cancelled: "{wb}: su puesto {from} se ha eliminado y la reserva del {date} se ha cancelado.",
    edited: "{wb}: el propietario ha modificado su reserva. Antes: puesto {from}, {olddate}. Ahora: puesto {to}, {date}.",
  },
  fr: {
    title: "Modification de votre réservation",
    renamed: "{wb} : votre poste {from} porte maintenant le numéro {to} ({date}).",
    moved: "{wb} : votre poste {from} a été déplacé sur la carte ({date}). Voyez son nouvel emplacement dans « Réservations ».",
    reassigned: "{wb} : votre poste {from} a été supprimé. Votre nouveau poste pour le {date} est {to}.",
    cancelled: "{wb} : votre poste {from} a été supprimé et la réservation du {date} a été annulée.",
    edited: "{wb} : le propriétaire a modifié votre réservation. Avant : poste {from}, {olddate}. Maintenant : poste {to}, {date}.",
  },
  hu: {
    title: "A foglalása megváltozott",
    renamed: "{wb}: a(z) {from} helye mostantól a(z) {to} számot viseli ({date}).",
    moved: "{wb}: a(z) {from} helyet áthelyezték a térképen ({date}). Az új helyet a „Foglalások” között látja.",
    reassigned: "{wb}: a(z) {from} helyet megszüntették. Az új helye {date} napjára: {to}.",
    cancelled: "{wb}: a(z) {from} helyet megszüntették, a(z) {date} napi foglalás törölve lett.",
    edited: "{wb}: a tulajdonos módosította a foglalását. Előtte: {from} hely, {olddate}. Most: {to} hely, {date}.",
  },
  it: {
    title: "Modifica della sua prenotazione",
    renamed: "{wb}: la sua postazione {from} ora ha il numero {to} ({date}).",
    moved: "{wb}: la sua postazione {from} è stata spostata sulla mappa ({date}). Veda la nuova posizione in «Prenotazioni».",
    reassigned: "{wb}: la sua postazione {from} è stata rimossa. La sua nuova postazione per il {date} è {to}.",
    cancelled: "{wb}: la sua postazione {from} è stata rimossa e la prenotazione del {date} è stata annullata.",
    edited: "{wb}: il proprietario ha modificato la sua prenotazione. Prima: postazione {from}, {olddate}. Ora: postazione {to}, {date}.",
  },
  mk: {
    title: "Промена на вашата резервација",
    renamed: "{wb}: вашиот бокс {from} сега е со број {to} ({date}).",
    moved: "{wb}: вашиот бокс {from} е преместен на картата ({date}). Погледнете го новото место во „Резервации“.",
    reassigned: "{wb}: вашиот бокс {from} е отстранет. Вашиот нов бокс за {date} е {to}.",
    cancelled: "{wb}: вашиот бокс {from} е отстранет и резервацијата за {date} е откажана.",
    edited: "{wb}: сопственикот ја промени вашата резервација. Пред: бокс {from}, {olddate}. Сега: бокс {to}, {date}.",
  },
  nl: {
    title: "Wijziging van uw reservering",
    renamed: "{wb}: uw plek {from} heeft nu nummer {to} ({date}).",
    moved: "{wb}: uw plek {from} is verplaatst op de kaart ({date}). Zie de nieuwe plek bij ‘Reserveringen’.",
    reassigned: "{wb}: uw plek {from} is verwijderd. Uw nieuwe plek voor {date} is {to}.",
    cancelled: "{wb}: uw plek {from} is verwijderd en de reservering voor {date} is geannuleerd.",
    edited: "{wb}: de eigenaar heeft uw reservering gewijzigd. Eerst: plek {from}, {olddate}. Nu: plek {to}, {date}.",
  },
  pl: {
    title: "Zmiana w Twojej rezerwacji",
    renamed: "{wb}: Twoje stanowisko {from} ma teraz numer {to} ({date}).",
    moved: "{wb}: Twoje stanowisko {from} zostało przesunięte na mapie ({date}). Nowe miejsce zobaczysz w „Rezerwacjach”.",
    reassigned: "{wb}: Twoje stanowisko {from} zostało usunięte. Twoje nowe stanowisko na {date} to {to}.",
    cancelled: "{wb}: Twoje stanowisko {from} zostało usunięte, a rezerwacja na {date} została anulowana.",
    edited: "{wb}: właściciel zmienił Twoją rezerwację. Było: stanowisko {from}, {olddate}. Jest: stanowisko {to}, {date}.",
  },
  ro: {
    title: "Modificare la rezervarea dvs.",
    renamed: "{wb}: postul dvs. {from} are acum numărul {to} ({date}).",
    moved: "{wb}: postul dvs. {from} a fost mutat pe hartă ({date}). Vedeți noul loc în „Rezervări”.",
    reassigned: "{wb}: postul dvs. {from} a fost eliminat. Noul dvs. post pentru {date} este {to}.",
    cancelled: "{wb}: postul dvs. {from} a fost eliminat, iar rezervarea pentru {date} a fost anulată.",
    edited: "{wb}: proprietarul a modificat rezervarea dvs. Înainte: postul {from}, {olddate}. Acum: postul {to}, {date}.",
  },
  ru: {
    title: "Изменение вашей брони",
    renamed: "{wb}: ваш бокс {from} теперь имеет номер {to} ({date}).",
    moved: "{wb}: ваш бокс {from} перемещён на карте ({date}). Новое место смотрите в «Бронированиях».",
    reassigned: "{wb}: ваш бокс {from} удалён. Ваш новый бокс на {date} — {to}.",
    cancelled: "{wb}: ваш бокс {from} удалён, бронь на {date} отменена.",
    edited: "{wb}: владелец изменил вашу бронь. Было: бокс {from}, {olddate}. Стало: бокс {to}, {date}.",
  },
  sk: {
    title: "Zmena vašej rezervácie",
    renamed: "{wb}: váš box {from} má teraz číslo {to} ({date}).",
    moved: "{wb}: váš box {from} bol presunutý na mape ({date}). Nové miesto uvidíte v „Rezerváciách“.",
    reassigned: "{wb}: váš box {from} bol odstránený. Váš nový box na {date} je {to}.",
    cancelled: "{wb}: váš box {from} bol odstránený a rezervácia na {date} bola zrušená.",
    edited: "{wb}: majiteľ zmenil vašu rezerváciu. Predtým: box {from}, {olddate}. Teraz: box {to}, {date}.",
  },
  sr: {
    title: "Promena vaše rezervacije",
    renamed: "{wb}: vaš boks {from} sada ima broj {to} ({date}).",
    moved: "{wb}: vaš boks {from} je pomeren na mapi ({date}). Novo mesto vidite u „Rezervacijama“.",
    reassigned: "{wb}: vaš boks {from} je uklonjen. Vaš novi boks za {date} je {to}.",
    cancelled: "{wb}: vaš boks {from} je uklonjen i rezervacija za {date} je otkazana.",
    edited: "{wb}: vlasnik je promenio vašu rezervaciju. Pre: boks {from}, {olddate}. Sada: boks {to}, {date}.",
  },
  tr: {
    title: "Rezervasyonunuzda değişiklik",
    renamed: "{wb}: {from} numaralı yeriniz artık {to} numarasını taşıyor ({date}).",
    moved: "{wb}: {from} numaralı yeriniz haritada taşındı ({date}). Yeni yerini “Rezervasyonlar” bölümünde görün.",
    reassigned: "{wb}: {from} numaralı yeriniz kaldırıldı. {date} için yeni yeriniz: {to}.",
    cancelled: "{wb}: {from} numaralı yeriniz kaldırıldı ve {date} tarihli rezervasyon iptal edildi.",
    edited: "{wb}: işletmeci rezervasyonunuzu değiştirdi. Önce: yer {from}, {olddate}. Şimdi: yer {to}, {date}.",
  },
  uk: {
    title: "Зміна у вашому бронюванні",
    renamed: "{wb}: ваш бокс {from} тепер має номер {to} ({date}).",
    moved: "{wb}: ваш бокс {from} переміщено на карті ({date}). Нове місце дивіться в «Бронюваннях».",
    reassigned: "{wb}: ваш бокс {from} видалено. Ваш новий бокс на {date} — {to}.",
    cancelled: "{wb}: ваш бокс {from} видалено, бронювання на {date} скасовано.",
    edited: "{wb}: власник змінив ваше бронювання. Було: бокс {from}, {olddate}. Стало: бокс {to}, {date}.",
  },
};

export function changeText(language: string | null | undefined): ChangeText {
  const code = String(language || "").toLowerCase().slice(0, 2);
  return CHANGE_TEXT[code] || CHANGE_TEXT.bg;
}

export function fillText(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => (k in vars ? vars[k] : ""));
}
