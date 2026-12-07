import { currentAppLang } from "./motto";

// v6.062 — the text on the picture of the brochure (A5), the poster (A4) and the flyer (A6) in the language of the app.
// The reference graphic (public/brochure-template.jpg, brochure-template-poster.jpg) has its Bulgarian text baked in, so for every other
// language a copy WITHOUT that text is used (public/brochure-template-clean.jpg, brochure-template-poster-clean.jpg: the same picture, the
// lettering erased, the icons kept) and the lines are drawn here in the same places. Bulgarian keeps the original pictures untouched.
// An unknown language falls back to English.
//
// h1/h2: the headline (two lines), tag: the line with the fishing-rod icon (drawn in capitals), b1-b4: the four points (a "\n" is a line
// break), cap: "Scan. Sign up. Catch." (three short sentences, drawn with gaps), qr: the label under the QR code (capitals).
export const BROCHURE_TEXTS = {
  bg: { h1: "Хвани момента.", h2: "Запази улова.", tag: "Твоят риболов. Едно приложение", b1: "Записвай улова си", b2: "Откривай водоеми", b3: "Следи риболовните\nси приключения", b4: "Намери всичко необходимо\nза следващия излет", cap: "Сканирай. Регистрирай се. Лови.", qr: "Сканирай и се регистрирай" },
  en: { h1: "Catch the moment.", h2: "Save the catch.", tag: "Your fishing. One app", b1: "Log your catches", b2: "Discover waters", b3: "Track your fishing\nadventures", b4: "Find everything you need\nfor your next trip", cap: "Scan. Sign up. Catch.", qr: "Scan and sign up" },
  cs: { h1: "Chyť okamžik.", h2: "Ulož úlovek.", tag: "Tvůj rybolov. Jedna aplikace", b1: "Zapisuj své úlovky", b2: "Objevuj vody", b3: "Sleduj své rybářské\ndobrodružství", b4: "Najdi vše potřebné\npro další výlet", cap: "Naskenuj. Registruj se. Chytej.", qr: "Naskenuj a zaregistruj se" },
  de: { h1: "Fang den Moment.", h2: "Bewahre den Fang.", tag: "Dein Angeln. Eine App", b1: "Halte deine Fänge fest", b2: "Entdecke Gewässer", b3: "Verfolge deine\nAngelabenteuer", b4: "Finde alles Nötige\nfür den nächsten Ausflug", cap: "Scannen. Registrieren. Angeln.", qr: "Scannen und registrieren" },
  es: { h1: "Captura el momento.", h2: "Guarda la captura.", tag: "Tu pesca. Una app", b1: "Registra tus capturas", b2: "Descubre lugares de pesca", b3: "Sigue tus aventuras\nde pesca", b4: "Encuentra todo lo necesario\npara tu próxima salida", cap: "Escanea. Regístrate. Pesca.", qr: "Escanea y regístrate" },
  fr: { h1: "Capture l'instant.", h2: "Garde ta prise.", tag: "Ta pêche. Une appli", b1: "Note tes prises", b2: "Découvre des plans d'eau", b3: "Suis tes aventures\nde pêche", b4: "Trouve tout le nécessaire\npour ta prochaine sortie", cap: "Scanne. Inscris-toi. Pêche.", qr: "Scanne et inscris-toi" },
  hu: { h1: "Kapd el a pillanatot.", h2: "Őrizd meg a fogást.", tag: "A te horgászatod. Egy alkalmazás", b1: "Jegyezd fel a fogásaidat", b2: "Fedezz fel vizeket", b3: "Kövesd a horgász\nkalandjaidat", b4: "Találj meg mindent a\nkövetkező kirándulásodhoz", cap: "Olvasd be. Regisztrálj. Horgássz.", qr: "Olvasd be és regisztrálj" },
  it: { h1: "Cattura l'attimo.", h2: "Conserva la cattura.", tag: "La tua pesca. Un'unica app", b1: "Registra le tue catture", b2: "Scopri le acque", b3: "Segui le tue\navventure di pesca", b4: "Trova tutto il necessario\nper la prossima uscita", cap: "Scansiona. Registrati. Pesca.", qr: "Scansiona e registrati" },
  mk: { h1: "Фати го моментот.", h2: "Зачувај го уловот.", tag: "Твојот риболов. Една апликација", b1: "Запишувај го уловот", b2: "Откривај води", b3: "Следи ги риболовните\nавантури", b4: "Најди сè потребно\nза следниот излет", cap: "Скенирај. Регистрирај се. Лови.", qr: "Скенирај и регистрирај се" },
  nl: { h1: "Vang het moment.", h2: "Bewaar de vangst.", tag: "Jouw vissen. Eén app", b1: "Registreer je vangsten", b2: "Ontdek viswateren", b3: "Volg je\nvisavonturen", b4: "Vind alles wat je nodig hebt\nvoor de volgende trip", cap: "Scan. Registreer. Vis.", qr: "Scan en registreer je" },
  pl: { h1: "Złap chwilę.", h2: "Zachowaj połów.", tag: "Twoje wędkowanie. Jedna aplikacja", b1: "Zapisuj swoje połowy", b2: "Odkrywaj łowiska", b3: "Śledź swoje wędkarskie\nprzygody", b4: "Znajdź wszystko, czego\npotrzebujesz na kolejną wyprawę", cap: "Zeskanuj. Zarejestruj się. Łów.", qr: "Zeskanuj i zarejestruj się" },
  ro: { h1: "Prinde clipa.", h2: "Păstrează captura.", tag: "Pescuitul tău. O singură aplicație", b1: "Notează-ți capturile", b2: "Descoperă ape", b3: "Urmărește-ți aventurile\nde pescuit", b4: "Găsește tot ce îți trebuie\npentru următoarea ieșire", cap: "Scanează. Înregistrează-te. Pescuiește.", qr: "Scanează și înregistrează-te" },
  ru: { h1: "Лови момент.", h2: "Сохрани улов.", tag: "Твоя рыбалка. Одно приложение", b1: "Записывай свой улов", b2: "Открывай водоёмы", b3: "Следи за своими\nрыболовными приключениями", b4: "Найди всё необходимое\nдля следующей поездки", cap: "Сканируй. Регистрируйся. Лови.", qr: "Сканируй и зарегистрируйся" },
  sk: { h1: "Chyť okamih.", h2: "Ulož úlovok.", tag: "Tvoj rybolov. Jedna aplikácia", b1: "Zapisuj svoje úlovky", b2: "Objavuj vody", b3: "Sleduj svoje rybárske\ndobrodružstvá", b4: "Nájdi všetko potrebné\npre ďalší výlet", cap: "Naskenuj. Zaregistruj sa. Chytaj.", qr: "Naskenuj a zaregistruj sa" },
  sr: { h1: "Uhvati trenutak.", h2: "Sačuvaj ulov.", tag: "Tvoj ribolov. Jedna aplikacija", b1: "Beleži svoj ulov", b2: "Otkrivaj vode", b3: "Prati svoje ribolovačke\navanture", b4: "Pronađi sve potrebno\nza sledeći izlet", cap: "Skeniraj. Registruj se. Lovi.", qr: "Skeniraj i registruj se" },
  tr: { h1: "Anı yakala.", h2: "Avı kaydet.", tag: "Senin balıkçılığın. Tek uygulama", b1: "Avlarını kaydet", b2: "Su alanlarını keşfet", b3: "Balıkçılık maceralarını\ntakip et", b4: "Bir sonraki gezi için\ngereken her şeyi bul", cap: "Tara. Kaydol. Avlan.", qr: "Tara ve kaydol" },
  uk: { h1: "Лови момент.", h2: "Збережи улов.", tag: "Твоя риболовля. Один застосунок", b1: "Записуй свій улов", b2: "Відкривай водойми", b3: "Стеж за своїми\nриболовними пригодами", b4: "Знайди все необхідне\nдля наступної поїздки", cap: "Скануй. Реєструйся. Лови.", qr: "Скануй і зареєструйся" },
};

