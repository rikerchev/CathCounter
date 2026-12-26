import React, { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Users, Shuffle, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { parseTeamConfig, stringifyTeamConfig, newTeamId, TEAM_COLORS, MIN_TEAM_SIZE, MAX_TEAM_SIZE } from "@/lib/competitionRounds";
import { generateTeams, teamCountFor, cleanGroups, ruleViolations, GEN } from "@/lib/teamGenerator";

// v6.045 — the organizer composes the teams of a team competition: names of the teams and which participant (main list)
// is in which team. Before the draw only; after the draw the composition is fixed (the draw was made by it), the names
// can still be changed.
// v7.042 — "Разпредели случайно": the teams are composed at random (the size of a team is chosen beforehand, 2-20), with the
// conditions of the organizer: groups of ANY size that must be in one team ("заедно") or must NOT share a team ("не в един отбор").
// Nothing is saved until "Запази"; the organizer can generate again and correct by hand.
const SELECT_CLS = "h-10 rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-input max-w-[48%]";

export default function TeamsDialog({ open, onClose, comp, regs, onSaved }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const cfg = parseTeamConfig(comp && comp.team_config);
  const main = useMemo(() => (regs || []).filter((r) => r.competition_id === comp?.id && r.status !== "cancelled" && r.slot_type !== "reserve"), [regs, comp]);
  const drawn = main.some((r) => r.assigned_box != null);
  const [teams, setTeams] = useState([]);
  const [assign, setAssign] = useState({});
  const [saving, setSaving] = useState(false);
  const [sizeText, setSizeText] = useState("");
  const [together, setTogether] = useState([]);
  const [apart, setApart] = useState([]);
  const [adding, setAdding] = useState(null); // "together" | "apart" | null
  const [picked, setPicked] = useState([]);

  useEffect(() => {
    if (!open || !cfg) return;
    setTeams(cfg.teams.map((x) => ({ ...x })));
    setAssign(Object.fromEntries(main.map((r) => [r.id, r.team_id || ""])));
    setSizeText(String(cfg.size));
    const ids = main.map((r) => r.id);
    setTogether(cleanGroups(cfg.together, ids));
    setApart(cleanGroups(cfg.apart, ids));
    setAdding(null);
    setPicked([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, comp?.id]);

  if (!cfg) return null;
  const count = (id) => main.filter((r) => (assign[r.id] || "") === id).length;
  const size = Math.min(MAX_TEAM_SIZE, Math.max(MIN_TEAM_SIZE, Math.round(Number(sizeText)) || cfg.size));
  const teamTotal = teamCountFor(main.length, size);
  const nameOf = (id) => main.find((r) => r.id === id)?.participant_name || "?";
  const inTogether = new Set(together.flat());
  const violations = drawn ? [] : ruleViolations(assign, together, apart);
  const uneven = main.length % teamTotal !== 0;

  function randomize() {
    const res = generateTeams({ ids: main.map((r) => r.id), size, together, apart });
    if (!res.ok) {
      const msg = {
        [GEN.FEW]: t("tg.errFew"),
        [GEN.TOGETHER_BIG]: t("tg.errTogetherBig").replace("{n}", String(res.n)).replace("{max}", String(res.max)),
        [GEN.APART_BIG]: t("tg.errApartBig").replace("{n}", String(res.n)).replace("{t}", String(res.max)),
        [GEN.CONFLICT]: t("tg.errConflict"),
        [GEN.IMPOSSIBLE]: t("tg.errImpossible"),
      }[res.error];
      toast({ title: t("tg.errTitle"), description: msg, variant: "destructive" });
      return;
    }
    const next = teams.slice(0, res.teams.length).map((x) => ({ ...x }));
    while (next.length < res.teams.length) {
      next.push({ id: newTeamId(next), name: `${t("team.teamWord")} ${next.length + 1}`, color: TEAM_COLORS[next.length % TEAM_COLORS.length] });
    }
    const a = Object.fromEntries(main.map((r) => [r.id, ""]));
    res.teams.forEach((members, i) => members.forEach((id) => { a[id] = next[i].id; }));
    setTeams(next);
    setAssign(a);
    toast({ title: t("tg.done").replace("{n}", String(main.length)).replace("{t}", String(res.teams.length)) });
  }

  const groupMax = adding === "together" ? size : teamTotal;
  function togglePick(id) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= groupMax ? p : [...p, id]));
  }
  function confirmGroup() {
    if (picked.length < 2) return;
    if (adding === "together") setTogether((g) => [...g, picked]);
    else setApart((g) => [...g, picked]);
    setAdding(null);
    setPicked([]);
  }
  function openAdd(kind) {
    setAdding(adding === kind ? null : kind);
    setPicked([]);
  }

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
      const ids = main.map((r) => r.id);
      await base44.entities.Competition.update(comp.id, { team_config: stringifyTeamConfig({ size: drawn ? cfg.size : size, teams: names, together: cleanGroups(together, ids), apart: cleanGroups(apart, ids) }) });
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
        <p className="text-xs text-slate-500 dark:text-muted-foreground">{t("team.sizeInfo").replace("{n}", String(drawn ? cfg.size : size))}</p>
        {drawn && <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="teams-locked">{t("team.locked")}</p>}

        {!drawn && (
          <div className="rounded-lg border border-slate-200 dark:border-border p-3 space-y-3" data-testid="teams-generator">
            <div className="flex items-center gap-2">
              <label className="text-sm text-slate-700 dark:text-foreground shrink-0" htmlFor="teams-size">{t("tg.size")}</label>
              <Input id="teams-size" data-testid="teams-size" type="number" inputMode="numeric" min={MIN_TEAM_SIZE} max={MAX_TEAM_SIZE} value={sizeText}
                onChange={(e) => setSizeText(e.target.value)} onBlur={() => setSizeText(String(size))} className="min-h-[40px] h-10 w-20" />
              <span className="text-xs text-slate-500 dark:text-muted-foreground" data-testid="teams-count-info">{t("tg.countInfo").replace("{t}", String(teamTotal)).replace("{n}", String(main.length))}</span>
            </div>
            {uneven && main.length >= 2 && <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="teams-uneven">{t("tg.uneven")}</p>}

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{t("tg.rules")}</p>
              {[["together", together, t("tg.together"), t("tg.togetherHint").replace("{max}", String(size))], ["apart", apart, t("tg.apart"), t("tg.apartHint").replace("{max}", String(teamTotal))]].map(([kind, groups, title, hint]) => (
                <div key={kind} className="space-y-1.5" data-testid={`rules-${kind}`}>
                  <p className="text-sm text-slate-800 dark:text-foreground">{title}</p>
                  <p className="text-[11px] text-slate-400">{hint}</p>
                  {groups.length === 0 && <p className="text-xs text-slate-400">{t("tg.noGroups")}</p>}
                  {groups.map((g, gi) => (
                    <div key={gi} className="flex items-start gap-2 rounded-md bg-slate-50 dark:bg-accent px-2 py-1.5" data-testid="rule-group">
                      <span className="text-xs flex-1 break-words text-slate-700 dark:text-foreground">{g.map(nameOf).join(", ")} <span className="text-slate-400">({g.length})</span></span>
                      <button type="button" className="text-slate-400 hover:text-red-600 shrink-0" aria-label={t("tg.removeGroup")} onClick={() => (kind === "together" ? setTogether : setApart)((x) => x.filter((_, i) => i !== gi))}><X className="w-4 h-4" /></button>
                    </div>
                  ))}
                  <Button type="button" variant="outline" onClick={() => openAdd(kind)} className="min-h-[36px] w-full text-xs" data-testid={`rules-${kind}-add`}><Plus className="w-3.5 h-3.5 mr-1" /> {t("tg.addGroup")}</Button>
                  {adding === kind && (
                    <div className="rounded-md border border-cyan-200 dark:border-border p-2 space-y-1.5" data-testid="rules-picker">
                      <p className="text-xs text-slate-600 dark:text-muted-foreground">{t("tg.pick").replace("{max}", String(groupMax))} <span className="tabular-nums" data-testid="rules-picked">{picked.length}/{groupMax}</span></p>
                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {main.map((r) => {
                          const blocked = kind === "together" && inTogether.has(r.id);
                          const checked = picked.includes(r.id);
                          return (
                            <label key={r.id} className={`flex items-center gap-2 text-sm ${blocked ? "opacity-40" : ""}`}>
                              <input type="checkbox" checked={checked} disabled={blocked || (!checked && picked.length >= groupMax)} onChange={() => togglePick(r.id)} data-testid="rules-pick" />
                              <span className="truncate">{r.participant_name}</span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" onClick={() => { setAdding(null); setPicked([]); }} className="min-h-[36px] flex-1 text-xs">{t("tg.cancel")}</Button>
                        <Button type="button" onClick={confirmGroup} disabled={picked.length < 2} className="min-h-[36px] flex-1 text-xs bg-cyan-600 hover:bg-cyan-700" data-testid="rules-confirm">{t("tg.addConfirm")}</Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <Button type="button" onClick={randomize} disabled={main.length < 2} className="w-full min-h-[44px] bg-cyan-600 hover:bg-cyan-700" data-testid="teams-random"><Shuffle className="w-4 h-4 mr-1.5" /> {t("tg.random")}</Button>
            <p className="text-[11px] text-slate-400">{t("tg.randomHint")}</p>
            {violations.length > 0 && (
              <div className="rounded-md bg-amber-50 dark:bg-amber-950/30 p-2 space-y-0.5" data-testid="teams-violations">
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{t("tg.violated")}</p>
                {violations.map((v, i) => (
                  <p key={i} className="text-xs text-amber-800 dark:text-amber-300">{(v.kind === "together" ? t("tg.violTogether") : t("tg.violApart")).replace("{names}", v.ids.map(nameOf).join(", "))}</p>
                ))}
              </div>
            )}
          </div>
        )}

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
