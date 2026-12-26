import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Lock, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import RoundSetup from "@/components/RoundSetup";
import RaceTimesFields, { EMPTY_TIMES } from "@/components/RaceTimesFields";
import LeagueApprovalCard from "@/components/ApprovalSettings";
import { cleanScoring, regroupError, regroupRegistrations, sectorsOfGroups } from "@/lib/roundSetup";
import { parseSectorsConfig, sectorsSignature, stringifySectorsConfig } from "@/lib/competitionSectors";
import { MAX_TEAM_SIZE, MIN_TEAM_SIZE, parseTeamConfig, stringifyTeamConfig, teamRulesOf } from "@/lib/competitionRounds";
import { parseRaceTimes, stringifyRaceTimes } from "@/lib/competitionLink";
import { parseCatchResults } from "@/lib/competitionResults";
import PendingApprovals from "@/components/PendingApprovals";
import { needsApproval } from "@/lib/roundApproval";
import { parseMembers, isMemberOf } from "@/lib/memberList";

// v6.103 — "Настройки на кръга" in the menu of the league (the organizer and the administrator): everything the organizer decides about the competition of a
// round, in ONE place and ONE save: the approval of the registrations, the times of the race, the system of scoring (classic / French), the type (individual /
// team), the grouping of the boxes in sectors (the boxes, their numbers and their places never change - the participants keep their boxes, only the name of
// the sector next to the box follows the new grouping, so no new draw is needed), and the names of the participants.
const SELECT_CLS = "h-10 rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-input";
const hasResults = (regs) => regs.some((r) => [r.catch_results, r.catch_results_scale].some((j) => parseCatchResults(j).some((w) => typeof w === "number")));

