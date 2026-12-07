import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Send } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";

const TEXT_MAX = 1000;
const TITLE_MAX = 80;

function fill(text, vars) {
  return Object.keys(vars).reduce((s, k) => s.split(`{${k}}`).join(String(vars[k])), text);
}

// v6.061 — the organizer (or the administrator) writes a message that stays in the inbox of the participants of a competition
// (scope "competition") or of a league (scope "league") — whoever has an account gets it, also after the competition has finished, and a
// phone with notifications switched on gets an alert. After sending, the result says how many were reached and who cannot be (no
// account); the status of every recipient stays visible in "Съобщения" -> "Изпратени".
export default function ComposeMessageDialog({ open, onOpenChange, scope, scopeId, scopeTitle }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [units, setUnits] = useState(null);
  const [picked, setPicked] = useState({});
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setUnits(null); setResult(null); setTitle(""); setText("");
    base44.messages.recipients(scope, scopeId)
      .then((res) => {
        if (!live) return;
        const list = (res && res.units) || [];
        setUnits(list);
        setPicked(Object.fromEntries(list.map((u) => [u.id, true])));
      })
      .catch((e) => { if (live) { setUnits([]); toast({ title: t("inb.error"), description: e.message, variant: "destructive" }); } });
    return () => { live = false; };
  }, [open, scope, scopeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = units || [];
  const chosen = list.filter((u) => picked[u.id]);
  const allOn = list.length > 0 && chosen.length === list.length;

  async function send() {
    if (!text.trim() || chosen.length === 0 || busy) return;
    setBusy(true);
    try {
      const res = await base44.messages.send({ scope, scope_id: scopeId, title: title.trim(), text: text.trim(), ...(allOn ? {} : { to: chosen.map((u) => u.id) }) });
      setResult({ ...res, missing: chosen.filter((u) => !u.can).map((u) => u.name) });
      toast({ title: t("inb.compose") });
    } catch (e) {
      toast({ title: t("inb.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto" data-testid="compose-dialog">
        <DialogHeader>
          <DialogTitle className="break-words">{t("inb.composeTitle")}{scopeTitle ? ` — ${scopeTitle}` : ""}</DialogTitle>
        </DialogHeader>
        {result ? (
          <div className="space-y-2 text-sm" data-testid="compose-result">
            <p className="font-medium text-emerald-700 dark:text-emerald-400">{fill(t("inb.resultSaved"), { n: result.deliverable })}</p>
            <p className="text-slate-600 dark:text-muted-foreground">{fill(t("inb.resultPush"), { sent: result.push_sent, devices: result.push_devices })}</p>
            {result.missing.length > 0 && <p className="text-amber-700 dark:text-amber-400">{fill(t("inb.resultNone"), { names: result.missing.join(", ") })}</p>}
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="text-xs text-slate-500">{t("inb.subject")}</label>
              <Input value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} className="min-h-[44px]" data-testid="compose-title" />
            </div>
            <div>
              <label className="text-xs text-slate-500">{t("inb.text")}</label>
              <textarea
                value={text}
                maxLength={TEXT_MAX}
                onChange={(e) => setText(e.target.value)}
                rows={5}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                data-testid="compose-text"
              />
              <p className="text-[11px] text-slate-400 text-right">{text.length}/{TEXT_MAX}</p>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs text-slate-500">{t("inb.recipients")}</label>
                <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-muted-foreground">
                  <input type="checkbox" checked={allOn} onChange={(e) => setPicked(Object.fromEntries(list.map((u) => [u.id, e.target.checked])))} data-testid="compose-all" />
                  {t("inb.selectAll")}
                </label>
              </div>
              {units === null ? (
                <p className="text-xs text-slate-400 flex items-center gap-2 py-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {t("inb.loading")}</p>
              ) : list.length === 0 ? (
                <p className="text-xs text-slate-400 py-2" data-testid="compose-none">{t("inb.noRecip")}</p>
              ) : (
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-100 dark:border-border divide-y divide-slate-100 dark:divide-border">
                  {list.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 px-2.5 py-1.5 text-sm" data-testid="compose-unit">
                      <input type="checkbox" checked={!!picked[u.id]} onChange={(e) => setPicked((p) => ({ ...p, [u.id]: e.target.checked }))} />
                      <span className="min-w-0 truncate">{u.name}</span>
                      {!u.can && <span className="ml-auto shrink-0 text-[11px] text-amber-600">{t("inb.noAcc")}</span>}
                    </label>
                  ))}
                </div>
              )}
              {units !== null && list.length > 0 && <p className="text-[11px] text-slate-400 mt-1">{fill(t("inb.selected"), { n: chosen.length, total: list.length })}</p>}
            </div>
            <p className="text-[11px] text-slate-400">{t("inb.hint")}</p>
          </div>
        )}
        <DialogFooter className="flex-wrap gap-2">
          {result ? (
            <>
              <Button variant="outline" className="min-h-[44px]" onClick={() => { onOpenChange(false); navigate(`/messages?tab=sent&scope=${encodeURIComponent(scope)}&scope_id=${encodeURIComponent(scopeId)}`); }} data-testid="compose-status">{t("inb.viewStatus")}</Button>
              <Button className="min-h-[44px]" onClick={() => onOpenChange(false)}>{t("inb.close")}</Button>
            </>
          ) : (
            <>
              <Button variant="outline" className="min-h-[44px]" onClick={() => onOpenChange(false)}>{t("inb.close")}</Button>
              <Button className="min-h-[44px] bg-cyan-600 hover:bg-cyan-700" disabled={busy || !text.trim() || chosen.length === 0} onClick={send} data-testid="compose-send">
                {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Send className="w-4 h-4 mr-1" />}
                {busy ? t("inb.sending") : t("inb.send")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
