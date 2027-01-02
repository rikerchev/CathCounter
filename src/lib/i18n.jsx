import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { getCachedCountry, detectCountryForLanguage } from "./geo";
import { getLanguageForCountry } from "./countryLanguage";
import { ro } from "./translations/ro";
import { hu } from "./translations/hu";
import { fr } from "./translations/fr";
import { de } from "./translations/de";
import { it } from "./translations/it";
import { ru } from "./translations/ru";
import { uk } from "./translations/uk";
import { pl } from "./translations/pl";
import { cs } from "./translations/cs";
import { nl } from "./translations/nl";
import { es } from "./translations/es";
import { sr } from "./translations/sr";
import { sk } from "./translations/sk";
import { mk } from "./translations/mk";
import { tr } from "./translations/tr";
import { en } from "./translations/en";
import { bg } from "./translations/bg";
import { authTranslations } from "./translations/authTranslations";
import { spots5Translations } from "./translations/spots5";
import { links5Translations } from "./translations/links5";
import { inv7Translations } from "./translations/inv7";
import { keepnet8Translations } from "./translations/keepnet8";
import { scale9Translations } from "./translations/scale9";
import { map6Translations } from "./translations/map6";
import { geo6Translations } from "./translations/geo6";
import { link6Translations } from "./translations/link6";
import { pause6Translations } from "./translations/pause6";
import { notice6Translations } from "./translations/notice6";
import { ack6Translations } from "./translations/ack6";
import { msg6Translations } from "./translations/msg6";
import { seen6Translations } from "./translations/seen6";
import { final7Translations } from "./translations/final7";
import { spots6Translations } from "./translations/spots6";
import { press48Translations } from "./translations/press48";
import { fai10Translations } from "./translations/fai10";
import { vis11Translations } from "./translations/vis11";
import { sc12Translations } from "./translations/sc12";
import { cal13Translations } from "./translations/cal13";
import { team14Translations } from "./translations/team14";
import { lg15Translations } from "./translations/lg15";
import { lg16Translations } from "./translations/lg16";
import { lg17Translations } from "./translations/lg17";
import { lg18Translations } from "./translations/lg18";
import { lg19Translations } from "./translations/lg19";
import { lg20Translations } from "./translations/lg20";
import { lg21Translations } from "./translations/lg21";
import { lg22Translations } from "./translations/lg22";
import { lg23Translations } from "./translations/lg23";
import { lg24Translations } from "./translations/lg24";
import { inb24Translations } from "./translations/inb24";
import { res63Translations } from "./translations/res63";
import { res68Translations } from "./translations/res68";
import { res70Translations } from "./translations/res70";
import { lr81Translations } from "./translations/lr81";
import { terms77Translations } from "./translations/terms77";
import { ph83Translations } from "./translations/ph83";
import { lg90Translations } from "./translations/lg90";
import { ap91Translations } from "./translations/ap91";
import { lgd92Translations } from "./translations/lgd92";
import { rr97Translations } from "./translations/rr97";
import { tm100Translations } from "./translations/tm100";
import { lm102Translations } from "./translations/lm102";
import { lm103Translations } from "./translations/lm103";
import { ap105Translations } from "./translations/ap105";
import { cl118Translations } from "./translations/cl118";
import { dc123Translations } from "./translations/dc123";
import { pp124Translations } from "./translations/pp124";
import { cd125Translations } from "./translations/cd125";
import { cs126Translations } from "./translations/cs126";
import { ss130Translations } from "./translations/ss130";
import { op132Translations } from "./translations/op132";
import { terms133Translations } from "./translations/terms133";
import { nav7001Translations } from "./translations/nav7001";
import { terms7004Translations } from "./translations/terms7004";
import { past7005Translations } from "./translations/past7005";
import { terms7006Translations } from "./translations/terms7006";
import { start7002Translations } from "./translations/start7002";
import { mail7008Translations } from "./translations/mail7008";
import { terms7016Translations } from "./translations/terms7016";
import { terms7017Translations } from "./translations/terms7017";
import { privacy7018Translations } from "./translations/privacy7018";
import { rain7019Translations } from "./translations/rain7019";
import { upd7029Translations } from "./translations/upd7029";
import { timer7031Translations } from "./translations/timer7031";
import { pw7039Translations } from "./translations/pw7039";
import { comp7044Translations } from "./translations/comp7044";
import { sp7048Translations } from "./translations/sp7048";
import { sp7049Translations } from "./translations/sp7049";
import { sc7050Translations } from "./translations/sc7050";
import { fp7051Translations } from "./translations/fp7051";
import { pc7052Translations } from "./translations/pc7052";
import { ad7053Translations } from "./translations/ad7053";
import { st7054Translations } from "./translations/st7054";
import { tk7055Translations } from "./translations/tk7055";
import { ex7061Translations } from "./translations/ex7061";
import { st7062Translations } from "./translations/st7062";
import { st7067Translations } from "./translations/st7067";
import { st7068Translations } from "./translations/st7068";
import { pc7071Translations } from "./translations/pc7071";
import { se7074Translations } from "./translations/se7074";
import { ca7072Translations } from "./translations/ca7072";
import { cp7060Translations } from "./translations/cp7060";
import { tk7058Translations } from "./translations/tk7058";
import { sf7056Translations } from "./translations/sf7056";
import { tg7042Translations } from "./translations/tg7042";