export function brochureLang(lang) {
  const code = String(lang || currentAppLang()).toLowerCase().split("-")[0];
  return BROCHURE_TEXTS[code] ? code : "en";
}

export const getBrochureTexts = (lang) => BROCHURE_TEXTS[brochureLang(lang)];

// Bulgarian: the original pictures, as they always were; every other language: the pictures without the lettering
export function templateUrl(kind, lang) {
  const base = brochureLang(lang) === "bg";
  if (kind === "poster") return base ? "/brochure-template-poster.jpg" : "/brochure-template-poster-clean.jpg";
  return base ? "/brochure-template.jpg" : "/brochure-template-clean.jpg";
}

const upper = (s, lang) => s.toLocaleUpperCase(brochureLang(lang) === "tr" ? "tr" : undefined);

// the label under the QR code (capitals), also drawn under the big QR of the poster
export const qrLabelText = (lang) => upper(getBrochureTexts(lang).qr, lang);

// ---- fonts: Inter (ExtraBold / SemiBold, SIL Open Font License) for the headline and the points, DejaVu Sans Bold (the font of the
// rest of the brochure, now with the Central European letters) for the short lines
const DISPLAY = "CatchCountDisplay";
let displayFontPromise = null;
export function ensureDisplayFonts() {
  if (!displayFontPromise) {
    displayFontPromise = (async () => {
      try {
        const xb = new FontFace(DISPLAY, "url(/fonts/CatchCountDisplay-ExtraBold.otf)", { weight: "800" });
        const sb = new FontFace(DISPLAY, "url(/fonts/CatchCountDisplay-SemiBold.otf)", { weight: "600" });
        await Promise.all([xb.load(), sb.load()]);
        document.fonts.add(xb);
        document.fonts.add(sb);
      } catch {
        // the fallback font (Arial) is used
      }
    })();
  }
  return displayFontPromise;
}

