import React, { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Mail, Loader2, CheckCheck, ChevronDown, ChevronUp, Users } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import { useToast } from "@/components/ui/use-toast";
import { localizeMessage } from "@/lib/inboxText";
import { pushStatus } from "@/lib/pushClient";

// v6.061 — "Съобщения": the inbox of the signed-in user (the messages of the organizers of the competitions and leagues he takes part in),
// and "Изпратени": what he sent as an organizer, with what happened with it for every recipient (received in the app, read, a phone
// notification, or "no account — cannot receive"). The messages are kept on the server (180 days), they do not depend on the Competition
// mode or on a session. See server/routes/messages.ts.

function whenText(iso, lang) {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  try { return d.toLocaleString(lang || undefined, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return d.toLocaleString(); }
}

function fill(text, vars) {
  return Object.keys(vars).reduce((s, k) => s.split(`{${k}}`).join(String(vars[k])), text);
}

function InboxTab({ onChanged }) {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [items, setItems] = useState(null);
  const [error, setError] = useState(false);
  const [openId, setOpenId] = useState(params.get("open") || "");
  const { toast } = useToast();
  // the phone alert needs the notifications switched on (Настройки и известия); otherwise the message waits here until the app is opened
  const [push, setPush] = useState("on");
  useEffect(() => { pushStatus().then(setPush).catch(() => {}); }, []);

  const load = useCallback(async () => {
    try {
      const res = await base44.messages.inbox(50);
      setItems((res && res.items) || []);
      setError(false);
    } catch {
      setError(true);
      setItems((x) => x || []);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const markRead = useCallback(async (id) => {
    setItems((list) => (list || []).map((x) => (x.id === id && !x.read_at ? { ...x, read_at: new Date().toISOString() } : x)));
    try {
      await base44.messages.read(id);
      onChanged();
    } catch {
      // it is marked again the next time it is opened
    }
  }, [onChanged]);

  // a message opened from the bell / from the notification is read at once
  useEffect(() => {
    if (!openId || !items) return;
    const m = items.find((x) => x.id === openId);
    if (m && !m.read_at) markRead(openId);
  }, [openId, items]); // eslint-disable-line react-hooks/exhaustive-deps

  // v6.068 — the person who reserved confirms / declines the change of his reservation (function answer-reservation-change)
  const [answering, setAnswering] = useState("");
  async function answer(m, ans) {
    const a = m.action;
    if (!a || answering) return;
    if (ans === "decline" && !window.confirm(t("rb.declineAsk"))) return;
    setAnswering(m.id);
    try {
      const res = await base44.functions.invoke("answer-reservation-change", { reservation_id: a.reservation_id, answer: ans });
      const state = res && res.state === "gone" ? "" : (res && res.state) || (ans === "confirm" ? "confirmed" : "declined");
      setItems((list) => (list || []).map((x) => (x.id === m.id ? { ...x, action: state ? { ...a, state } : null } : x)));
      toast({ title: t("rb.answerSent") });
    } catch {
      toast({ title: t("rb.answerFailed"), variant: "destructive" });
    } finally {
      setAnswering("");
    }
  }

  async function readAll() {
    setItems((list) => (list || []).map((x) => (x.read_at ? x : { ...x, read_at: new Date().toISOString() })));
    try { await base44.messages.readAll(); onChanged(); } catch { /* ignore */ }
  }

  if (items === null) return <p className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {t("inb.loading")}</p>;
  const unread = items.filter((x) => !x.read_at).length;
  return (
    <div className="space-y-3" data-testid="inbox-list">
      {error && <p className="text-xs text-red-500">{t("inb.error")}</p>}
      {(push === "off" || push === "denied") && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/40 p-3 space-y-2" data-testid="inbox-push-hint">
          <p className="text-xs text-amber-800 dark:text-amber-300">{t("inb.pushOff")}</p>
          <Button size="sm" variant="outline" className="min-h-[36px] text-xs" onClick={() => navigate("/app-settings")}>{t("inb.pushBtn")}</Button>
        </div>
      )}
      {unread > 0 && (
        <Button size="sm" variant="outline" onClick={readAll} className="min-h-[36px] text-xs" data-testid="inbox-read-all">
          <CheckCheck className="w-3.5 h-3.5 mr-1" /> {t("inb.markAll")}
        </Button>
      )}
      {items.length === 0 && <p className="text-sm text-slate-400" data-testid="inbox-empty">{t("inb.none")}</p>}
      {items.map((m) => {
        const isOpen = openId === m.id;
        const lm = localizeMessage(m, t);
        const heading = lm.title || m.scope_title || t(`inb.kind.${m.kind || "message"}`);
        return (
          <div key={m.id} className={`rounded-2xl border p-3 shadow-sm ${!m.read_at ? "bg-cyan-50 border-cyan-200 dark:bg-cyan-950/20 dark:border-cyan-900/50" : "bg-white border-slate-100 dark:bg-card dark:border-border"}`} data-testid="inbox-item">
            <button
              className="w-full text-left"
              onClick={() => { setOpenId(isOpen ? "" : m.id); if (!isOpen && !m.read_at) markRead(m.id); }}
            >
              <div className="flex items-start gap-2">
                <Mail className={`w-4 h-4 mt-0.5 shrink-0 ${!m.read_at ? "text-cyan-600" : "text-slate-400"}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-800 dark:text-foreground break-words">
                    {heading}
                    {!m.read_at && <span className="ml-2 text-[10px] font-bold uppercase bg-red-500 text-white rounded-full px-1.5 py-0.5 align-middle">{t("inb.new")}</span>}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {t(`inb.kind.${m.kind || "message"}`)}{m.sender_name ? ` · ${t("inb.from")}: ${m.sender_name}` : ""} · {whenText(m.created_at, lang)}
                  </p>
                  <p className={`text-sm text-slate-600 dark:text-muted-foreground mt-1.5 whitespace-pre-wrap break-words ${isOpen ? "" : "line-clamp-2"}`}>{lm.body}</p>
                </div>
                {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
              </div>
            </button>
            {m.action && m.action.type === "reservation" && (
              <div className="mt-2 pl-6" data-testid="reservation-answer">
                {m.action.state === "pending" ? (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" className="min-h-[40px] bg-emerald-600 hover:bg-emerald-700 text-white" disabled={answering === m.id} onClick={() => answer(m, "confirm")} data-testid="answer-confirm">
                      {answering === m.id && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}{t("rb.confirm")}
                    </Button>
                    <Button size="sm" variant="outline" className="min-h-[40px] text-red-600 border-red-200 hover:bg-red-50 dark:text-red-400 dark:border-red-900/50 dark:hover:bg-red-900/20" disabled={answering === m.id} onClick={() => answer(m, "decline")} data-testid="answer-decline">
                      {t("rb.decline")}
                    </Button>
                  </div>
                ) : (
                  <p className={`text-xs font-medium ${m.action.state === "confirmed" ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500"}`} data-testid="answer-state">
                    {m.action.state === "confirmed" ? t("rb.confirmedState") : t("rb.declinedState")}
                  </p>
                )}
              </div>
            )}
            {isOpen && m.link && (
              <div className="mt-2 pl-6">
                <Button size="sm" variant="outline" className="min-h-[36px] text-xs" onClick={() => navigate(m.link)}>
                  {m.scope === "league" ? t("inb.open.league") : m.scope === "reservation" ? t("inb.open.reservation") : t("inb.open.competition")}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function RecipientRow({ r, lang, t }) {
  let label;
  let cls;
  if (!r.has_account) { label = t("inb.st.noAccount"); cls = "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"; }
  else if (r.read_at) { label = `${t("inb.st.read")} · ${whenText(r.read_at, lang)}`; cls = "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"; }
  else if (r.delivered_at) { label = `${t("inb.st.delivered")} · ${whenText(r.delivered_at, lang)}`; cls = "bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400"; }
  else { label = t("inb.st.waiting"); cls = "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"; }
  let push = "";
  if (r.has_account) push = r.push_sent > 0 ? t("inb.push.sent") : r.push_devices > 0 ? t("inb.push.failed") : t("inb.push.none");
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-white dark:bg-card border border-slate-100 dark:border-border p-2" data-testid="recipient-row">
      <span className="text-sm font-medium text-slate-800 dark:text-foreground break-words">{r.name}</span>
      <span className={`text-[11px] rounded-full px-2 py-0.5 self-start ${cls}`}>{label}</span>
      {push && <span className="text-[11px] text-slate-400">{push}</span>}
    </div>
  );
}

function SentItem({ m }) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      setBusy(true);
      try { setDetail(await base44.messages.sentDetail(m.id)); } catch { setDetail({ recipients: [] }); } finally { setBusy(false); }
    }
  }
  const summary = fill(t("inb.summary"), { read: m.read, delivered: m.delivered, noAccount: m.no_account, total: m.total });
  const missing = detail ? (detail.recipients || []).filter((r) => !r.has_account) : [];
  return (
    <div className="rounded-2xl border border-slate-100 dark:border-border bg-white dark:bg-card p-3 shadow-sm" data-testid="sent-item">
      <button className="w-full text-left" onClick={toggle}>
        <div className="flex items-start gap-2">
          <Users className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-800 dark:text-foreground break-words">{localizeMessage(m, t).title || m.scope_title || t(`inb.kind.${m.kind || "message"}`)}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{m.scope_title ? `${m.scope_title} · ` : ""}{whenText(m.created_at, lang)}</p>
            <p className="text-sm text-slate-600 dark:text-muted-foreground mt-1.5 whitespace-pre-wrap break-words line-clamp-3">{localizeMessage(m, t).body}</p>
            <p className="text-xs font-medium text-cyan-700 dark:text-cyan-400 mt-2" data-testid="sent-summary">{summary}</p>
          </div>
          {open ? <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
        </div>
      </button>
      {open && (
        <div className="mt-3 space-y-1.5">
          {busy && <p className="text-xs text-slate-400">{t("inb.loading")}</p>}
          {detail && (detail.recipients || []).map((r, i) => <RecipientRow key={i} r={r} lang={lang} t={t} />)}
          {missing.length > 0 && <p className="text-[11px] text-slate-400 pt-1">{t("inb.fixHint")}</p>}
        </div>
      )}
    </div>
  );
}

function SentTab() {
  const { t } = useLanguage();
  const [params] = useSearchParams();
  const scope = params.get("scope") || "";
  const scopeId = params.get("scope_id") || "";
  const [items, setItems] = useState(null);
  useEffect(() => {
    let live = true;
    base44.messages.sent(scope, scopeId).then((res) => { if (live) setItems((res && res.items) || []); }).catch(() => { if (live) setItems([]); });
    return () => { live = false; };
  }, [scope, scopeId]);
  if (items === null) return <p className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {t("inb.loading")}</p>;
  return (
    <div className="space-y-3" data-testid="sent-list">
      {items.length === 0 && <p className="text-sm text-slate-400" data-testid="sent-empty">{t("inb.sentNone")}</p>}
      {items.map((m) => <SentItem key={m.id} m={m} />)}
    </div>
  );
}

export default function Messages() {
  const { t } = useLanguage();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "sent" ? "sent" : "in";
  const changed = useCallback(() => { try { window.dispatchEvent(new Event("cc-inbox-changed")); } catch { /* ignore */ } }, []);
  const setTab = (k) => {
    const next = new URLSearchParams(params);
    if (k === "sent") next.set("tab", "sent"); else { next.delete("tab"); next.delete("scope"); next.delete("scope_id"); }
    next.delete("open");
    setParams(next, { replace: true });
  };
  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4" data-testid="messages-page">
      <h1 className="text-xl font-bold text-slate-800 dark:text-foreground flex items-center gap-2"><Mail className="w-5 h-5 text-cyan-600" /> {t("inb.title")}</h1>
      <div className="flex gap-2">
        <Button size="sm" variant={tab === "in" ? "default" : "outline"} onClick={() => setTab("in")} className="min-h-[40px]" data-testid="tab-in">{t("inb.tabIn")}</Button>
        <Button size="sm" variant={tab === "sent" ? "default" : "outline"} onClick={() => setTab("sent")} className="min-h-[40px]" data-testid="tab-sent">{t("inb.tabOut")}</Button>
      </div>
      {tab === "in" ? <InboxTab onChanged={changed} /> : <SentTab />}
    </div>
  );
}