const baseTranslations = {
  en,
  bg,
  ro, hu, fr, de, it, ru, uk, pl, cs, nl, es, sr, sk, mk, tr,
};

// v4.039 — the sign-up / password-recovery / demo strings ("auth.*", see
// translations/authTranslations.js) are merged into every language here.
export const translations = Object.fromEntries(
  Object.entries(baseTranslations).map(([code, dict]) => [code, { ...dict, ...(authTranslations[code] || {}), ...(spots5Translations[code] || {}), ...(links5Translations[code] || {}), ...(inv7Translations[code] || {}), ...(keepnet8Translations[code] || {}), ...(scale9Translations[code] || {}), ...(map6Translations[code] || {}), ...(geo6Translations[code] || {}), ...(link6Translations[code] || {}), ...(pause6Translations[code] || {}), ...(notice6Translations[code] || {}), ...(ack6Translations[code] || {}), ...(msg6Translations[code] || {}), ...(seen6Translations[code] || {}), ...(final7Translations[code] || {}), ...(spots6Translations[code] || {}), ...(press48Translations[code] || {}), ...(fai10Translations[code] || {}), ...(vis11Translations[code] || {}), ...(sc12Translations[code] || {}), ...(cal13Translations[code] || {}), ...(team14Translations[code] || {}), ...(lg15Translations[code] || {}), ...(lg16Translations[code] || {}), ...(lg17Translations[code] || {}), ...(lg18Translations[code] || {}), ...(lg19Translations[code] || {}), ...(lg20Translations[code] || {}), ...(lg21Translations[code] || {}), ...(lg22Translations[code] || {}), ...(lg23Translations[code] || {}), ...(lg24Translations[code] || {}), ...(inb24Translations[code] || {}), ...(res63Translations[code] || {}), ...(res68Translations[code] || {}), ...(res70Translations[code] || {}), ...(terms77Translations[code] || {}), ...(lr81Translations[code] || {}), ...(ph83Translations[code] || {}), ...(lg90Translations[code] || {}), ...(ap91Translations[code] || {}), ...(lgd92Translations[code] || {}), ...(rr97Translations[code] || {}), ...(tm100Translations[code] || {}), ...(lm102Translations[code] || {}), ...(lm103Translations[code] || {}), ...(ap105Translations[code] || {}), ...(cl118Translations[code] || {}), ...(dc123Translations[code] || {}), ...(pp124Translations[code] || {}), ...(cd125Translations[code] || {}), ...(cs126Translations[code] || {}), ...(ss130Translations[code] || {}), ...(op132Translations[code] || {}), ...(terms133Translations[code] || {}), ...(nav7001Translations[code] || {}), ...(start7002Translations[code] || {}), ...(terms7004Translations[code] || {}), ...(past7005Translations[code] || {}), ...(terms7006Translations[code] || {}), ...(mail7008Translations[code] || {}), ...(terms7016Translations[code] || {}), ...(terms7017Translations[code] || {}), ...(privacy7018Translations[code] || {}), ...(rain7019Translations[code] || {}), ...(upd7029Translations[code] || {}), ...(timer7031Translations[code] || {}), ...(pw7039Translations[code] || {}), ...(tg7042Translations[code] || {}), ...(comp7044Translations[code] || {}), ...(sp7048Translations[code] || {}), ...(sp7049Translations[code] || {}), ...(sc7050Translations[code] || {}), ...(fp7051Translations[code] || {}), ...(pc7052Translations[code] || {}), ...(ad7053Translations[code] || {}), ...(st7054Translations[code] || {}), ...(tk7055Translations[code] || {}), ...(sf7056Translations[code] || {}), ...(tk7058Translations[code] || {}), ...(cp7060Translations[code] || {}), ...(ex7061Translations[code] || {}), ...(st7062Translations[code] || {}), ...(st7067Translations[code] || {}), ...(st7068Translations[code] || {}), ...(pc7071Translations[code] || {}), ...(ca7072Translations[code] || {}), ...(se7074Translations[code] || {}) }])
);

