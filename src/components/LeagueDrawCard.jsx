import { useState } from "react";
import { Shuffle, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { parseSectorsConfig, totalBoxes, drawBoxes, NOT_ENOUGH_BOXES } from "@/lib/competitionSectors";
import { isTeamComp, parseTeamConfig, stringifyRoundDraw } from "@/lib/competitionRounds";
import { drawTeamRounds, ERR_FEW_TEAMS, ERR_MEMBERS, ERR_BOXES, ERR_UNASSIGNED } from "@/lib/teamDraw";
import { frenchWarningLines } from "@/components/FrenchSectorWarning";

// v6.092 — the draw of the lots in "Състезание в реално време" (the organizer of the league and the administrator). The same draw as the button
// "Тегли жребий" in the participants of the competition: boxes by chance (or the rotation of the teams), once - a new draw only after the sectors
// are changed in the menu of the league. The results of the draw are e-mailed to the participants.
export default function LeagueDrawCard({ comp, regs, onDone }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const active = (regs || []).filter((r) => r.status === "active" && r.approval !== "pending");
  const mainRegs = active.filter((r) => r.slot_type !== "reserve");
  const drawn = mainRegs.some((r) => r.assigned_box != null && r.assigned_box !== "");
  const sectors = parseSectorsConfig(comp.sectors_config);
  const boxCount = totalBoxes(sectors);

  async function draw() {
    if (boxCount === 0) { toast({ title: t("wb.noBoxesConfigured"), variant: "destructive" }); return; }
    if (mainRegs.length === 0) { toast({ title: t("wb.noMainParticipants"), variant: "destructive" }); return; }
    if (drawn) { toast({ title: t("wb.drawAlreadyDone"), variant: "destructive" }); return; }
    if (!window.confirm(t("lgd.confirm"))) return;
    setBusy(true);
    try {
      let assignments;
      let roundDraws = null;
      if (isTeamComp(comp)) {
        const cfg = parseTeamConfig(comp.team_config);
        if (mainRegs.some((r) => !cfg.teams.some((x) => x.id === r.team_id))) throw new Error(ERR_UNASSIGNED);
        const plan = drawTeamRounds({
          teams: cfg.teams.map((x) => ({ id: x.id, members: mainRegs.filter((r) => r.team_id === x.id).map((r) => r.id) })).filter((x) => x.members.length > 0),
          sectors,
          rounds: Math.max(1, comp.rounds_count || 1),
        });
        roundDraws = plan.byReg;
        assignments = mainRegs.map((r) => ({ id: r.id, sector: roundDraws.get(r.id)[0].sector, box: roundDraws.get(r.id)[0].box }));
      } else {
        assignments = drawBoxes(mainRegs, sectors);
      }
      const assignedIds = new Set(assignments.map((a) => a.id));
      // a draw wipes whatever was typed against the old layout (same rule as the draw in the participants of the competition)
      const updates = [
        ...assignments.map((a) => ({
          id: a.id, assigned_sector: a.sector, assigned_box: a.box, box_manual: false,
          catch_results: null, catch_results_scale: null,
          ...(roundDraws ? { round_draw: stringifyRoundDraw(roundDraws.get(a.id)) } : {}),
        })),
        ...active.filter((r) => !assignedIds.has(r.id) && (r.catch_results || r.catch_results_scale)).map((r) => ({ id: r.id, catch_results: null, catch_results_scale: null })),
      ];
      await base44.entities.CompetitionRegistration.bulkUpdate(updates);
      toast({ title: t("wb.drawSuccess") });
      if (comp.scoring_system === "french") {
        const byId = new Map(assignments.map((a) => [a.id, a]));
        const lines = frenchWarningLines(sectors, active.map((r) => (byId.has(r.id) ? { ...r, assigned_sector: byId.get(r.id).sector, assigned_box: byId.get(r.id).box } : r)), t);
        if (lines.length > 0) toast({ title: t("sc.warn.title"), description: lines.join(" "), variant: "destructive" });
      }
      if (onDone) await onDone();
      try {
        const res = await base44.functions.invoke("notify-draw-results", { competition_id: comp.id });
        if (res?.notified > 0) toast({ title: t("wb.drawResultsEmailed") });
      } catch { /* the draw itself succeeded */ }
    } catch (err) {
      if (err.message === NOT_ENOUGH_BOXES) toast({ title: t("wb.notEnoughBoxes"), description: `${mainRegs.length} / ${boxCount}`, variant: "destructive" });
      else if ([ERR_FEW_TEAMS, ERR_MEMBERS, ERR_BOXES, ERR_UNASSIGNED].includes(err.message)) toast({ title: t("team.drawFailed"), description: t(`team.err.${err.message}`), variant: "destructive" });
      else toast({ title: t("common.couldNotLoad"), description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-cyan-200 dark:border-cyan-800 bg-cyan-50/60 dark:bg-cyan-900/10 p-3 space-y-2 max-w-xl" data-testid="league-draw-card">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-cyan-900 dark:text-cyan-300 flex items-center gap-1.5"><Shuffle className="w-4 h-4" /> {t("lgd.title")}</p>
        <span className={`text-xs px-2 py-0.5 rounded-full ${drawn ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"}`} data-testid="draw-status">
          {drawn ? t("lgd.status.done") : t("lgd.status.none")}
        </span>
      </div>
      <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("lgd.hint")} · {mainRegs.length}/{boxCount}</p>
      <Button size="sm" onClick={draw} disabled={busy || drawn} className="min-h-[40px] bg-cyan-600 hover:bg-cyan-700 text-white" data-testid="league-draw-btn">
        {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Shuffle className="w-4 h-4 mr-1" />}{t("wb.drawLots")}
      </Button>
    </div>
  );
}
