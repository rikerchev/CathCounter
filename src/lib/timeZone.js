// v3.198 — the time zone of a place picked on the map ("Бъди подготвен"): the days,
// the hours of the periods and the chart follow the local time of THAT place, not of
// the device. There is no time-zone database in the app, so the IANA zone is found from
// the country (Nominatim answers the country code together with the place name) and, in
// the few countries with several zones, from the position. The browser's own
// Intl database then gives the exact UTC offset for any moment (summer time included).

// countries with ONE zone: code -> IANA zone
const ONE = {
  AD: "Europe/Andorra", AE: "Asia/Dubai", AF: "Asia/Kabul", AL: "Europe/Tirane", AM: "Asia/Yerevan", AO: "Africa/Luanda",
  AR: "America/Argentina/Buenos_Aires", AT: "Europe/Vienna", AW: "America/Aruba", AX: "Europe/Mariehamn", AZ: "Asia/Baku",
  BA: "Europe/Sarajevo", BB: "America/Barbados", BD: "Asia/Dhaka", BE: "Europe/Brussels", BF: "Africa/Ouagadougou",
  BG: "Europe/Sofia", BH: "Asia/Bahrain", BI: "Africa/Bujumbura", BJ: "Africa/Porto-Novo", BM: "Atlantic/Bermuda",
  BN: "Asia/Brunei", BO: "America/La_Paz", BS: "America/Nassau", BT: "Asia/Thimphu", BW: "Africa/Gaborone",
  BY: "Europe/Minsk", BZ: "America/Belize", CH: "Europe/Zurich", CI: "Africa/Abidjan", CM: "Africa/Douala",
  CN: "Asia/Shanghai", CO: "America/Bogota", CR: "America/Costa_Rica", CU: "America/Havana", CV: "Atlantic/Cape_Verde",
  CY: "Asia/Nicosia", CZ: "Europe/Prague", DE: "Europe/Berlin", DJ: "Africa/Djibouti", DK: "Europe/Copenhagen",
  DO: "America/Santo_Domingo", DZ: "Africa/Algiers", EE: "Europe/Tallinn", EG: "Africa/Cairo", ER: "Africa/Asmara",
  ET: "Africa/Addis_Ababa", FI: "Europe/Helsinki", FJ: "Pacific/Fiji", FO: "Atlantic/Faroe", FR: "Europe/Paris",
  GA: "Africa/Libreville", GB: "Europe/London", GE: "Asia/Tbilisi", GG: "Europe/Guernsey", GH: "Africa/Accra",
  GI: "Europe/Gibraltar", GM: "Africa/Banjul", GN: "Africa/Conakry", GR: "Europe/Athens", GT: "America/Guatemala",
  GY: "America/Guyana", HK: "Asia/Hong_Kong", HN: "America/Tegucigalpa", HR: "Europe/Zagreb", HT: "America/Port-au-Prince",
  HU: "Europe/Budapest", IE: "Europe/Dublin", IL: "Asia/Jerusalem", IM: "Europe/Isle_of_Man", IN: "Asia/Kolkata",
  IQ: "Asia/Baghdad", IR: "Asia/Tehran", IS: "Atlantic/Reykjavik", IT: "Europe/Rome", JE: "Europe/Jersey",
  JM: "America/Jamaica", JO: "Asia/Amman", JP: "Asia/Tokyo", KE: "Africa/Nairobi", KG: "Asia/Bishkek",
  KH: "Asia/Phnom_Penh", KP: "Asia/Pyongyang", KR: "Asia/Seoul", KW: "Asia/Kuwait", LA: "Asia/Vientiane",
  LB: "Asia/Beirut", LI: "Europe/Vaduz", LK: "Asia/Colombo", LR: "Africa/Monrovia", LS: "Africa/Maseru",
  LT: "Europe/Vilnius", LU: "Europe/Luxembourg", LV: "Europe/Riga", LY: "Africa/Tripoli", MA: "Africa/Casablanca",
  MC: "Europe/Monaco", MD: "Europe/Chisinau", ME: "Europe/Podgorica", MG: "Indian/Antananarivo", MK: "Europe/Skopje",
  ML: "Africa/Bamako", MM: "Asia/Yangon", MO: "Asia/Macau", MR: "Africa/Nouakchott", MT: "Europe/Malta",
  MU: "Indian/Mauritius", MV: "Indian/Maldives", MW: "Africa/Blantyre", MY: "Asia/Kuala_Lumpur", MZ: "Africa/Maputo",
  NA: "Africa/Windhoek", NE: "Africa/Niamey", NG: "Africa/Lagos", NI: "America/Managua", NL: "Europe/Amsterdam",
  NO: "Europe/Oslo", NP: "Asia/Kathmandu", OM: "Asia/Muscat", PA: "America/Panama", PE: "America/Lima",
  PH: "Asia/Manila", PK: "Asia/Karachi", PL: "Europe/Warsaw", PR: "America/Puerto_Rico", PS: "Asia/Gaza",
  PY: "America/Asuncion", QA: "Asia/Qatar", RO: "Europe/Bucharest", RS: "Europe/Belgrade", RW: "Africa/Kigali",
  SA: "Asia/Riyadh", SD: "Africa/Khartoum", SE: "Europe/Stockholm", SG: "Asia/Singapore", SI: "Europe/Ljubljana",
  SJ: "Arctic/Longyearbyen", SK: "Europe/Bratislava", SL: "Africa/Freetown", SM: "Europe/San_Marino", SN: "Africa/Dakar",
  SO: "Africa/Mogadishu", SR: "America/Paramaribo", SS: "Africa/Juba", SV: "America/El_Salvador", SY: "Asia/Damascus",
  SZ: "Africa/Mbabane", TG: "Africa/Lome", TH: "Asia/Bangkok", TJ: "Asia/Dushanbe", TM: "Asia/Ashgabat",
  TN: "Africa/Tunis", TR: "Europe/Istanbul", TT: "America/Port_of_Spain", TW: "Asia/Taipei", TZ: "Africa/Dar_es_Salaam",
  UA: "Europe/Kyiv", UG: "Africa/Kampala", UY: "America/Montevideo", UZ: "Asia/Tashkent", VA: "Europe/Vatican",
  VE: "America/Caracas", VN: "Asia/Ho_Chi_Minh", XK: "Europe/Belgrade", YE: "Asia/Aden", ZA: "Africa/Johannesburg",
  ZM: "Africa/Lusaka", ZW: "Africa/Harare", CF: "Africa/Bangui", CG: "Africa/Brazzaville", GQ: "Africa/Malabo",
  TD: "Africa/Ndjamena", TL: "Asia/Dili", GW: "Africa/Bissau", KM: "Indian/Comoro", SC: "Indian/Mahe", ST: "Africa/Sao_Tome",
  NZ: "Pacific/Auckland", EH: "Africa/El_Aaiun", NC: "Pacific/Noumea", WS: "Pacific/Apia", TO: "Pacific/Tongatapu",
  VU: "Pacific/Efate", SB: "Pacific/Guadalcanal", GU: "Pacific/Guam", PF: "Pacific/Tahiti", RE: "Indian/Reunion",
  MQ: "America/Martinique", GP: "America/Guadeloupe", GF: "America/Cayenne", LC: "America/St_Lucia", GD: "America/Grenada",
  AG: "America/Antigua", DM: "America/Dominica", KN: "America/St_Kitts", VC: "America/St_Vincent", KY: "America/Cayman",
  CW: "America/Curacao", SX: "America/Lower_Princes", BQ: "America/Kralendijk", VG: "America/Tortola", VI: "America/St_Thomas",
  TC: "America/Grand_Turk", AI: "America/Anguilla", MS: "America/Montserrat", FK: "Atlantic/Stanley", SH: "Atlantic/St_Helena",
};

