import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SCORING, addGroup, groupsFromChosen, mergeGroup, moveBox, regroupError, removeGroup, renameGroup, sectorsOfGroups } from "@/lib/roundSetup";

const SELECT_CLS = "h-8 rounded-md border border-input bg-transparent px-1 text-[11px] shadow-sm dark:bg-card dark:border-input";

// v6.097 — the system of scoring of the competition of a round + the grouping of the chosen boxes in sectors (the numbers of the boxes and
// their places on the map never change; only the names and the grouping of the sectors of THE COMPETITION).
// `groups` is null while the grouping is the one of the water body.
export default function RoundSetup({ chosen, scoring, onScoring, groups, onGroups }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const editing = open && !!groups; // the choice of boxes started the grouping again -> back to the summary
  const sectors = groups ? sectorsOfGroups(groups) : chosen;
  const error = groups ? regroupError(chosen, sectors) : null;
  const start = () => { onGroups(groupsFromChosen(chosen)); setOpen(true); };
  return (
    <div className="space-y-2" data-testid="round-setup">
      <div className="space-y-1">
        <p className="text-[11px] font-bold text-slate-500">{t("sc.label")}</p>
        <div className="grid grid-cols-2 gap-2">
          {SCORING.map((k) => (
            <button key={k} type="button" onClick={() => onScoring(k)} aria-pressed={scoring === k} data-testid={`round-scoring-${k}`}
              className={`min-h-[40px] px-2 rounded-lg border text-sm ${scoring === k ? "border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-900/20 dark:text-cyan-300" : "border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground"}`}>
              {t(`sc.${k}`)}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-400">{scoring === "french" ? t("sc.hintFrench") : t("sc.hintClassic")}</p>
      </div>
      {chosen.length > 0 && (
        <div className="space-y-1.5" data-testid="round-groups">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-slate-500">{t("rr.group.title")}</p>
            {!editing
              ? <button type="button" onClick={() => (groups ? setOpen(true) : start())} className="text-[11px] text-cyan-700 underline" data-testid="round-groups-edit">{t("rr.group.edit")}</button>
              : <button type="button" onClick={() => setOpen(false)} className="text-[11px] text-cyan-700 underline" data-testid="round-groups-close">{t("rr.group.done")}</button>}
          </div>
          {!editing && (
            <p className="text-[11px] text-slate-500" data-testid="round-groups-summary">
              {sectors.map((s) => `${s.name}: ${s.boxes.join(", ")}`).join(" · ")}
            </p>
          )}
          {editing && (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-400">{t("rr.group.hint")}</p>
              {groups.map((g) => (
                <div key={g.id} className="rounded-md border border-slate-100 dark:border-border p-1.5 space-y-1" data-testid="round-group">
                  <div className="flex items-center gap-1.5">
                    <Input value={g.name} maxLength={40} onChange={(e) => onGroups(renameGroup(groups, g.id, e.target.value))} placeholder={t("rr.group.name")} aria-label={t("rr.group.name")} className="min-h-[34px] flex-1 min-w-0" data-testid="round-group-name" />
                    {groups.length > 1 && g.boxes.length > 0 && (
                      <select className={SELECT_CLS} value="" aria-label={t("rr.group.merge")} onChange={(e) => e.target.value && onGroups(mergeGroup(groups, g.id, e.target.value))} data-testid="round-group-merge">
                        <option value="">{t("rr.group.merge")}</option>
                        {groups.filter((x) => x.id !== g.id).map((x) => <option key={x.id} value={x.id}>{x.name || "?"}</option>)}
                      </select>
                    )}
                    {g.boxes.length === 0 && (
                      <Button size="sm" variant="ghost" onClick={() => onGroups(removeGroup(groups, g.id))} aria-label={t("lg.req.cancel")} className="shrink-0"><X className="w-4 h-4" /></Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {g.boxes.map((b, bi) => (
                      <span key={`${b}-${bi}`} className="inline-flex items-center gap-0.5 rounded border border-slate-200 dark:border-border pl-1.5 text-xs" data-testid="round-group-box" data-box={b}>
                        {b}
                        {groups.length > 1 && (
                          <select className="h-6 w-5 bg-transparent text-[10px] border-0 p-0" value="" aria-label={`${t("rr.group.move")} ${b}`} onChange={(e) => e.target.value && onGroups(moveBox(groups, b, g.id, e.target.value))} data-testid="round-box-move">
                            <option value="">▾</option>
                            {groups.filter((x) => x.id !== g.id).map((x) => <option key={x.id} value={x.id}>{x.name || "?"}</option>)}
                          </select>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => onGroups(addGroup(groups))} className="min-h-[34px]" data-testid="round-group-add"><Plus className="w-4 h-4 mr-1" />{t("rr.group.add")}</Button>
                <Button size="sm" variant="ghost" onClick={() => { onGroups(null); setOpen(false); }} className="min-h-[34px]" data-testid="round-group-reset">{t("rr.group.reset")}</Button>
              </div>
              {error && <p className="text-[11px] text-red-500" data-testid="round-group-error">{t(error)}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
