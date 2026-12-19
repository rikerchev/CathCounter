import React, { useCallback, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { hasRole } from "@/lib/roles";
import { useLanguage } from "@/lib/i18n";
import { Loader2, Send, MailCheck, RotateCcw, Square, X, Users } from "lucide-react";

// v7.008 — Администрация → Имейли: писма на администратора до потребителите, които не са отваряли приложението от известно време
// (напомняния, новини). Сървърът: server/routes/adminEmails.ts, текстът и изпращането: server/lib/newsMail.ts.
//
// Език: докато езикът на всички потребители още не е записан (users.language), отметката „Двуезично писмо“ е включена и всички
// получават едно писмо на български и английски. После отметката се маха и всеки получава писмо на езика на приложението си
// (български за bg, английски за останалите; без записан език - пак двуезично).

const MARKUP_HELP = [
  "Празен ред = нов абзац.",
  "- елемент = списък (всички редове на абзаца започват с „- “).",
  "## Заглавие = цветна кутия; свършва с ред само от „---“.",
  "**удебелено**, [текст](https://връзка).",
  "[[Текст на бутона | https://връзка]] сам в абзац = бутон.",
  "{name} = малкото име на получателя (ако не е известно, „Здравей, {name},“ става „Здравей,“).",
];

function Card({ title, children, hint }) {
  return (
    <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm space-y-3">
      {title && <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h2>}
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
      {children}
    </div>
  );
}

const inputCls = "w-full rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-3 py-2 text-sm";

function NumberField({ label, value, onChange, min, max, width = "w-24" }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        className={`${width} rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-2 py-1.5 text-sm`}
      />
    </label>
  );
}

const LANG_NAMES = { bg: "Български", en: "English", none: "Без записан език", de: "Deutsch", ro: "Română", el: "Ελληνικά", tr: "Türkçe", sr: "Srpski", ru: "Русский", fr: "Français", es: "Español", it: "Italiano", pl: "Polski", nl: "Nederlands" };
const langName = (c) => LANG_NAMES[c] || String(c || "").toUpperCase();
const ROLE_OPTIONS = [
  { id: "regular", label: "Обикновени потребители" },
  { id: "water_owner", label: "Собственици на водоеми" },
  { id: "advertiser", label: "Рекламодатели" },
  { id: "admin", label: "Администратори" },
];
const EMPTY_FILTERS = { maxDays: "", languages: [], countries: [], roles: [], catches: "any", regMinDays: "", regMaxDays: "" };
const numOrNull = (v) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const fmtDay = (d) => { try { return d ? new Date(d).toLocaleDateString("bg-BG") : "-"; } catch { return "-"; } };

// what the server needs to know about the filters ("" -> null; in the individual mode only the chosen people)
function filtersBody(mode, f, picked) {
  if (mode === "people") return { userIds: picked.map((u) => u.id) };
  return {
    maxDays: numOrNull(f.maxDays), languages: f.languages, countries: f.countries, roles: f.roles, catches: f.catches,
    regMinDays: numOrNull(f.regMinDays), regMaxDays: numOrNull(f.regMaxDays),
  };
}

// a short text of the filters of a finished campaign (history)
function filtersText(raw) {
  let f = null;
  try { f = raw ? JSON.parse(raw) : null; } catch { f = null; }
  if (!f) return "";
  if (f.userIds && f.userIds.length) return `избрани хора: ${f.userIds.length}`;
  const out = [];
  if (f.maxDays) out.push(`до ${f.maxDays} дни`);
  if (f.languages && f.languages.length) out.push(`език: ${f.languages.map(langName).join(", ")}`);
  if (f.countries && f.countries.length) out.push(`държава: ${f.countries.join(", ")}`);
  if (f.roles && f.roles.length) out.push(`роля: ${f.roles.map((r) => (ROLE_OPTIONS.find((x) => x.id === r) || { label: r }).label).join(", ")}`);
  if (f.catches === "with") out.push("с улови");
  if (f.catches === "without") out.push("без улови");
  if (f.regMinDays != null) out.push(`регистрирани преди > ${f.regMinDays} дни`);
  if (f.regMaxDays != null) out.push(`регистрирани в последните ${f.regMaxDays} дни`);
  return out.join(" · ");
}