// countries with several zones: code -> function(lat, lng) -> zone
const MANY = {
  // longitude bands, west to east: [upper longitude (exclusive), zone]
  US: (la, ln) => {
    if (la > 51 && ln < -129) return la > 54 ? "America/Anchorage" : "America/Anchorage";
    if (ln < -154 && la < 25) return "Pacific/Honolulu";
    if (ln < -140) return "America/Anchorage";
    if (ln > -68 && la < 20) return "America/Puerto_Rico";
    if (ln < -114.5) return "America/Los_Angeles";
    if (ln < -102) return "America/Denver";
    if (ln < -87) return "America/Chicago";
    return "America/New_York";
  },
  CA: (la, ln) => {
    if (ln < -120) return "America/Vancouver";
    if (ln < -110) return "America/Edmonton";
    if (ln < -102) return la > 54 ? "America/Edmonton" : "America/Regina";
    if (ln < -85) return "America/Winnipeg";
    if (ln < -63) return "America/Toronto";
    if (ln < -59.5) return "America/Halifax";
    return "America/St_Johns";
  },
  MX: (la, ln) => (ln < -114 ? "America/Tijuana" : ln < -105 ? "America/Chihuahua" : ln > -88 ? "America/Cancun" : "America/Mexico_City"),
  BR: (la, ln) => (ln < -67 ? "America/Rio_Branco" : ln < -54 ? "America/Manaus" : ln > -33 ? "America/Noronha" : "America/Sao_Paulo"),
  CL: (la, ln) => (ln < -100 ? "Pacific/Easter" : "America/Santiago"),
  EC: (la, ln) => (ln < -85 ? "Pacific/Galapagos" : "America/Guayaquil"),
  ES: (la, ln) => (la < 30 ? "Atlantic/Canary" : "Europe/Madrid"),
  PT: (la, ln) => (ln < -20 ? "Atlantic/Azores" : ln < -15 ? "Atlantic/Madeira" : "Europe/Lisbon"),
  GL: (la, ln) => (ln < -50 ? "America/Nuuk" : ln > -25 ? "America/Scoresbysund" : "America/Nuuk"),
  RU: (la, ln) => {
    if (ln < 22.5) return "Europe/Kaliningrad";
    if (ln < 46) return "Europe/Moscow";
    if (ln < 50) return "Europe/Samara";
    if (ln < 60) return "Asia/Yekaterinburg";
    if (ln < 73.5) return "Asia/Yekaterinburg";
    if (ln < 85) return "Asia/Omsk";
    if (ln < 100) return "Asia/Krasnoyarsk";
    if (ln < 115) return "Asia/Irkutsk";
    if (ln < 130) return "Asia/Yakutsk";
    if (ln < 142) return "Asia/Vladivostok";
    if (ln < 157) return "Asia/Magadan";
    return "Asia/Kamchatka";
  },
  KZ: (la, ln) => (ln < 56 ? "Asia/Aqtobe" : ln < 70 ? "Asia/Aqtobe" : "Asia/Almaty"),
  MN: (la, ln) => (ln < 91 ? "Asia/Hovd" : "Asia/Ulaanbaatar"),
  ID: (la, ln) => (ln < 109 ? "Asia/Jakarta" : ln < 116 ? "Asia/Pontianak" : ln < 129 ? "Asia/Makassar" : "Asia/Jayapura"),
  AU: (la, ln) => {
    if (ln < 129) return "Australia/Perth";
    if (ln < 138) return la > -26 ? "Australia/Darwin" : "Australia/Adelaide";
    if (ln < 141) return "Australia/Adelaide";
    if (la > -29 && ln < 153.7 && ln > 141 && la > -29.2) return "Australia/Brisbane";
    if (la > -29) return "Australia/Brisbane";
    if (la < -39) return "Australia/Hobart";
    return "Australia/Sydney";
  },
  CD: (la, ln) => (ln < 22 ? "Africa/Kinshasa" : "Africa/Lubumbashi"),
  PG: (la, ln) => (ln > 154 ? "Pacific/Bougainville" : "Pacific/Port_Moresby"),
  FM: (la, ln) => (ln > 156 ? "Pacific/Kosrae" : ln > 150 ? "Pacific/Pohnpei" : "Pacific/Chuuk"),
  KI: (la, ln) => (ln < -170 ? "Pacific/Tarawa" : ln < -165 ? "Pacific/Kanton" : "Pacific/Kiritimati"),
  AQ: () => "UTC",
};