const LanguageContext = createContext();

// v3.35 — FIX for a bug in the v3.34 rollout: `appLang` gets written to
// localStorage on every render that changes `lang` (see the persistence
// effect below), including the very first one — so EVERY visitor who had
// ever loaded the app before v3.34 already had some `appLang` value sitting
// in their browser (usually "en", the old hardcoded default) that was never
// an actual choice they made. v3.34 treated "appLang is present" as "don't
// run geo-detection", which meant the new country-based default could only
// ever fire for a genuinely brand-new browser profile — which is why
// testing it by switching a VPN's exit country on an already-used browser
// kept showing English: the stored-but-never-chosen "en" blocked it every
// time. A separate flag now marks a REAL, deliberate pick (only ever set
// from LanguageSelector's onChange, see setLangExplicit below) — only that
// flag skips geo-detection; a merely-remembered `appLang` value no longer
// does.
const EXPLICIT_KEY = "appLangExplicit";

function hasExplicitLangChoice() {
  try {
    return localStorage.getItem(EXPLICIT_KEY) === "1";
  } catch {
    return false;
  }
}

export function LanguageProvider({ children }) {
  // v3.34 — a first-time visitor (no saved "appLang" yet) now defaults to
  // the language of the COUNTRY they appear to be logging in from — most
  // visibly on the login screen, the first thing anyone unauthenticated
  // sees — instead of always starting in English. See countryLanguage.js
  // for the country→language map and geo.js for the underlying (already
  // existing, ad-targeting) IP lookup this reuses.
  //
  // Country detection is a network call, so it can't produce the very
  // first, synchronous render. For that first paint, we use whatever
  // country is already cached (getCachedCountry() — same 24h cache
  // useEligibleAds.js's country-targeted ads already populate, so a
  // returning visitor within that window gets the right language with no
  // flicker at all) and fall back to "en" only when nothing is cached yet;
  // the effect below then corrects it once the real (or freshly fetched)
  // country is known.
  const [lang, setLang] = useState(() => {
    try {
      const stored = localStorage.getItem("appLang");
      if (stored) return stored;
    } catch {
      // fall through to the geo-based guess below
    }
    return getLanguageForCountry(getCachedCountry()) || "en";
  });
  const [dbOverrides, setDbOverrides] = useState({});
  const [appLanguages, setAppLanguages] = useState([]);
  // The very first guess this mount made (see useState above) — used below
  // to tell "still on our own initial guess" apart from "the person already
  // changed the language themselves while the country lookup was in
  // flight", so a slow network response can never stomp on a manual choice.
  const initialGuessRef = useRef(lang);

  useEffect(() => {
    try {
      localStorage.setItem("appLang", lang);
    } catch {
      // ignore
    }
  }, [lang]);

  // v3.34 (gate fixed in v3.36 — see EXPLICIT_KEY above; lookup swapped to
  // detectCountryForLanguage() in v3.37 — see geo.js for why) — only for a
  // visitor who never deliberately picked a language: resolve (or fetch, if
  // not already cached) their country and switch to its language once
  // known. Runs on every mount, not just "first ever visit" — a returning
  // visitor whose VPN/location changed since last time should still get the
  // right language. Deliberately uses detectCountryForLanguage() and NOT
  // the ad-targeting detectCountry() from geo.js: that one caches a
  // detected country for a full 24h, which is fine for ads but meant a VPN
  // switch (or genuine travel) wasn't picked up for language for up to a
  // day — detectCountryForLanguage() has its own, much shorter 5-minute
  // cache instead, independent of the ad-targeting one.
  useEffect(() => {
    if (hasExplicitLangChoice()) return;
    let cancelled = false;
    detectCountryForLanguage().then((code) => {
      if (cancelled) return;
      const mapped = getLanguageForCountry(code);
      if (!mapped) return;
      setLang((prev) => {
        // Someone already picked a language by hand (via LanguageSelector)
        // since this component mounted — respect that over our own guess.
        if (prev !== initialGuessRef.current) return prev;
        return mapped;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally
    // runs once per mount; re-running on every `lang` change would re-fetch
    // the (cached) country pointlessly and fight with manual selection.
  }, []);

  const applyOverrides = (records) => {
    const overrides = {};
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      try {
        overrides[r.key] = JSON.parse(r.values || "{}");
      } catch {
        overrides[r.key] = {};
      }
    }
    setDbOverrides(overrides);
  };

  // v6.129 - the translations and the active languages are the same for everybody: ONE public answer (kept 5 minutes at the edge
  // of Vercel) instead of two calls of the function + the database for every opening of the app. `fresh` (called after an admin
  // edit) asks for a new copy. Anything unexpected falls back to the two entity calls as before.
  const loadI18n = async (fresh) => {
    try {
      const pack = await base44.settings.getI18n(fresh);
      if (pack && Array.isArray(pack.translations) && Array.isArray(pack.languages)) {
        applyOverrides(pack.translations);
        setAppLanguages(pack.languages);
        return;
      }
    } catch {
      // fall back below
    }
    try {
      const records = await base44.entities.Translation.list("-updated_date", 500);
      applyOverrides(records);
    } catch {
      // DB not available yet — use static translations only
    }
    try {
      const langs = await base44.entities.AppLanguage.filter({ is_active: true }, "sort_order", 50);
      setAppLanguages(langs);
    } catch {
      // fall back to static language list
    }
  };

  // called by the admin pages after an edit: a fresh copy, not the cached one
  const reloadTranslations = () => loadI18n(true);

  useEffect(() => {
    loadI18n(false);
  }, []);

  const t = (key) => {
    const dbVal = dbOverrides[key]?.[lang];
    if (dbVal && dbVal.trim() && dbVal !== key) {
      return dbVal;
    }
    return translations[lang]?.[key] || translations.en[key] || key;
  };

  // v3.36 — the ONE place that marks a language choice as deliberate. Only
  // LanguageSelector's onChange calls this (never the geo-detection effect
  // above, which calls the plain setLang instead) — that's what lets this
  // flag actually mean "a person picked this," so future visits stop
  // re-guessing from geo once someone has.
  const setLangExplicit = (code) => {
    try {
      localStorage.setItem(EXPLICIT_KEY, "1");
    } catch {
      // ignore
    }
    setLang(code);
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang, setLangExplicit, t, appLanguages, dbOverrides, translations, reloadTranslations }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function LanguageSelector({ className }) {
  const { lang, setLangExplicit, appLanguages } = useLanguage();
  const langs = appLanguages && appLanguages.length > 0 ? appLanguages : DEFAULT_LANG_SELECTOR;
  return (
    <select
      value={lang}
      onChange={(e) => setLangExplicit(e.target.value)}
      className={`rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-600 cursor-pointer min-h-[44px] ${className || ""}`}
    >
      {langs.map((l) => (
        <option key={l.code} value={l.code}>
          {l.native_name || l.name}
        </option>
      ))}
    </select>
  );
}

const DEFAULT_LANG_SELECTOR = [
  { code: "en", name: "English", native_name: "English" },
  { code: "bg", name: "Bulgarian", native_name: "Български" },
  { code: "ro", name: "Romanian", native_name: "Română" },
  { code: "hu", name: "Hungarian", native_name: "Magyar" },
  { code: "fr", name: "French", native_name: "Français" },
  { code: "de", name: "German", native_name: "Deutsch" },
  { code: "it", name: "Italian", native_name: "Italiano" },
  { code: "ru", name: "Russian", native_name: "Русский" },
  { code: "uk", name: "Ukrainian", native_name: "Українська" },
  { code: "pl", name: "Polish", native_name: "Polski" },
  { code: "cs", name: "Czech", native_name: "Čeština" },
  { code: "nl", name: "Dutch", native_name: "Nederlands" },
  { code: "es", name: "Spanish", native_name: "Español" },
  { code: "sr", name: "Serbian", native_name: "Српски" },
  { code: "sk", name: "Slovak", native_name: "Slovenčina" },
  { code: "mk", name: "Macedonian", native_name: "Македонски" },
  { code: "tr", name: "Turkish", native_name: "Türkçe" },
];