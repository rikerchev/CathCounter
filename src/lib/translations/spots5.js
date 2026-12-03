// v5.001 — strings of the spots of the normal session ("Активна сесия" with 1..5 spots, one
// countdown each), in all 17 languages. Merged into translations[lang] under "spot.<name>"
// by i18n.jsx (like authTranslations.js), so t("spot.addSpot") works like any other key.
const raw = {
  en: {
    addSpot: "Add spot",
    castBtn: "Cast",
    tableTitle: "Catch",
    trimConfirm: "Competition mode has 3 spots at most. Spots 4 and 5 will be removed. Continue?",
    removeBlocked: "A spot with a cast in progress cannot be removed.",
  },
  bg: {
    addSpot: "Добави петно",
    castBtn: "Хвърли",
    tableTitle: "Улов",
    trimConfirm: "Режим Състезание е най-много с 3 петна. Петна 4 и 5 ще бъдат премахнати. Продължаваш ли?",
    removeBlocked: "Петно с течащо хвърляне не може да бъде премахнато.",
  },
  tr: {
    addSpot: "Nokta ekle",
    castBtn: "At",
    tableTitle: "Av",
    trimConfirm: "Yarışma modunda en fazla 3 nokta olur. 4. ve 5. noktalar kaldırılacak. Devam edilsin mi?",
    removeBlocked: "Atışı süren bir nokta kaldırılamaz.",
  },
  de: {
    addSpot: "Platz hinzufügen",
    castBtn: "Auswerfen",
    tableTitle: "Fang",
    trimConfirm: "Der Wettkampfmodus hat höchstens 3 Plätze. Plätze 4 und 5 werden entfernt. Fortfahren?",
    removeBlocked: "Ein Platz mit laufendem Wurf kann nicht entfernt werden.",
  },
  ro: {
    addSpot: "Adaugă loc",
    castBtn: "Aruncă",
    tableTitle: "Captură",
    trimConfirm: "Modul Concurs are cel mult 3 locuri. Locurile 4 și 5 vor fi eliminate. Continuați?",
    removeBlocked: "Un loc cu aruncarea în desfășurare nu poate fi eliminat.",
  },
  hu: {
    addSpot: "Hely hozzáadása",
    castBtn: "Dobás",
    tableTitle: "Fogás",
    trimConfirm: "A versenymód legfeljebb 3 helyet használ. A 4. és 5. hely törlődik. Folytatja?",
    removeBlocked: "A folyamatban lévő dobással rendelkező hely nem távolítható el.",
  },
  fr: {
    addSpot: "Ajouter un poste",
    castBtn: "Lancer",
    tableTitle: "Prises",
    trimConfirm: "Le mode Compétition a 3 postes au maximum. Les postes 4 et 5 seront supprimés. Continuer ?",
    removeBlocked: "Un poste dont le lancer est en cours ne peut pas être supprimé.",
  },
  it: {
    addSpot: "Aggiungi posto",
    castBtn: "Lancia",
    tableTitle: "Catture",
    trimConfirm: "La modalità Gara ha al massimo 3 posti. I posti 4 e 5 verranno rimossi. Continuare?",
    removeBlocked: "Un posto con un lancio in corso non può essere rimosso.",
  },
  ru: {
    addSpot: "Добавить точку",
    castBtn: "Заброс",
    tableTitle: "Улов",
    trimConfirm: "В режиме соревнования максимум 3 точки. Точки 4 и 5 будут удалены. Продолжить?",
    removeBlocked: "Точку с идущим забросом нельзя удалить.",
  },
  uk: {
    addSpot: "Додати точку",
    castBtn: "Закид",
    tableTitle: "Улов",
    trimConfirm: "У режимі змагання максимум 3 точки. Точки 4 і 5 буде видалено. Продовжити?",
    removeBlocked: "Точку з активним закиданням не можна видалити.",
  },
  pl: {
    addSpot: "Dodaj stanowisko",
    castBtn: "Rzut",
    tableTitle: "Połów",
    trimConfirm: "Tryb zawodów ma najwyżej 3 stanowiska. Stanowiska 4 i 5 zostaną usunięte. Kontynuować?",
    removeBlocked: "Stanowiska z trwającym rzutem nie można usunąć.",
  },
  cs: {
    addSpot: "Přidat místo",
    castBtn: "Nahodit",
    tableTitle: "Úlovek",
    trimConfirm: "Režim závodu má nejvýše 3 místa. Místa 4 a 5 budou odstraněna. Pokračovat?",
    removeBlocked: "Místo s probíhajícím hodem nelze odebrat.",
  },
  nl: {
    addSpot: "Plek toevoegen",
    castBtn: "Werpen",
    tableTitle: "Vangst",
    trimConfirm: "De wedstrijdmodus heeft maximaal 3 plekken. Plek 4 en 5 worden verwijderd. Doorgaan?",
    removeBlocked: "Een plek met een lopende worp kan niet worden verwijderd.",
  },
  es: {
    addSpot: "Añadir puesto",
    castBtn: "Lanzar",
    tableTitle: "Capturas",
    trimConfirm: "El modo Competición tiene 3 puestos como máximo. Los puestos 4 y 5 se eliminarán. ¿Continuar?",
    removeBlocked: "No se puede eliminar un puesto con un lanzamiento en curso.",
  },
  sr: {
    addSpot: "Dodaj mesto",
    castBtn: "Baci",
    tableTitle: "Ulov",
    trimConfirm: "Takmičarski režim ima najviše 3 mesta. Mesta 4 i 5 biće uklonjena. Nastaviti?",
    removeBlocked: "Mesto sa bacanjem u toku ne može se ukloniti.",
  },
  sk: {
    addSpot: "Pridať miesto",
    castBtn: "Hodiť",
    tableTitle: "Úlovok",
    trimConfirm: "Súťažný režim má najviac 3 miesta. Miesta 4 a 5 budú odstránené. Pokračovať?",
    removeBlocked: "Miesto s prebiehajúcim hodom nemožno odstrániť.",
  },
  mk: {
    addSpot: "Додади место",
    castBtn: "Фрли",
    tableTitle: "Улов",
    trimConfirm: "Натпреварувачкиот режим има најмногу 3 места. Местата 4 и 5 ќе бидат отстранети. Продолжи?",
    removeBlocked: "Место со тековно фрлање не може да се отстрани.",
  },
};

export const spots5Translations = Object.fromEntries(
  Object.entries(raw).map(([lang, dict]) => [
    lang,
    Object.fromEntries(Object.entries(dict).map(([k, v]) => ["spot." + k, v])),
  ])
);