/** a fallback when the country is unknown: the solar time of the place rounded to a whole hour, as Etc/GMT±N */
function solarZone(lng) {
  const h = Math.max(-12, Math.min(12, Math.round(Number(lng) / 15)));
  if (h === 0) return "UTC";
  return `Etc/GMT${h > 0 ? "-" : "+"}${Math.abs(h)}`; // Etc zones have the opposite sign
}

const okZone = new Map();
export function zoneOk(z) {
  return validZone(z);
}
function validZone(z) {
  if (!z) return false;
  if (okZone.has(z)) return okZone.get(z);
  let ok = false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z }).format(0);
    ok = true;
  } catch {
    ok = false;
  }
  okZone.set(z, ok);
  return ok;
}

/**
 * The IANA zone of a place. `cc` = ISO country code (any case) when known. Without it the
 * device's own zone is used when it fits the place (within 2 h of its solar time — the angler
 * is on the spot), else the solar time of the place.
 */
export function zoneFor(lat, lng, cc) {
  const code = String(cc || "").toUpperCase();
  let z = null;
  if (code && MANY[code]) z = MANY[code](Number(lat), Number(lng));
  else if (code && ONE[code]) z = ONE[code];
  if (validZone(z)) return z;
  try {
    const dev = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const devOff = -new Date().getTimezoneOffset() / 60;
    if (dev && validZone(dev) && Math.abs(devOff - Number(lng) / 15) <= 2) return dev;
  } catch {
    // no Intl zone: the solar zone below
  }
  return solarZone(lng);
}

const fmtCache = new Map();
/** UTC offset of `zone` at the instant `ms`, in seconds (summer time included) */
export function offsetSecAt(zone, ms) {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    fmtCache.set(zone, f);
  }
  const p = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 1000);
}
