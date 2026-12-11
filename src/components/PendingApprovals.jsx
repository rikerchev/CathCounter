import { useState } from "react";
import { Check, X, Loader2, UserCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { parseMembers, isMemberOf } from "@/lib/memberList";
import { needsApproval } from "@/lib/roundApproval";

// v6.091 — the registrations that wait for the approval of the organizer of a competition (Competition.approval_mode = "manual").
// A waiting registration takes no place and is seen only by its owner, the organizer and the administrator. The organizer
//  - approves one (the server puts it on the main list while it is not full, else on the reserves),
//  - approves them one after another in the order of registration (stops when no place is left),
//  - declines one or all the others (the participant gets a message; "the places are taken" when both lists are full).
// Renders nothing for a competition without approval, or when nobody waits.
export default function PendingApprovals({ comp, pending, mainCount, reserveCount, held, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [busy, setBusy] = useState("");
  if (!comp || (!needsApproval(comp) && (pending || []).length === 0)) return null; // v6.105 - whoever waits stays visible, also when the approval was switched off

  const members = parseMembers(comp.member_list);
  const byTime = (a, b) => new Date(a.created_at) - new Date(b.created_at);
  const rows = (pending || []).slice().sort(byTime);
  // v6.105 - "Запиши всички": the members of the club first, then everybody else in the order of registration (main list, then the reserves)
  const queue = [...rows.filter((r) => isMemberOf(members, r.participant_name, r.participant_phone)), ...rows.filter((r) => !isMemberOf(members, r.participant_name, r.participant_phone))];
  const counts = t("ap.counts")
    .replace("{a}", String(mainCount)).replace("{b}", String(comp.max_participants))
    .replace("{c}", String(reserveCount)).replace("{d}", String(comp.max_reserves));

  async function decide(r, approval) {
    setBusy(r.id);
    try {
      await base44.entities.CompetitionRegistration.update(r.id, { approval });
      toast({ title: t("ap.done") });
    } catch (e) {
      toast({ title: /No free places/i.test(String(e.message)) ? t("ap.noPlaces") : t("common.couldNotLoad"), description: /No free places/i.test(String(e.message)) ? undefined : e.message, variant: "destructive" });
    } finally {
      setBusy("");
      if (onChanged) await onChanged();
    }
  }

  async function approveInOrder() {
    setBusy("all");
    let stopped = false;
    try {
      for (const r of queue) {
        try {
          await base44.entities.CompetitionRegistration.update(r.id, { approval: "approved" });
        } catch (e) {
          if (/No free places/i.test(String(e.message))) { stopped = true; break; }
          throw e;
        }
      }
      toast(stopped ? { title: t("ap.done"), description: t("ap.noPlaces") } : { title: t("ap.done") });
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
      if (onChanged) await onChanged();
    }
  }

  async function rejectRest() {
    if (!window.confirm(t("ap.confirmRejectRest"))) return;
    setBusy("all");
    try {
      for (const r of rows) await base44.entities.CompetitionRegistration.update(r.id, { approval: "rejected" });
      toast({ title: t("ap.done") });
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
      if (onChanged) await onChanged();
    }
  }

  return (
    <div className="rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-900/10 p-3 space-y-2" data-testid="pending-approvals">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
          <UserCheck className="w-4 h-4" /> {t("ap.title")} ({rows.length})
        </p>
        <p className="text-xs text-slate-500 dark:text-muted-foreground" data-testid="approval-counts">{counts}</p>
      </div>
      {members.length > 0 && <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("ap.held").replace("{n}", String(held ?? 0))}</p>}
      {rows.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("ap.noneWaiting")}</p>
      ) : (
        <>
          <div className="space-y-1.5">
            {rows.map((r, i) => {
              const member = isMemberOf(members, r.participant_name, r.participant_phone);
              return (
                <div key={r.id} className="flex items-center gap-2 rounded-lg bg-white dark:bg-card px-2.5 py-2" data-testid="pending-row">
                  <span className="text-xs text-slate-400 w-5 shrink-0">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-800 dark:text-foreground truncate">
                      {r.participant_name}
                      {member && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">{t("ap.member")}</span>}
                    </p>
                    {r.participant_phone && <p className="text-xs text-slate-400 truncate">{r.participant_phone}</p>}
                  </div>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => decide(r, "approved")} className="min-h-[36px] text-xs text-emerald-700" data-testid="approve-btn">
                    {busy === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}{t("ap.approve")}
                  </Button>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => decide(r, "rejected")} className="min-h-[36px] text-xs text-red-600" data-testid="reject-btn">
                    <X className="w-3.5 h-3.5 mr-1" />{t("ap.reject")}
                  </Button>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-muted-foreground" data-testid="register-all-hint">{t("ap.registerAllHint")}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!!busy} onClick={approveInOrder} className="min-h-[36px] text-xs bg-emerald-600 hover:bg-emerald-700 text-white" data-testid="approve-all-btn">
              {busy === "all" ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}{t("ap.registerAll")}
            </Button>
            <Button size="sm" variant="outline" disabled={!!busy} onClick={rejectRest} className="min-h-[36px] text-xs text-red-600" data-testid="reject-rest-btn">
              <X className="w-3.5 h-3.5 mr-1" />{t("ap.rejectRest")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
