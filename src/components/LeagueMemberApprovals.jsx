import { useState } from "react";
import { Check, X, Loader2, UserCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { ApprovalFields } from "@/components/ApprovalSettings";
import { membersFromText, membersToText, parseMembers } from "@/lib/memberList";

// v6.102 — approval of the registrations in the league itself (LeagueMember, a league with registration "season").
// The organizer of the league (and the administrator)
//  - switches the approval on (config.approval = "manual") and may list the members of his club / association (config.memberList: they are approved at once);
//  - sees the waiting registrations (nobody else does) and approves one, approves them all in the order of registration, or declines one / the rest
//    (a declined registration is removed; the participant gets a message).
// A waiting registration is not in the standings, in the lists or in the messages of the league.
export default function LeagueMemberApprovals({ cfg, members, onSaveConfig, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [mode, setMode] = useState(cfg.approval === "manual" ? "manual" : "");
  const [text, setText] = useState(() => membersToText(cfg.memberList));
  const [busy, setBusy] = useState("");
  const rows = (members || []).filter((m) => m.status === "pending").sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const dirty = mode !== (cfg.approval === "manual" ? "manual" : "") || (mode === "manual" && membersFromText(text) !== membersFromText(membersToText(cfg.memberList)));

  async function save() {
    setBusy("save");
    try {
      const saved = await onSaveConfig({ ...cfg, approval: mode === "manual" ? "manual" : "", memberList: mode === "manual" ? parseMembers(membersFromText(text)) : [] });
      if (saved !== false) toast({ title: t("ap.done") });
    } finally {
      setBusy("");
    }
  }

  async function run(key, fn) {
    setBusy(key);
    try {
      await fn();
      toast({ title: t("ap.done") });
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
      if (onChanged) await onChanged();
    }
  }
  const approve = (m) => run(m.id, () => base44.entities.LeagueMember.update(m.id, { status: "active" }));
  const reject = (m) => run(m.id, () => base44.entities.LeagueMember.delete(m.id));
  const approveAll = () => run("all", async () => { for (const m of rows) await base44.entities.LeagueMember.update(m.id, { status: "active" }); });
  const rejectRest = () => {
    if (!window.confirm(t("ap.confirmRejectRest"))) return;
    return run("all", async () => { for (const m of rows) await base44.entities.LeagueMember.delete(m.id); });
  };

  return (
    <div className="space-y-3" data-testid="league-member-approvals">
      <div className="rounded-xl border border-slate-200 dark:border-border p-3 space-y-2">
        <ApprovalFields mode={mode} text={text} onMode={setMode} onText={setText} prefix="lm" switchTestId="league-approval-switch" listTestId="league-member-list-input" />
        {dirty && (
          <Button size="sm" onClick={save} disabled={!!busy} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]" data-testid="league-approval-save">
            {busy === "save" && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {t("common.save")}
          </Button>
        )}
      </div>
      {(cfg.approval === "manual" || rows.length > 0) && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-900/10 p-3 space-y-2" data-testid="league-pending">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
            <UserCheck className="w-4 h-4" /> {t("ap.title")} ({rows.length})
          </p>
          {rows.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("ap.noneWaiting")}</p>
          ) : (
            <>
              <div className="space-y-1.5">
                {rows.map((m, i) => (
                  <div key={m.id} className="flex items-center gap-2 rounded-lg bg-white dark:bg-card px-2.5 py-2" data-testid="league-pending-row">
                    <span className="text-xs text-slate-400 w-5 shrink-0">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-800 dark:text-foreground truncate">
                        {m.name}
                        {m.kind === "team" && <span className="ml-1.5 text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-accent text-slate-500">{t("team.teamWord")}</span>}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => approve(m)} className="min-h-[36px] text-xs text-emerald-700" data-testid="league-approve-btn">
                      {busy === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}{t("ap.approve")}
                    </Button>
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => reject(m)} className="min-h-[36px] text-xs text-red-600" data-testid="league-reject-btn">
                      <X className="w-3.5 h-3.5 mr-1" />{t("ap.reject")}
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={!!busy} onClick={approveAll} className="min-h-[36px] text-xs bg-emerald-600 hover:bg-emerald-700 text-white" data-testid="league-approve-all-btn">
                  {busy === "all" ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}{t("ap.approveAll")}
                </Button>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={rejectRest} className="min-h-[36px] text-xs text-red-600" data-testid="league-reject-rest-btn">
                  <X className="w-3.5 h-3.5 mr-1" />{t("ap.rejectRest")}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