const SHORT = `"CatchCountBrochure", Arial, sans-serif`;
const BIG = `"${DISPLAY}", "CatchCountBrochure", Arial, sans-serif`;

// the largest size (from `start` down to `min`) at which every line is not wider than `maxW`
function fitSize(ctx, lines, weight, family, start, min, maxW, letter = 0) {
  let size = start;
  for (; size > min; size -= 1) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (lines.every((l) => ctx.measureText(l).width + letter * Math.max(0, l.length - 1) <= maxW)) return size;
  }
  return min;
}

function shadowOn(ctx, blur, dy, alpha) {
  ctx.shadowColor = `rgba(0, 28, 84, ${alpha})`;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = dy;
}

// Draws the lettering of the reference graphic in the language of the app. kind: "brochure" (the A5 brochure and the A6 flyer: the label
// under the small QR badge is drawn too) | "poster" (the QR label is drawn by the poster itself). Bulgarian: nothing is drawn (the
// original picture has it). The places are measured on the original picture (its Bulgarian lettering).
export function drawTemplateTexts(ctx, kind, lang) {
  if (brochureLang(lang) === "bg") return;
  const t = getBrochureTexts(lang);
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // headline: two lines, the same size; the second one must stay left of the head of the woman
  const heads = [t.h1, t.h2];
  ctx.font = `800 82px ${BIG}`;
  let hs = 82;
  for (; hs > 40; hs -= 1) {
    ctx.font = `800 ${hs}px ${BIG}`;
    if (ctx.measureText(heads[0]).width <= 770 && ctx.measureText(heads[1]).width <= 705) break;
  }
  shadowOn(ctx, 12, 4, 0.5);
  ctx.fillText(heads[0], 73, 127);
  ctx.fillText(heads[1], 73, 127 + 90);

  // the line with the fishing-rod icon (capitals)
  const tag = upper(t.tag, lang);
  const ts = fitSize(ctx, [tag], 800, BIG, 34, 16, 640);
  ctx.font = `800 ${ts}px ${BIG}`;
  shadowOn(ctx, 8, 2, 0.45);
  ctx.fillText(tag, 127, 283);

  // the four points (the 3rd and the 4th have two lines); one size for all, right of the icons and left of the fish
  const blocks = [t.b1, t.b2, t.b3, t.b4].map((s) => s.split("\n"));
  const bs = fitSize(ctx, blocks.flat(), 600, BIG, 32, 18, 462);
  ctx.font = `600 ${bs}px ${BIG}`;
  shadowOn(ctx, 6, 2, 0.4);
  const baselines = [370, 427, 483, 575];
  blocks.forEach((lines, i) => lines.forEach((l, j) => ctx.fillText(l, 133, baselines[i] + j * 37)));

  // "Scan. Sign up. Catch." next to the phone icon: the three sentences with a wider gap
  const parts = (t.cap.match(/[^.!]+[.!]+/g) || [t.cap]).map((x) => x.trim());
  const cap = parts.join("   ");
  const cs = fitSize(ctx, [cap], 700, SHORT, 26, 13, 535);
  ctx.font = `700 ${cs}px ${SHORT}`;
  shadowOn(ctx, 5, 2, 0.5);
  ctx.fillText(cap, 120, 692);

  // the label under the QR badge in the corner
  if (kind !== "poster") {
    const q = qrLabelText(lang);
    const qs = fitSize(ctx, [q], 700, SHORT, 17, 9, 292);
    ctx.font = `700 ${qs}px ${SHORT}`;
    ctx.textAlign = "center";
    shadowOn(ctx, 4, 1, 0.4);
    ctx.fillText(q, 1195, 718);
  }
  ctx.restore();
}
