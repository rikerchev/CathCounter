import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import PendingApprovals from "@/components/PendingApprovals";
import { needsApproval, approvalOffValue } from "@/lib/roundApproval";
import { membersFromText, membersToText, parseMembers, isMemberOf } from "@/lib/memberList";

// v6.101 — the approval of every registration for a round of a league. The competition is the one of the ORGANIZER OF THE LEAGUE (the owner of the water body
// has no access to it), so the switch, the list of members and the waiting registrations are here and in the forms that create the round - not in the
// management page of the water body.

/** The switch "approval of every registration" + the list of members (the same fields as in the normal form of a competition). */
export function ApprovalFields({ mode, text, onMode, onText, prefix = "ap", switchTestId = "round-approval-switch", listTestId = "member-list-input", uid = "" }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-2" data-testid="comp-approval">
      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50">
        <Label className="text-sm text-slate-700 dark:text-foreground cursor-pointer" htmlFor={`${prefix}-approval-mode${uid}`}>{t(`${prefix}.toggle`)}</Label>
        <Switch id={`${prefix}-approval-mode${uid}`} checked={mode === "manual"} onCheckedChange={(on) => onMode(on ? "manual" : "")} data-testid={switchTestId} />
      </div>
      <p className="text-xs text-slate-400 dark:text-muted-foreground">{t(`${prefix}.hint`)}</p>
      {mode === "manual" && (
        <div className="space-y-1.5">
          <Label className="text-sm text-slate-700 dark:text-foreground">{t(`${prefix}.members`)}</Label>
          <Textarea value={text} onChange={(e) => onText(e.target.value)} rows={4} data-testid={listTestId} />
          <p className="text-xs text-slate-400 dark:text-muted-foreground">{t(`${prefix}.membersHint`)}</p>
        </div>
      )}
    </div>
  );
}

/** The fields of the approval for Competition.create / update: {} when it is off. */
export const approvalPayload = (mode, text, league = false) => (mode === "manual" ? { approval_mode: "manual", member_list: membersFromText(text) } : league ? { approval_mode: "auto" } : {}); // v6.110 - a round of a league: "off" is the explicit automatic registration

/** "Състезание в реално време" of the organizer of the league: change the approval and decide on the waiting registrations. */
export default function LeagueApprovalCard({ comp, regs, onChanged, hideQueue = false }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [mode, setMode] = useState(needsApproval(comp) ? "manual" : "");
  const [text, setText] = useState(() => membersToText(comp.member_list));
  const [busy, setBusy] = useState(false);
  const active = (regs || []).filter((r) => r.status === "active");
  const pending = active.filter((r) => r.approval === "pending");
  const placed = active.filter((r) => r.approval !== "pending" && r.approval !== "rejected");
  const held = parseMembers(comp.member_list).filter((m) => !placed.some((r) => isMemberOf([m], r.participant_name, r.participant_phone))).length;
  const dirty = mode !== (needsApproval(comp) ? "manual" : "") || (mode === "manual" && membersFromText(text) !== (membersFromText(membersToText(comp.member_list))));

  async function save() {
    setBusy(true);
    try {
      await base44.entities.Competition.update(comp.id, mode === "manual" ? { approval_mode: "manual", member_list: membersFromText(text) } : { approval_mode: approvalOffValue(comp), member_list: "" });
      toast({ title: t("ap.done") });
      if (onChanged) await onChanged();
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 max-w-xl" data-testid="league-approval-card">
      <div className="rounded-xl border border-slate-200 dark:border-border p-3 space-y-2">
        <ApprovalFields mode={mode} text={text} onMode={setMode} onText={setText} uid={`-${comp.id}`} />
        {dirty && (
          <Button size="sm" onClick={save} disabled={busy} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]" data-testid="round-approval-save">
            {busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} {t("common.save")}
          </Button>
        )}
      </div>
      {!hideQueue && <PendingApprovals
        comp={comp}
        pending={pending}
        mainCount={placed.filter((r) => r.slot_type !== "reserve").length}
        reserveCount={placed.filter((r) => r.slot_type === "reserve").length}
        held={held}
        onChanged={onChanged}
      />}
    </div>
  );
}
