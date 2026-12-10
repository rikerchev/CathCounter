import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, Loader2, Lock, UserCheck, X } from "lucide-react";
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
import { MAX_TEAM_SIZE, MIN_TEAM_SIZE, parseTeamConfig, stringifyTeamConfig } from "@/lib/competitionRounds";
import { parseRaceTimes, stringifyRaceTimes } from "@/lib/competitionLink";
import { parseCatchResults } from "@/lib/competitionResults";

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
  useEffect(() => { if (open) loadRegs(); }, [open, loadRegs]);

  const active = regs.filter((r) => r.status === "active");
  const waiting = active.filter((r) => r.approval === "pending").sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const placed = active.filter((r) => r.approval !== "pending" && r.approval !== "rejected");
  const drawn = placed.filter((r) => r.assigned_box != null && r.assigned_box !== "");
  const reload = async () => { await loadRegs(); if (onChanged) await onChanged(); };

  async function save() {
    const newSectors = groups ? sectorsOfGroups(groups) : chosen;
    if (groups) {
      const err = regroupError(chosen, newSectors);
      if (err) { toast({ title: t(err), variant: "destructive" }); return; }
    }
    const nextTeam = team ? stringifyTeamConfig({ size: Math.min(MAX_TEAM_SIZE, Math.max(MIN_TEAM_SIZE, Number(size) || 3)), teams: (tc && tc.teams) || [] }) : "";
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

  // the waiting registrations are decided HERE too, whether the approval is on or not (a registration that waits stays visible until it is decided)
  async function decide(r, approval) {
    setBusy(true);
    try {
      await base44.entities.CompetitionRegistration.update(r.id, { approval });
      toast({ title: t("ap.done") });
    } catch (e) {
      toast({ title: /No free places/i.test(String(e.message)) ? t("ap.noPlaces") : t("lg.error"), description: /No free places/i.test(String(e.message)) ? undefined : e.message, variant: "destructive" });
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

  return (
    <div className="w-full basis-full" data-testid="round-settings">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-xs text-cyan-700 dark:text-cyan-400 underline min-h-[32px]" data-testid="round-settings-toggle" aria-expanded={open}>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} {t("lm.rs.title")}
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3" data-testid="round-settings-body">
          {ended && <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1" data-testid="round-settings-ended"><Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {t("lm.rs.ended")}</p>}
          <LeagueApprovalCard comp={comp} regs={regs} onChanged={reload} />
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
          <div className="space-y-1.5" data-testid="round-participants">
            {comp.approval_mode !== "manual" && (
              <div className="rounded-lg bg-slate-50 dark:bg-accent p-2.5 space-y-1.5" data-testid="round-approval-off">
                <p className="text-[11px] text-slate-500 dark:text-muted-foreground">{t("lm.rs.approvalOff")}</p>
                <Button size="sm" variant="outline" disabled={busy || ended} onClick={enableApproval} className="min-h-[40px]" data-testid="round-approval-enable">{t("lm.rs.approvalOn")}</Button>
              </div>
            )}
            {waiting.length > 0 && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-900/10 p-2.5 space-y-1.5" data-testid="round-waiting">
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5"><UserCheck className="w-4 h-4" /> {t("lm.rs.waiting")} ({waiting.length})</p>
                {waiting.map((r, i) => (
                  <div key={r.id} className="flex items-center gap-2 rounded-lg bg-white dark:bg-card px-2.5 py-2" data-testid="round-waiting-row">
                    <span className="text-xs text-slate-400 w-5 shrink-0">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-800 dark:text-foreground truncate">{r.participant_name}</p>
                      {r.participant_phone && <p className="text-xs text-slate-400 truncate">{r.participant_phone}</p>}
                    </div>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(r, "approved")} className="min-h-[36px] text-xs text-emerald-700" data-testid="round-waiting-approve"><Check className="w-3.5 h-3.5 mr-1" />{t("ap.approve")}</Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(r, "rejected")} className="min-h-[36px] text-xs text-red-600" data-testid="round-waiting-reject"><X className="w-3.5 h-3.5 mr-1" />{t("ap.reject")}</Button>
                  </div>
                ))}
              </div>
            )}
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
        </div>
      )}
    </div>
  );
}