export default function LeagueRoundSettings({ comp, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [regs, setRegs] = useState([]);
  const [times, setTimes] = useState({ ...EMPTY_TIMES, ...(parseRaceTimes(comp.race_times) || {}) });
  const [scoring, setScoring] = useState(cleanScoring(comp.scoring_system));
  const tc = parseTeamConfig(comp.team_config);
  const [team, setTeam] = useState(!!tc);
  const [size, setSize] = useState(String((tc && tc.size) || 3));
  const [groups, setGroups] = useState(null);
  const [busy, setBusy] = useState(false);
  const ended = comp.status === "completed" || comp.status === "cancelled";
  const chosen = parseSectorsConfig(comp.sectors_config);

  const loadRegs = useCallback(async () => {
    try { setRegs((await base44.entities.CompetitionRegistration.filter({ competition_id: comp.id })) || []); } catch { setRegs([]); }
  }, [comp.id]);
  useEffect(() => { loadRegs(); }, [loadRegs]); // v6.105 - the number of waiting requests is on the button before it is opened

  const active = regs.filter((r) => r.status === "active");
  const waiting = active.filter((r) => r.approval === "pending").sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const placed = active.filter((r) => r.approval !== "pending" && r.approval !== "rejected");
  const drawn = placed.filter((r) => r.assigned_box != null && r.assigned_box !== "");
  const held = parseMembers(comp.member_list).filter((m) => !placed.some((r) => isMemberOf([m], r.participant_name, r.participant_phone))).length;
  const reload = async () => { await loadRegs(); if (onChanged) await onChanged(); };

  async function save() {
    const newSectors = groups ? sectorsOfGroups(groups) : chosen;
    if (groups) {
      const err = regroupError(chosen, newSectors);
      if (err) { toast({ title: t(err), variant: "destructive" }); return; }
    }
    const nextTeam = team ? stringifyTeamConfig({ size: Math.min(MAX_TEAM_SIZE, Math.max(MIN_TEAM_SIZE, Number(size) || 3)), teams: (tc && tc.teams) || [], ...teamRulesOf(comp.team_config) }) : "";
    // after the draw a competition cannot become a team one (or the other way round), nor change the size of the teams
    if (drawn.length > 0 && stringifyTeamConfig({ ...parseTeamConfig(nextTeam), teams: [] }) !== stringifyTeamConfig({ ...parseTeamConfig(comp.team_config), teams: [] })) {
      toast({ title: t("team.lockedMode"), variant: "destructive" });
      return;
    }
    // a change of the scoring system changes the standings: ask when there are results already
    if (cleanScoring(comp.scoring_system) !== scoring && hasResults(active) && !window.confirm(t("sc.confirmChange"))) return;
    const payload = { scoring_system: scoring, race_times: stringifyRaceTimes(times), team_config: nextTeam };
    const regroup = groups && sectorsSignature(newSectors) !== sectorsSignature(chosen);
    if (regroup) payload.sectors_config = stringifySectorsConfig(newSectors);
    setBusy(true);
    try {
      await base44.entities.Competition.update(comp.id, payload);
      if (regroup) {
        const updates = regroupRegistrations(active, newSectors);
        if (updates.length > 0) await base44.entities.CompetitionRegistration.bulkUpdate(updates);
      }
      setGroups(null);
      toast({ title: t("lm.rs.saved") });
      await reload();
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  async function rename(r, value) {
    const name = String(value || "").trim().replace(/\s+/g, " ");
    if (!name || name === r.participant_name) return;
    try {
      await base44.entities.CompetitionRegistration.update(r.id, { participant_name: name });
      toast({ title: t("lm.rs.nameSaved") });
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      await reload();
    }
  }

  async function enableApproval() {
    setBusy(true);
    try {
      await base44.entities.Competition.update(comp.id, { approval_mode: "manual" });
      toast({ title: t("ap.done") });
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
      await reload();
    }
  }

  async function removeReg(r) {
    if (!window.confirm(t("lm.rs.removeConfirm"))) return;
    setBusy(true);
    try {
      await base44.entities.CompetitionRegistration.delete(r.id);
      toast({ title: t("ap.done") });
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
      await reload();
    }
  }
  return (
    <div className="w-full basis-full" data-testid="round-settings">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-xs text-cyan-700 dark:text-cyan-400 underline min-h-[32px]" data-testid="round-settings-toggle" aria-expanded={open}>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} {t("lm.rs.title")}
        {waiting.length > 0 && <span className="ml-1 no-underline inline-block px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-[10px] font-semibold" data-testid="round-waiting-badge">{t("lm.rs.badge").replace("{n}", String(waiting.length))}</span>}
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3" data-testid="round-settings-body">
          {ended && <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1" data-testid="round-settings-ended"><Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {t("lm.rs.ended")}</p>}
          <div className="space-y-2" data-testid="round-participants">
            {!needsApproval(comp) && !ended && (
              <div className="rounded-xl border border-slate-200 dark:border-border p-3 space-y-2" data-testid="round-approval-off">
                <p className="text-xs text-slate-600 dark:text-muted-foreground">{t("lm.rs.approvalOff")}</p>
                <Button size="sm" disabled={busy} onClick={enableApproval} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]" data-testid="round-approval-enable">{t("lm.rs.approvalOn")}</Button>
              </div>
            )}
            <PendingApprovals comp={comp} pending={waiting} mainCount={placed.filter((r) => r.slot_type !== "reserve").length} reserveCount={placed.filter((r) => r.slot_type === "reserve").length} held={held} onChanged={reload} />
            <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lm.rs.names")} ({placed.length})</p>
            {placed.length === 0 && <p className="text-xs text-slate-400">{t("lm.rs.noRegs")}</p>}
            {placed.map((r) => (
              <div key={`${r.id}-${r.participant_name}`} className="flex items-center gap-2" data-testid="round-participant-row">
                <Input defaultValue={r.participant_name} maxLength={80} onBlur={(e) => rename(r, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} aria-label={t("lm.rename")} className="min-h-[40px] flex-1 min-w-0" data-testid="round-participant-name" />
                <span className="text-[11px] text-slate-500 shrink-0 w-14 text-right" data-testid="round-participant-box">{r.assigned_box != null && r.assigned_box !== "" ? `${r.assigned_sector || ""}${r.assigned_sector ? "-" : ""}${r.assigned_box}` : r.slot_type === "reserve" ? t("lm.rs.reserve") : "—"}</span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => removeReg(r)} aria-label={t("lm.rs.remove")} title={t("lm.rs.remove")} className="shrink-0" data-testid="round-participant-remove"><X className="w-4 h-4" /></Button>
              </div>
            ))}
          </div>
          <LeagueApprovalCard key={needsApproval(comp) ? "on" : "off"} comp={comp} regs={regs} onChanged={reload} hideQueue />
          <fieldset disabled={ended || busy} className="space-y-3 min-w-0">
            <RaceTimesFields value={times} onChange={setTimes} />
            <div className="space-y-1.5" data-testid="round-type">
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-accent/50">
                <Label className="text-sm text-slate-700 dark:text-foreground" htmlFor={`round-team-${comp.id}`}>{t("team.mode")}</Label>
                <Switch id={`round-team-${comp.id}`} checked={team} onCheckedChange={setTeam} disabled={drawn.length > 0} data-testid="round-team-switch" />
              </div>
              {team && (
                <div className="flex items-center gap-2">
                  <Label className="text-xs text-slate-600 dark:text-muted-foreground">{t("team.size")}</Label>
                  <Input type="number" min={MIN_TEAM_SIZE} max={MAX_TEAM_SIZE} value={size} onChange={(e) => setSize(e.target.value)} disabled={drawn.length > 0} className={`${SELECT_CLS} w-20`} data-testid="round-team-size" />
                </div>
              )}
              {drawn.length > 0 && <p className="text-[11px] text-slate-400" data-testid="round-type-locked">{t("team.lockedMode")}</p>}
            </div>
            <RoundSetup chosen={chosen} scoring={scoring} onScoring={setScoring} groups={groups} onGroups={setGroups} />
            {chosen.length > 0 && <p className="text-[11px] text-slate-400" data-testid="round-sectors-note">{t("lm.rs.sectorsNote")}</p>}
            <Button onClick={save} disabled={busy} className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px]" data-testid="round-settings-save">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : t("lm.rs.save")}
            </Button>
          </fieldset>
        </div>
      )}
    </div>
  );
}
