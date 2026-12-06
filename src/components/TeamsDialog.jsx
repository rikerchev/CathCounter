import React, { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Users } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { parseTeamConfig, stringifyTeamConfig, newTeamId, TEAM_COLORS } from "@/lib/competitionRounds";

// v6.045 — the organizer composes the teams of a team competition: names of the teams and which participant (main list)
// is in which team. Before the draw only; after the draw the composition is fixed (the draw was made by it), the names
// can still be changed.
const SELECT_CLS = "h-10 rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-border max-w-[48%]";

export default function TeamsDialog({ open, onClose, comp, regs, onSaved }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const cfg = parseTeamConfig(comp && comp.team_config);
  const main = useMemo(() => (regs || []).filter((r) => r.competition_id === comp?.id && r.status !== "cancelled" && r.slot_type !== "reserve"), [regs, comp]);
  const drawn = main.some((r) => r.assigned_box != null);
  const [teams, setTeams] = useState([]);
  const [assign, setAssign] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !cfg) return;
    setTeams(cfg.teams.map((x) => ({ ...x })));
    setAssign(Object.fromEntries(main.map((r) => [r.id, r.team_id || ""])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, comp?.id]);

  if (!cfg) return null;
  const count = (id) => main.filter((r) => (assign[r.id] || "") === id).length;

  function addTeam() {
    const id = newTeamId(teams);
    setTeams((x) => [...x, { id, name: `${t("team.teamWord")} ${x.length + 1}`, color: TEAM_COLORS[x.length % TEAM_COLORS.length] }]);
  }
  function removeTeam(id) {
    setTeams((x) => x.filter((y) => y.id !== id));
    setAssign((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v === id ? "" : v])));
  }

  async function save() {
    setSaving(true);
    try {
      const names = teams.map((x) => ({ ...x, name: (x.name || "").trim() || x.id }));
      await base44.entities.Competition.update(comp.id, { team_config: stringifyTeamConfig({ size: cfg.size, teams: names }) });
      if (!drawn) {
        const changes = main.filter((r) => (r.team_id || "") !== (assign[r.id] || "")).map((r) => ({ id: r.id, team_id: assign[r.id] || null }));
        if (changes.length > 0) await base44.entities.CompetitionRegistration.bulkUpdate(changes);
      }
      toast({ title: t("team.saved") });
      if (onSaved) await onSaved();
      onClose();
    } catch (e) {
      toast({ title: t("wb.errorSaving"), description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto" data-testid="teams-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users className="w-5 h-5 text-cyan-600 shrink-0" /> <span className="break-words">{t("team.manage")} — {comp?.title}</span></DialogTitle>
        </DialogHeader>
        <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("team.sizeInfo").replace("{n}", String(cfg.size))}</p>
        {drawn && <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="teams-locked">{t("team.locked")}</p>}

        <div className="space-y-2">
          {teams.map((x) => {
            const n = count(x.id);
            return (
              <div key={x.id} className="flex items-center gap-2" data-testid="team-edit-row">
                <span className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: x.color }} />
                <Input value={x.name} onChange={(e) => setTeams((arr) => arr.map((y) => (y.id === x.id ? { ...y, name: e.target.value } : y)))} className="min-h-[40px] h-10" />
                <span className={`text-xs tabular-nums shrink-0 ${n === cfg.size ? "text-emerald-600" : "text-amber-600"}`}>{n}/{cfg.size}</span>
                <Button type="button" variant="ghost" size="icon" disabled={drawn} onClick={() => removeTeam(x.id)} className="w-8 h-8 shrink-0 text-slate-400 hover:text-red-600" aria-label={t("team.remove")}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            );
          })}
          <Button type="button" variant="outline" disabled={drawn} onClick={addTeam} className="min-h-[40px] w-full text-xs" data-testid="team-add"><Plus className="w-3.5 h-3.5 mr-1" /> {t("team.add")}</Button>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{t("team.members")}</p>
          {main.length === 0 && <p className="text-xs text-slate-400">{t("wb.noMainParticipants")}</p>}
          {main.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2" data-testid="team-member-row">
              <span className="text-sm truncate text-slate-800 dark:text-foreground">{r.participant_name}</span>
              <select value={assign[r.id] || ""} disabled={drawn} onChange={(e) => setAssign((a) => ({ ...a, [r.id]: e.target.value }))} className={SELECT_CLS} aria-label={r.participant_name}>
                <option value="">{t("team.none")}</option>
                {teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
          ))}
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onClose} className="min-h-[44px]">{t("comp.close")}</Button>
          <Button type="button" onClick={save} disabled={saving} className="bg-cyan-600 hover:bg-cyan-700 min-h-[44px]" data-testid="teams-save">{t("common.save") || "OK"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
