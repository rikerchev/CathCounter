// v6.034 — the motto of CatchCount ("Всеки риболов разказва нещо. CatchCount го помни.") in the language of the app.
// It is drawn on the brochures, the posters and the flyers (brochure.js) and printed in the exported results
// (competitionFinalExport.js). The brand name stays in the middle and is drawn in the accent color, so every
// language is kept as [what comes before the brand, what comes after it].
const MOTTOS = {
  bg: ["Всеки риболов разказва нещо. ", " го помни."],
  en: ["Every catch tells a story. ", " remembers it."],
  cs: ["Každý úlovek vypráví příběh. ", " si ho pamatuje."],
  de: ["Jeder Fang erzählt eine Geschichte. ", " merkt sie sich."],
  es: ["Cada captura cuenta una historia. ", " la recuerda."],
  fr: ["Chaque prise raconte une histoire. ", " s'en souvient."],
  hu: ["Minden fogás mesél valamit. ", " megjegyzi."],
  it: ["Ogni cattura racconta qualcosa. ", " la ricorda."],
  mk: ["Секој риболов раскажува нешто. ", " го памети."],
  nl: ["Elke vangst vertelt een verhaal. ", " onthoudt het."],
  pl: ["Każdy połów opowiada historię. ", " ją pamięta."],
  ro: ["Fiecare captură spune o poveste. ", " o ține minte."],
  ru: ["Каждая рыбалка что-то рассказывает. ", " помнит это."],
  sk: ["Každý úlovok rozpráva príbeh. ", " si ho pamätá."],
  sr: ["Сваки риболов прича причу. ", " је памти."],
  tr: ["Her av bir hikâye anlatır. ", " onu hatırlar."],
  uk: ["Кожна рибалка щось розповідає. ", " пам'ятає це."],
};
export const MOTTO_BRAND = "CatchCount";

// the language the app is shown in right now (the same value i18n.jsx keeps in localStorage)
export function currentAppLang() {
  try {
    return localStorage.getItem("appLang") || "bg";
  } catch {
    return "bg";
  }
}

// { prefix, brand, suffix } - an unknown language falls back to English
export function getMotto(lang) {
  const code = String(lang || currentAppLang()).toLowerCase().split("-")[0];
  const m = MOTTOS[code] || MOTTOS.en;
  return { prefix: m[0], brand: MOTTO_BRAND, suffix: m[1] };
}

export const mottoText = (lang) => {
  const m = getMotto(lang);
  return `${m.prefix}${m.brand}${m.suffix}`;
};
