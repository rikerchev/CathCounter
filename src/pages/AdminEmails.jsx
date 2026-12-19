import React, { useCallback, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { hasRole } from "@/lib/roles";
import { useLanguage } from "@/lib/i18n";
import { Loader2, Send, MailCheck, RotateCcw, Square } from "lucide-react";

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
  const [counts, setCounts] = useState(null);
  const [countsErr, setCountsErr] = useState("");
  const [preview, setPreview] = useState({ subject: "", html: "", error: "" });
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
        setTpl(c.template);
        loadedTpl.current = JSON.stringify(c.template);
        setTestTo(c.myEmail || "");
      })
      .catch((e) => setLoadErr(e?.message || "Грешка при зареждане"));
    loadHistory();
  }, [isAdmin, loadHistory]);

  // the counts of the audience (a short pause after the last change)
  useEffect(() => {
    if (!cfg) return undefined;
    let cancelled = false;
    setCountsErr("");
    const h = setTimeout(() => {
      base44.adminEmails.audience({
        days: opts.days || 1, verifiedOnly: opts.verifiedOnly, bilingual: opts.bilingual, cooldownDays: opts.cooldownDays === "" ? 0 : opts.cooldownDays,
      })
        .then((r) => { if (!cancelled) setCounts(r); })
        .catch((e) => { if (!cancelled) setCountsErr(e?.message || "Грешка"); });
    }, 500);
    return () => { cancelled = true; clearTimeout(h); };
  }, [cfg, opts.days, opts.verifiedOnly, opts.bilingual, opts.cooldownDays]);

  // the draft of the texts is kept on the server (a pause after the last keystroke)
  useEffect(() => {
    if (!tpl || JSON.stringify(tpl) === loadedTpl.current) return undefined;
    setSaveState("…");
    const h = setTimeout(() => {
      base44.adminEmails.saveDraft(tpl)
        .then(() => { loadedTpl.current = JSON.stringify(tpl); setSaveState("Черновата е запазена"); })
        .catch(() => setSaveState("Черновата не е запазена"));
    }, 1200);
    return () => clearTimeout(h);
  }, [tpl]);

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
  const planned = counts ? Math.min(counts.total, opts.limit || 0) : 0;
  const running = run && run.status === "running";

  const resetDefaults = () => {
    setTpl(cfg.defaults);
  };

  const sendTest = async () => {
    setTesting(true);
    setTestMsg({ ok: true, text: "" });
    try {
      await base44.adminEmails.test(tpl, tab, testTo.trim());
      setTestMsg({ ok: true, text: `Тестовото писмо е изпратено до ${testTo.trim()}.` });
    } catch (e) {
      setTestMsg({ ok: false, text: e?.message || "Неуспешно изпращане" });
    } finally {
      setTesting(false);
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
      if (stopRef.current) { loadHistory(); return; }
      if (r.done) { loadHistory(); return; }
    }
  };

  const startSending = async () => {
    setConfirming(false);
    setRun({ id: null, sent: 0, failed: 0, unknown: 0, total: planned, status: "running", error: "" });
    try {
      const { id } = await base44.adminEmails.start({
        days: opts.days || 1, verifiedOnly: opts.verifiedOnly, bilingual: opts.bilingual,
        cooldownDays: opts.cooldownDays === "" ? 0 : opts.cooldownDays, limit: opts.limit || 1, template: tpl,
      });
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
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <NumberField label="Неотваряли приложението повече от (дни)" value={opts.days} onChange={(v) => setOpt("days", v)} min={1} max={3650} />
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
            <div className="space-y-1">
              <div><b>{counts.total}</b> получатели отговарят на условията{counts.total > (opts.limit || 0) ? ` (ще се изпратят първите ${opts.limit})` : ""}.</div>
              <div className="text-xs text-slate-500">
                {opts.bilingual
                  ? `Двуезично писмо: ${counts.both}.`
                  : `На български: ${counts.bg} · на английски: ${counts.en} · двуезично (непознат език): ${counts.both}.`}
                {" "}Без записан език: {counts.unknownLanguage}. Отписани от такива писма (в същия период): {counts.optedOut}.
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card title="2. Текст" hint={`Темата и текстът се пазят автоматично като чернова. ${saveState}`}>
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

      <Card title="4. Тест" hint="Изпраща едно писмо (с тема, започваща с [ТЕСТ]) до посочения адрес, във версията от избрания по-горе раздел.">
        <div className="flex gap-2 flex-wrap">
          <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="имейл за тест" className={`${inputCls} flex-1 min-w-[200px]`} />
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
            </div>
          </div>
        )}
      </Card>

      <Card title="Последни изпращания">
        {history.length === 0 ? <p className="text-xs text-slate-400">Още няма изпращания.</p> : (
          <div className="space-y-1">
            {history.map((h) => (
              <div key={h.id} className="flex flex-wrap gap-x-3 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-100 dark:border-border py-1.5">
                <span className="font-medium">{new Date(h.created_at).toLocaleString("bg-BG")}</span>
                <span>неактивни &gt; {h.days} дни</span>
                <span>{h.bilingual ? "двуезично" : "по език"}</span>
                <span className="text-emerald-600">изпратени {h.sent}</span>
                {h.failed > 0 && <span className="text-red-600">неуспешни {h.failed}</span>}
                {h.unknown > 0 && <span className="text-amber-600">неясни {h.unknown}</span>}
                <span className="text-slate-400">{h.status === "running" ? "започнато" : h.status === "done" ? "готово" : "спряно"}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