function Chip({ on, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1 rounded-full text-xs font-medium border ${
        on ? "bg-sky-600 text-white border-sky-600" : "bg-white dark:bg-card text-slate-600 dark:text-slate-300 border-slate-200 dark:border-border"
      }`}
    >
      {children}
    </button>
  );
}

const REASON_TEXT = { noEmail: "без имейл", optedOut: "отписан", unverified: "непотвърден имейл", cooldown: "получил е такова писмо наскоро" };
const STATUS_TEXT = { sent: "изпратено", failed: "неуспешно", sending: "неясно (не се изпраща повторно)" };

function LogPanel({ log }) {
  if (!log) return null;
  if (log.loading) return <div className="p-3"><Loader2 className="w-4 h-4 animate-spin text-slate-400" /></div>;
  if (!log.items.length) return <p className="p-3 text-xs text-slate-400">Още няма изпратени писма в тази кампания.</p>;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-border overflow-hidden mt-1.5">
      <div className="max-h-72 overflow-auto divide-y divide-slate-100 dark:divide-border">
        {log.items.map((r) => (
          <div key={r.user_id} className="px-3 py-1.5 text-xs flex flex-wrap gap-x-3 text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-800 dark:text-slate-100">{r.email}</span>
            <span>{r.full_name || "без име"}</span>
            <span className={r.status === "sent" ? "text-emerald-600" : r.status === "failed" ? "text-red-600" : "text-amber-600"}>{STATUS_TEXT[r.status] || r.status}</span>
            <span className="text-slate-400">{r.version === "both" ? "двуезично" : r.version === "bg" ? "на български" : "на английски"}</span>
            {r.error && <span className="text-red-600">{r.error}</span>}
          </div>
        ))}
      </div>
      <p className="px-3 py-1.5 text-xs text-slate-500 bg-slate-50 dark:bg-slate-900/40">Общо в списъка: {log.items.length}.</p>
    </div>
  );
}

const TABS = [
  { id: "bg", label: "Български", subject: "subject_bg", body: "body_bg" },
  { id: "en", label: "English", subject: "subject_en", body: "body_en" },
  { id: "both", label: "Двуезично", subject: "subject_both", body: null },
];

export default function AdminEmails() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const isAdmin = !user || hasRole(user, "admin");

  const [cfg, setCfg] = useState(null);
  const [loadErr, setLoadErr] = useState("");
  const [tpl, setTpl] = useState(null);
  const [tab, setTab] = useState("bg");
  const [opts, setOpts] = useState({ days: 5, verifiedOnly: true, bilingual: true, cooldownDays: 14, limit: 200 });
  const [preset, setPreset] = useState("reactivation");
  const [switching, setSwitching] = useState(false);
  const [mode, setMode] = useState("filters"); // "filters" | "people" (individual choice)
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [facets, setFacets] = useState(null);
  const [picked, setPicked] = useState([]);
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [showList, setShowList] = useState(true);
  const [showExcluded, setShowExcluded] = useState(false);
  const [exList, setExList] = useState({ items: [], total: 0, loading: false });
  const [openLog, setOpenLog] = useState(null); // { id, items, loading }
  const [list, setList] = useState({ items: [], total: 0, loading: false });
  const [counts, setCounts] = useState(null);
  const [countsErr, setCountsErr] = useState("");
  const [preview, setPreview] = useState({ subject: "", html: "", error: "" });
  const [replyTo, setReplyTo] = useState("");
  const [replyMsg, setReplyMsg] = useState({ ok: true, text: "" });
  const loadedReply = useRef("");
  const [testTo, setTestTo] = useState("");
  const [testMsg, setTestMsg] = useState({ ok: true, text: "" });
  const [testing, setTesting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [run, setRun] = useState(null); // { id, sent, failed, unknown, total, status, error }
  const [history, setHistory] = useState([]);
  const [saveState, setSaveState] = useState("");
  const stopRef = useRef(false);
  const loadedTpl = useRef(null);

  const loadHistory = useCallback(() => {
    base44.adminEmails.campaigns().then((r) => setHistory(r?.items || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    base44.adminEmails.config()
      .then((c) => {
        setCfg(c);
        setPreset(c.preset || "reactivation");
        if (c.presets && c.presets[0]) setFilters((p) => ({ ...p, roles: c.presets.find((x) => x.id === (c.preset || "reactivation"))?.roles || [] }));
        setTpl(c.template);
        loadedTpl.current = JSON.stringify(c.template);
        setTestTo(c.myEmail || "");
        setReplyTo(c.replyTo || "");
        loadedReply.current = c.replyTo || "";
      })
      .catch((e) => setLoadErr(e?.message || "Грешка при зареждане"));
    base44.adminEmails.facets().then(setFacets).catch(() => {});
    loadHistory();
  }, [isAdmin, loadHistory]);

  // everything the server needs to find the audience (the same for the counts, the list and the campaign)
  const audienceBody = () => ({
    days: opts.days || 1, verifiedOnly: opts.verifiedOnly, bilingual: opts.bilingual,
    cooldownDays: opts.cooldownDays === "" ? 0 : opts.cooldownDays, filters: filtersBody(mode, filters, picked), preset,
  });
  const audienceKey = JSON.stringify([preset, opts.days, opts.verifiedOnly, opts.bilingual, opts.cooldownDays, mode, filters, picked.map((u) => u.id)]);
  const noPeople = mode === "people" && picked.length === 0; // never ask the server with an empty list (an empty list would mean "everybody")

  // the counts of the audience (a short pause after the last change)
  useEffect(() => {
    if (!cfg) return undefined;
    if (noPeople) { setCounts({ total: 0, bg: 0, en: 0, both: 0, optedOut: 0, unknownLanguage: 0 }); setCountsErr(""); return undefined; }
    let cancelled = false;
    setCountsErr("");
    const h = setTimeout(() => {
      base44.adminEmails.audience(audienceBody())
        .then((r) => { if (!cancelled) setCounts(r); })
        .catch((e) => { if (!cancelled) setCountsErr(e?.message || "Грешка"); });
    }, 500);
    return () => { cancelled = true; clearTimeout(h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, audienceKey]);

  // the list of the people (only while it is open)
  useEffect(() => {
    if (!cfg || !showList) return undefined;
    if (noPeople) { setList({ items: [], total: 0, loading: false }); return undefined; }
    let cancelled = false;
    setList((p) => ({ ...p, loading: true }));
    const h = setTimeout(() => {
      base44.adminEmails.recipients(audienceBody())
        .then((r) => { if (!cancelled) setList({ items: r.items || [], total: r.total || 0, loading: false }); })
        .catch(() => { if (!cancelled) setList({ items: [], total: 0, loading: false }); });
    }, 600);
    return () => { cancelled = true; clearTimeout(h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, showList, audienceKey]);

  // the people the filters mean but who are left out (with the reason), only while it is open
  useEffect(() => {
    if (!cfg || !showExcluded) return undefined;
    if (noPeople) { setExList({ items: [], total: 0, loading: false }); return undefined; }
    let cancelled = false;
    setExList((p) => ({ ...p, loading: true }));
    const h = setTimeout(() => {
      base44.adminEmails.recipients({ ...audienceBody(), excluded: true })
        .then((r) => { if (!cancelled) setExList({ items: r.items || [], total: r.total || 0, loading: false }); })
        .catch(() => { if (!cancelled) setExList({ items: [], total: 0, loading: false }); });
    }, 600);
    return () => { cancelled = true; clearTimeout(h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, showExcluded, audienceKey]);

  // the search of people for the individual choice
  useEffect(() => {
    if (mode !== "people" || q.trim().length < 2) { setFound([]); return undefined; }
    let cancelled = false;
    const h = setTimeout(() => {
      base44.adminEmails.users(q.trim()).then((r) => { if (!cancelled) setFound(r?.items || []); }).catch(() => { if (!cancelled) setFound([]); });
    }, 400);
    return () => { cancelled = true; clearTimeout(h); };
  }, [q, mode]);

  // the draft of the texts is kept on the server (a pause after the last keystroke)
  useEffect(() => {
    if (!tpl || JSON.stringify(tpl) === loadedTpl.current) return undefined;
    setSaveState("…");
    const h = setTimeout(() => {
      base44.adminEmails.saveDraft(tpl, preset)
        .then(() => { loadedTpl.current = JSON.stringify(tpl); setSaveState("Черновата е запазена"); })
        .catch(() => setSaveState("Черновата не е запазена"));
    }, 1200);
    return () => clearTimeout(h);
  }, [tpl, preset]);

  // the address the answers go to: saved on the server a moment after the last keystroke
  useEffect(() => {
    if (!cfg || replyTo.trim() === loadedReply.current) return undefined;
    const v = replyTo.trim();
    if (v !== "" && !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(v)) { setReplyMsg({ ok: false, text: "Това не е валиден имейл адрес." }); return undefined; }
    setReplyMsg({ ok: true, text: "…" });
    const h = setTimeout(() => {
      base44.adminEmails.saveSettings({ replyTo: v })
        .then(() => { loadedReply.current = v; setReplyMsg({ ok: true, text: v ? "Запазено." : "Запазено: писмата няма да имат адрес за отговори." }); })
        .catch((e) => setReplyMsg({ ok: false, text: e?.message || "Не е запазено." }));
    }, 900);
    return () => clearTimeout(h);
  }, [replyTo, cfg]);

  // the preview: the finished e-mail as the recipient sees it
  useEffect(() => {
    if (!tpl) return undefined;
    let cancelled = false;
    const h = setTimeout(() => {
      base44.adminEmails.preview(tpl, tab)
        .then((r) => { if (!cancelled) setPreview({ subject: r.subject, html: r.html, error: "" }); })
        .catch((e) => { if (!cancelled) setPreview({ subject: "", html: "", error: e?.message || "Грешка" }); });
    }, 700);
    return () => { cancelled = true; clearTimeout(h); };
  }, [tpl, tab]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 text-center">
        <p className="text-slate-400 text-sm">{t("menuGroup.noAccess")}</p>
      </div>
    );
  }
  if (loadErr) return <div className="max-w-2xl mx-auto px-4 py-12 text-center text-sm text-red-600">{loadErr}</div>;
  if (!cfg || !tpl) {
    return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>;
  }

  const cur = TABS.find((x) => x.id === tab);
  const setField = (k, v) => setTpl((p) => ({ ...p, [k]: v }));
  const setOpt = (k, v) => setOpts((p) => ({ ...p, [k]: v }));
  const planned = counts && !noPeople ? Math.min(counts.total, opts.limit || 0) : 0;
  const setF = (k, v) => setFilters((p) => ({ ...p, [k]: v }));
  const toggleIn = (k, v) => setFilters((p) => ({ ...p, [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] }));
  const addPerson = (u) => setPicked((p) => (p.some((x) => x.id === u.id) || p.length >= 500 ? p : [...p, u]));
  const removePerson = (id) => setPicked((p) => p.filter((x) => x.id !== id));
  const running = run && run.status === "running";

  const resetDefaults = () => {
    setTpl(cfg.defaults);
  };

  // another text (e.g. the one for the owners of waters): the current one is saved first, the group of recipients follows the text
  const switchPreset = async (id) => {
    if (id === preset || switching) return;
    setSwitching(true);
    try {
      if (JSON.stringify(tpl) !== loadedTpl.current) await base44.adminEmails.saveDraft(tpl, preset);
      const c = await base44.adminEmails.config(id);
      loadedTpl.current = JSON.stringify(c.template);
      setCfg(c);
      setPreset(c.preset);
      setTpl(c.template);
      setSaveState("");
      if (mode === "filters") setFilters((p) => ({ ...p, roles: (c.presets || []).find((x) => x.id === c.preset)?.roles || [] }));
    } catch (e) {
      setSaveState(e?.message || "Не успях да сменя текста");
    } finally {
      setSwitching(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    setTestMsg({ ok: true, text: "" });
    try {
      const r = await base44.adminEmails.test(tpl, tab, testTo.trim(), replyTo.trim());
      const sent = r?.sent || [];
      const failed = r?.failed || [];
      setTestMsg({
        ok: failed.length === 0,
        text: failed.length === 0
          ? (sent.length > 1 ? `Тестовото писмо е изпратено до ${sent.length} адреса: ${sent.join(", ")}.` : `Тестовото писмо е изпратено до ${sent[0] || testTo.trim()}.`)
          : `Изпратено до: ${sent.join(", ") || "никой"}. Неуспешно: ${failed.map((f) => `${f.to} (${f.error})`).join("; ")}.`,
      });
    } catch (e) {
      setTestMsg({ ok: false, text: e?.message || "Неуспешно изпращане" });
    } finally {
      setTesting(false);
    }
  };

  // who got a campaign (a click on its row in the history, or the button under the progress)
  const showLog = async (id, forceOpen = false) => {
    if (!forceOpen && openLog && openLog.id === id) { setOpenLog(null); return; }
    setOpenLog({ id, items: [], loading: true });
    try {
      const r = await base44.adminEmails.log(id);
      setOpenLog({ id, items: r?.items || [], loading: false });
    } catch {
      setOpenLog({ id, items: [], loading: false });
    }
  };

  // sends the next batches until the campaign is done, stopped or something fails
  const loop = async (id) => {
    stopRef.current = false;
    for (;;) {
      if (stopRef.current) return;
      let r;
      try {
        r = await base44.adminEmails.sendBatch(id);
      } catch (e) {
        setRun((p) => ({ ...p, status: "paused", error: e?.message || "Грешка при изпращане. Натисни „Продължи“." }));
        return;
      }
      // a batch that was already on its way when "Спри" was pressed only updates the numbers (the status stays "stopped")
      setRun((p) => ({
        ...p, sent: r.totalSent, failed: r.totalFailed, unknown: r.totalUnknown,
        status: stopRef.current ? "stopped" : (r.done ? "done" : "running"),
        error: r.errors && r.errors.length ? r.errors[0] : p.error,
      }));
      if (stopRef.current) { loadHistory(); showLog(id, true); return; }
      if (r.done) { loadHistory(); showLog(id, true); return; }
    }
  };

  const startSending = async () => {
    setConfirming(false);
    setRun({ id: null, sent: 0, failed: 0, unknown: 0, total: planned, status: "running", error: "" });
    try {
      const { id } = await base44.adminEmails.start({ ...audienceBody(), limit: opts.limit || 1, template: tpl, replyTo: replyTo.trim() });
      setRun((p) => ({ ...p, id }));
      await loop(id);
    } catch (e) {
      setRun((p) => ({ ...p, status: "error", error: e?.message || "Грешка" }));
    }
  };

  const resume = async () => {
    setRun((p) => ({ ...p, status: "running", error: "" }));
    await loop(run.id);
  };

  const stop = async () => {
    stopRef.current = true;
    try { await base44.adminEmails.stop(run.id); } catch { /* the page stops anyway */ }
    setRun((p) => ({ ...p, status: "stopped" }));
    loadHistory();
    setTimeout(() => showLog(run.id, true), 1500); // after the batch that was already on its way has ended
  };

  const pct = run && run.total > 0 ? Math.min(100, Math.round(((run.sent + run.failed + run.unknown) / run.total) * 100)) : 0;

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-4">
      <div>
        <h1 className="text-lg font-bold text-slate-800 dark:text-slate-100">Имейли до потребителите</h1>
        <p className="text-xs text-slate-500 mt-1">
          Писмо до потребителите, които не са отваряли приложението от известно време. Първо виж писмото, изпрати си тест, после изпрати.
          Всеки получава връзка за отписване с един клик (само от такива писма; съобщенията за вход и парола не се променят).
        </p>
      </div>

      {!cfg.smtp && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm p-3">
          SMTP не е настроен: тестове и изпращане няма да работят. Настрой го в Администрация → Настройка.
        </div>
      )}

      <Card title="1. Кого да изпратим">
        <div className="flex gap-2 flex-wrap">
          <Chip on={mode === "filters"} onClick={() => setMode("filters")}>По филтри</Chip>
          <Chip on={mode === "people"} onClick={() => setMode("people")}>Избрани хора</Chip>
        </div>

        {mode === "filters" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <NumberField label="Неотваряли приложението повече от (дни)" value={opts.days} onChange={(v) => setOpt("days", v)} min={1} max={3650} />
              <NumberField label="но не повече от (дни; празно = без горна граница)" value={filters.maxDays} onChange={(v) => setF("maxDays", v)} min={1} max={3650} />
              <NumberField label="Регистрирани преди повече от (дни)" value={filters.regMinDays} onChange={(v) => setF("regMinDays", v)} min={0} max={10000} />
              <NumberField label="Регистрирани през последните (дни)" value={filters.regMaxDays} onChange={(v) => setF("regMaxDays", v)} min={0} max={10000} />
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Вид потребител <span className="font-normal text-slate-400">(нищо избрано = всички)</span></p>
              <div className="flex gap-2 flex-wrap">
                {ROLE_OPTIONS.map((r) => <Chip key={r.id} on={filters.roles.includes(r.id)} onClick={() => toggleIn("roles", r.id)}>{r.label}</Chip>)}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Език на приложението <span className="font-normal text-slate-400">(нищо избрано = всички)</span></p>
              <div className="flex gap-2 flex-wrap">
                {(facets?.languages || []).map((l) => (
                  <Chip key={l.code} on={filters.languages.includes(l.code)} onClick={() => toggleIn("languages", l.code)}>{langName(l.code)} ({l.n})</Chip>
                ))}
                {!facets && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
              </div>
            </div>

            <details className="text-xs" open={filters.countries.length > 0}>
              <summary className="cursor-pointer text-xs font-medium text-slate-600 dark:text-slate-300">
                Държава{filters.countries.length ? `: ${filters.countries.join(", ")}` : " (нищо избрано = всички)"}
              </summary>
              <div className="flex gap-2 flex-wrap mt-2">
                {(facets?.countries || []).map((c) => (
                  <Chip key={c.code} on={filters.countries.includes(c.code)} onClick={() => toggleIn("countries", c.code)}>{c.code} ({c.n})</Chip>
                ))}
                {facets && facets.countries.length === 0 && <span className="text-slate-400">Още няма записани държави.</span>}
              </div>
            </details>

            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
              <span>Улови</span>
              <select value={filters.catches} onChange={(e) => setF("catches", e.target.value)} className="rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-2 py-1.5 text-sm">
                <option value="any">всички</option>
                <option value="with">само които са записвали улов</option>
                <option value="without">само които не са записвали улов</option>
              </select>
            </label>
            {JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS) && (
              <button type="button" onClick={() => setFilters(EMPTY_FILTERS)} className="text-xs text-slate-500 hover:text-slate-700 inline-flex items-center gap-1">
                <RotateCcw className="w-3.5 h-3.5" /> Изчисти филтрите
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">
              Търси по имейл или име и добави хората един по един. При избрани хора не се прилагат филтрите и периодът на неактивност;
              отписаните от такива писма не се включват никога.
            </p>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="имейл или име (поне 2 букви)" className={inputCls} />
            {found.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-border divide-y divide-slate-100 dark:divide-border">
                {found.map((u) => {
                  const on = picked.some((x) => x.id === u.id);
                  return (
                    <div key={u.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-slate-800 dark:text-slate-100">{u.email}</div>
                        <div className="text-xs text-slate-500 truncate">
                          {u.full_name || "без име"} · {u.language ? langName(String(u.language).slice(0, 2).toLowerCase()) : "без език"} · последна активност {fmtDay(u.last_active)}
                          {u.notify_news === false && <span className="text-red-600"> · отписан</span>}
                          {!u.email_verified && <span className="text-amber-600"> · непотвърден имейл</span>}
                        </div>
                      </div>
                      <button type="button" disabled={on} onClick={() => addPerson(u)} className="rounded-lg border border-slate-300 text-xs px-3 py-1.5 disabled:opacity-40">{on ? "Добавен" : "Добави"}</button>
                    </div>
                  );
                })}
              </div>
            )}
            {q.trim().length >= 2 && found.length === 0 && <p className="text-xs text-slate-400">Няма намерени хора.</p>}
            <div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Избрани: {picked.length}</p>
              <div className="flex gap-2 flex-wrap">
                {picked.map((u) => (
                  <span key={u.id} className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-950/30 border border-sky-200 text-sky-800 dark:text-sky-200 text-xs pl-3 pr-1.5 py-1">
                    {u.email}
                    <button type="button" aria-label="Махни" onClick={() => removePerson(u.id)} className="p-0.5 rounded-full hover:bg-sky-100"><X className="w-3.5 h-3.5" /></button>
                  </span>
                ))}
                {picked.length === 0 && <span className="text-xs text-slate-400">Още никой не е избран.</span>}
              </div>
              {picked.length > 0 && <button type="button" onClick={() => setPicked([])} className="mt-2 text-xs text-slate-500 hover:text-slate-700">Изчисти избора</button>}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1">
          <NumberField label="Не изпращай на получили такова писмо през последните (дни)" value={opts.cooldownDays} onChange={(v) => setOpt("cooldownDays", v)} min={0} max={365} />
          <NumberField label="Най-много писма в това изпращане" value={opts.limit} onChange={(v) => setOpt("limit", v)} min={1} max={5000} />
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={opts.verifiedOnly} onChange={(e) => setOpt("verifiedOnly", e.target.checked)} className="mt-1" />
          <span>Само потвърдени имейл адреси</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={opts.bilingual} onChange={(e) => setOpt("bilingual", e.target.checked)} className="mt-1" />
          <span>
            <b>Двуезично писмо (български и английски) за всички.</b> Оставя се включено, докато езикът на приложението не е записан
            за всички потребители. Когато го махнеш, всеки получава писмо на езика на приложението си: български за bg, английски за
            всички други езици; при още непознат език писмото пак е двуезично.
          </span>
        </label>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/40 p-3 text-sm text-slate-700 dark:text-slate-200">
          {countsErr ? <span className="text-red-600">{countsErr}</span> : !counts ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" /> : (
            <div className="space-y-2">
              <div><b>{counts.total}</b> получатели отговарят на условията{counts.total > (opts.limit || 0) ? ` – ще се изпратят първите ${opts.limit} (лимитът на това изпращане; виж по-горе)` : ""}.</div>
              {counts.breakdown && !noPeople && (
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                  <div>Всички потребители в платформата: {counts.breakdown.allUsers}.</div>
                  <div>По избраните от теб филтри: {counts.breakdown.base}.</div>
                  {counts.breakdown.noEmail > 0 && <div>– без имейл адрес: {counts.breakdown.noEmail}.</div>}
                  {counts.breakdown.optedOut > 0 && <div>– отписани от такива писма: {counts.breakdown.optedOut} (никога не им се пише).</div>}
                  {counts.breakdown.unverified > 0 && <div>– с непотвърден имейл: {counts.breakdown.unverified} (за да ги включиш, махни отметката „Само потвърдени имейл адреси“).</div>}
                  {counts.breakdown.cooldown > 0 && <div>– вече получили такова писмо през последните {opts.cooldownDays === "" ? 0 : opts.cooldownDays} дни: {counts.breakdown.cooldown} (намали дните или въведи 0).</div>}
                  <div className="font-medium">= {counts.breakdown.eligible} получатели.</div>
                </div>
              )}
              <div className="text-xs text-slate-500">
                {opts.bilingual
                  ? `Двуезично писмо: ${counts.both}.`
                  : `На български: ${counts.bg} · на английски: ${counts.en} · двуезично (непознат език): ${counts.both}.`}
                {" "}Без записан език: {counts.unknownLanguage}.
              </div>
            </div>
          )}
        </div>
        <p className="text-xs text-slate-500">
          „Най-много писма в това изпращане“ е само предпазна граница срещу случайно масово изпращане и срещу дневния лимит на пощенския ти доставчик
          (по подразбиране 200, до 5000). Не е правило на платформата. Писмата тръгват на порции по 10, но това е техническа стъпка, не ограничение.
          Ако получателите са повече от лимита, увеличи го или изпрати отново: следващото изпращане взема само онези, които още не са получили писмо.
        </p>

        <div>
          <button type="button" onClick={() => setShowList((v) => !v)} className="text-xs text-sky-700 dark:text-sky-300 hover:underline">
            {showList ? "Скрий списъка на получателите" : "Покажи кои точно са получателите"}
          </button>
        </div>
        {showList && (
          <div className="rounded-xl border border-slate-200 dark:border-border overflow-hidden">
            {list.loading ? <div className="p-3"><Loader2 className="w-4 h-4 animate-spin text-slate-400" /></div> : list.items.length === 0 ? (
              <p className="p-3 text-xs text-slate-400">Няма получатели.</p>
            ) : (
              <>
                <p className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900/40 text-slate-600 dark:text-slate-300">
                  В реда, в който ще бъдат изпратени. Ще получат: <b>{Math.min(list.total, opts.limit || 0)}</b> от {list.total}.
                </p>
                <div className="max-h-80 overflow-auto divide-y divide-slate-100 dark:divide-border">
                  {list.items.map((r, i) => {
                    const over = i >= (opts.limit || 0);
                    return (
                      <div key={r.id} className={`px-3 py-1.5 text-xs flex flex-wrap gap-x-3 ${over ? "opacity-50" : ""} text-slate-600 dark:text-slate-300`}>
                        <span className="text-slate-400 w-7">{i + 1}.</span>
                        <span className="font-medium text-slate-800 dark:text-slate-100">{r.email}</span>
                        <span>{r.full_name || "без име"}</span>
                        <span>{r.language ? langName(String(r.language).slice(0, 2).toLowerCase()) : "без език"}</span>
                        <span>{r.country || "-"}</span>
                        <span>активен: {fmtDay(r.last_active)}</span>
                        <span className="text-slate-400">{r.version === "both" ? "двуезично" : r.version === "bg" ? "на български" : "на английски"}</span>
                        {over && <span className="text-amber-600">над лимита</span>}
                      </div>
                    );
                  })}
                </div>
                {list.total > list.items.length && <p className="px-3 py-1.5 text-xs text-slate-500 bg-slate-50 dark:bg-slate-900/40">Показани са първите {list.items.length} от {list.total}.</p>}
              </>
            )}
          </div>
        )}

        <div>
          <button type="button" onClick={() => setShowExcluded((v) => !v)} className="text-xs text-sky-700 dark:text-sky-300 hover:underline">
            {showExcluded ? "Скрий изключените" : "Покажи кои са изключени и защо"}
          </button>
        </div>
        {showExcluded && (
          <div className="rounded-xl border border-slate-200 dark:border-border overflow-hidden">
            {exList.loading ? <div className="p-3"><Loader2 className="w-4 h-4 animate-spin text-slate-400" /></div> : exList.items.length === 0 ? (
              <p className="p-3 text-xs text-slate-400">Никой от избраните по филтрите не е изключен.</p>
            ) : (
              <>
                <div className="max-h-64 overflow-auto divide-y divide-slate-100 dark:divide-border">
                  {exList.items.map((r) => (
                    <div key={r.id} className="px-3 py-1.5 text-xs flex flex-wrap gap-x-3 text-slate-600 dark:text-slate-300">
                      <span className="font-medium text-slate-800 dark:text-slate-100">{r.email || "(без имейл)"}</span>
                      <span>{r.full_name || "без име"}</span>
                      <span className="text-amber-600">{REASON_TEXT[r.reason] || r.reason}</span>
                    </div>
                  ))}
                </div>
                {exList.total > exList.items.length && <p className="px-3 py-1.5 text-xs text-slate-500 bg-slate-50 dark:bg-slate-900/40">Показани са първите {exList.items.length} от {exList.total}.</p>}
              </>
            )}
          </div>
        )}
      </Card>

      <Card title="2. Текст" hint={`Темата и текстът се пазят автоматично като чернова (за всеки от готовите текстове поотделно). ${saveState}`}>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Готов текст</p>
          <div className="flex gap-2 flex-wrap">
            {(cfg.presets || []).map((x) => <Chip key={x.id} on={preset === x.id} onClick={() => switchPreset(x.id)}>{x.label}</Chip>)}
            {switching && <Loader2 className="w-4 h-4 animate-spin text-slate-400 self-center" />}
          </div>
          <p className="text-xs text-slate-500">При смяна на текста се предлага и подходящата група получатели (вид потребител). Можеш да я промениш в раздел 1.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {TABS.map((x) => (
            <button
              key={x.id}
              onClick={() => setTab(x.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                tab === x.id ? "bg-sky-600 text-white border-sky-600" : "bg-white dark:bg-card text-slate-600 dark:text-slate-300 border-slate-200 dark:border-border"
              }`}
            >
              {x.label}
            </button>
          ))}
          <button onClick={resetDefaults} className="ml-auto inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700">
            <RotateCcw className="w-3.5 h-3.5" /> Върни стандартния шаблон
          </button>
        </div>
        <label className="block text-xs text-slate-500">
          {tab === "both" ? "Тема на двуезичното писмо" : "Тема"}
          <input value={tpl[cur.subject] || ""} onChange={(e) => setField(cur.subject, e.target.value)} className={`${inputCls} mt-1`} maxLength={200} />
        </label>
        {cur.body ? (
          <label className="block text-xs text-slate-500">
            Текст
            <textarea
              value={tpl[cur.body] || ""}
              onChange={(e) => setField(cur.body, e.target.value)}
              rows={18}
              className={`${inputCls} mt-1 font-mono text-[12.5px] leading-relaxed`}
            />
          </label>
        ) : (
          <p className="text-xs text-slate-500">
            Двуезичното писмо съдържа първо българския, после английския текст (от другите два раздела). Тук се задава само общата му тема.
          </p>
        )}
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">Как се форматира текстът</summary>
          <ul className="list-disc ml-5 mt-1 space-y-0.5">{MARKUP_HELP.map((x) => <li key={x}>{x}</li>)}</ul>
        </details>
      </Card>

      <Card title="3. Как изглежда писмото">
        {preview.error ? <p className="text-sm text-red-600">{preview.error}</p> : (
          <>
            <p className="text-xs text-slate-500">Тема: <b className="text-slate-700 dark:text-slate-200">{preview.subject}</b></p>
            <iframe title="Преглед на писмото" srcDoc={preview.html} sandbox="" className="w-full h-[560px] rounded-xl border border-slate-200 dark:border-border bg-white" />
          </>
        )}
      </Card>

      <Card title="Подател и отговори">
        <p className="text-sm text-slate-700 dark:text-slate-200">
          Писмата тръгват от: <b>{cfg.from || "(не е зададен изпращач)"}</b>
        </p>
        {cfg.sender?.free && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm p-3">
            Това е адрес от безплатна поща ({cfg.sender.email}). Домейнът не е ваш и не може да бъде удостоверен, затова масовите писма от такъв адрес
            много по-често попадат в спам. Използвай адрес на свой домейн (например no-reply@catchcount.app) и го смени в настройките за SMTP в Администрация.
          </div>
        )}
        <label className="block text-xs text-slate-500">
          Отговорите да идват на (по избор)
          <input
            value={replyTo}
            onChange={(e) => setReplyTo(e.target.value)}
            placeholder="напр. личен имейл (по избор)"
            className={`${inputCls} mt-1`}
            maxLength={200}
          />
        </label>
        <p className="text-xs text-slate-500">
          Когато получател натисне „Отговори“, писмото отива на този адрес, а не на изпращача. Нужно е, ако изпращачът е от типа no-reply. Прилага се за тестовете и за следващите изпращания.
        </p>
        {replyMsg.text && <p className={`text-xs ${replyMsg.ok ? "text-emerald-600" : "text-red-600"}`}>{replyMsg.text}</p>}
      </Card>

      <Card title="4. Тест" hint="Изпраща писмо (с тема, започваща с [ТЕСТ]) до посочения адрес, във версията от избрания по-горе раздел. За няколко адреса ги раздели със запетая (най-много 10); всеки получава свое писмо.">
        <div className="flex gap-2 flex-wrap">
          <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="имейл за тест (няколко - със запетая)" className={`${inputCls} flex-1 min-w-[200px]`} />
          <button
            onClick={sendTest}
            disabled={testing || !testTo.trim() || !cfg.smtp}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-700 text-white text-sm px-4 py-2 disabled:opacity-50"
          >
            {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <MailCheck className="w-4 h-4" />} Изпрати тест
          </button>
        </div>
        {testMsg.text && <p className={`text-sm ${testMsg.ok ? "text-emerald-600" : "text-red-600"}`}>{testMsg.text}</p>}
      </Card>

      <Card title="5. Изпращане">
        {!run || run.status === "done" || run.status === "stopped" || run.status === "error" ? (
          <>
            {!confirming ? (
              <button
                onClick={() => setConfirming(true)}
                disabled={!cfg.smtp || !counts || planned === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 text-white font-medium text-sm px-5 py-2.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" /> Изпрати на {planned} получатели
              </button>
            ) : (
              <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/20 p-3 space-y-2">
                <p className="text-sm text-red-700 dark:text-red-300">
                  Ще бъдат изпратени до <b>{planned}</b> писма. Изпратено писмо не може да се върне. Тествал ли си го?
                </p>
                <div className="flex gap-2">
                  <button onClick={startSending} className="rounded-lg bg-red-600 text-white text-sm px-4 py-2">Да, изпрати</button>
                  <button onClick={() => setConfirming(false)} className="rounded-lg border border-slate-300 text-sm px-4 py-2 text-slate-700 dark:text-slate-200">Отказ</button>
                </div>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Писмата тръгват на малки порции, докато страницата е отворена. Ако я затвориш, изпращането спира там, където е стигнало, и
              следващо изпращане продължава със същите условия само с хората, които още не са получили писмо.
              Провери в доставчика си на поща колко писма на ден позволява (безплатен Gmail: около 500, Google Workspace: 2 000).
            </p>
          </>
        ) : null}
        {run && (
          <div className="space-y-2">
            <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-200">
              Изпратени: <b>{run.sent}</b> от {run.total}
              {run.failed > 0 && <span className="text-red-600"> · неуспешни: {run.failed}</span>}
              {run.unknown > 0 && <span className="text-amber-600"> · неясни: {run.unknown}</span>}
              {run.status === "done" && <span className="text-emerald-600"> · готово</span>}
              {run.status === "stopped" && <span className="text-amber-600"> · спряно</span>}
            </p>
            {run.error && <p className="text-xs text-red-600">{run.error}</p>}
            <div className="flex gap-2">
              {running && (
                <button onClick={stop} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 text-sm px-4 py-2 text-slate-700 dark:text-slate-200">
                  <Square className="w-4 h-4" /> Спри
                </button>
              )}
              {run.status === "paused" && (
                <button onClick={resume} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 text-white text-sm px-4 py-2">
                  <Send className="w-4 h-4" /> Продължи
                </button>
              )}
              {running && <Loader2 className="w-4 h-4 animate-spin text-slate-400 self-center" />}
              {run.id && !running && <button type="button" onClick={() => showLog(run.id)} className="text-xs text-sky-700 dark:text-sky-300 hover:underline">{openLog && openLog.id === run.id ? "Скрий кои получиха писмото" : "Покажи кои получиха писмото"}</button>}
            </div>
            {openLog && openLog.id === run.id && <LogPanel log={openLog} />}
          </div>
        )}
      </Card>

      <Card title="Последни изпращания">
        {history.length === 0 ? <p className="text-xs text-slate-400">Още няма изпращания.</p> : (
          <div className="space-y-1">
            {history.map((h) => (
              <div key={h.id} className="border-b border-slate-100 dark:border-border py-1.5">
                <button type="button" onClick={() => showLog(h.id)} className="w-full text-left flex flex-wrap gap-x-3 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-medium">{new Date(h.created_at).toLocaleString("bg-BG")}</span>
                  <span>неактивни &gt; {h.days} дни</span>
                  <span>{h.bilingual ? "двуезично" : "по език"}</span>
                  {h.kind === "owners" && <span>текст за собственици</span>}
                  {filtersText(h.filters) && <span className="text-slate-500">{filtersText(h.filters)}</span>}
                  <span className="text-emerald-600">изпратени {h.sent}</span>
                  {h.failed > 0 && <span className="text-red-600">неуспешни {h.failed}</span>}
                  {h.unknown > 0 && <span className="text-amber-600">неясни {h.unknown}</span>}
                  <span className="text-slate-400">{h.status === "running" ? "започнато" : h.status === "done" ? "готово" : "спряно"}</span>
                  <span className="text-sky-700 dark:text-sky-300">{openLog && openLog.id === h.id ? "скрий получателите" : "виж получателите"}</span>
                </button>
                {openLog && openLog.id === h.id && <LogPanel log={openLog} />}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
