import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import FrenchSectorWarning from "@/components/FrenchSectorWarning";
import { Input } from "@/components/ui/input";
import { SCORING, addBoxTo, addGroup, groupsFromChosen, poolOf, regroupError, removeBoxFrom, removeGroup, renameGroup, sectorsOfGroups, setCount, swapBox } from "@/lib/roundSetup";

// v6.097 — the system of scoring of the competition of a round + the grouping of the chosen boxes in sectors (the numbers of the boxes and
// their places on the map never change; only the names and the grouping of the sectors of THE COMPETITION).
// `groups` is null while the grouping is the one of the water body.
export default function RoundSetup({ chosen, scoring, onScoring, groups, onGroups }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [activeId, setActive] = useState(""); // the sector that gets the box of the pool that is tapped
  const editing = open && !!groups; // the choice of boxes started the grouping again -> back to the summary
  const sectors = groups ? sectorsOfGroups(groups) : chosen;
  const error = groups ? regroupError(chosen, sectors) : null;
  const pool = groups ? poolOf(chosen, groups) : [];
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
        {/* v6.098 - the French system compares every peg with four neighbours: the sectors as they are now may not suit it (different number of boxes, fewer than five) */}
        <FrenchSectorWarning comp={{ scoring_system: scoring }} sectors={sectors} regs={[]} />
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
                <div key={g.id} onClick={() => setActive(g.id)} className={`rounded-lg border p-2 space-y-2 ${g.id === activeId ? "border-cyan-500" : "border-slate-200 dark:border-border"}`} data-testid="round-group" data-active={g.id === activeId ? "1" : "0"}>
                  <div className="flex gap-2 items-center">
                    <Input value={g.name} maxLength={40} onFocus={() => setActive(g.id)} onChange={(e) => onGroups(renameGroup(groups, g.id, e.target.value))} placeholder={t("rr.group.name")} aria-label={t("rr.group.name")} className="min-h-[44px] flex-1 min-w-0" data-testid="round-group-name" />
                    <Input type="number" inputMode="numeric" min="0" value={g.boxes.length} onFocus={() => setActive(g.id)} onChange={(e) => onGroups(setCount(groups, chosen, g.id, e.target.value))} aria-label={t("rr.group.count")} placeholder={t("rr.group.count")} className="min-h-[44px] w-20" data-testid="round-group-count" />
                    <Button type="button" variant="ghost" size="icon" onClick={() => onGroups(removeGroup(groups, g.id))} disabled={groups.length === 1} aria-label={t("rr.group.remove")} className="min-h-[44px] shrink-0 text-slate-400 hover:text-red-600" data-testid="round-group-remove"><Trash2 className="w-4 h-4" /></Button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {g.boxes.map((b, bi) => (
                      <select key={`${b}-${bi}`} value={b} onChange={(e) => onGroups(e.target.value === "" ? removeBoxFrom(groups, g.id, b) : swapBox(groups, g.id, b, e.target.value))} aria-label={`${t("rr.group.box")} ${b}`} className="h-10 w-14 rounded-md border border-input bg-transparent px-1 text-center text-sm dark:bg-card dark:border-input" data-testid="round-group-box" data-box={b}>
                        <option value={b}>{b}</option>
                        {[...new Set(pool)].filter((x) => x !== b).map((x) => <option key={x} value={x}>{x}</option>)}
                        <option value="">✕</option>
                      </select>
                    ))}
                    {pool.length > 0 && (
                      <select value="" onChange={(e) => e.target.value && onGroups(addBoxTo(groups, g.id, e.target.value))} aria-label={t("rr.group.addBox")} className="h-10 w-14 rounded-md border border-dashed border-input bg-transparent px-1 text-center text-sm dark:bg-card dark:border-input" data-testid="round-group-addbox">
                        <option value="">+</option>
                        {[...new Set(pool)].filter((x) => !g.boxes.includes(x)).map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    )}
                  </div>
                </div>
              ))}
              {pool.length > 0 && (
                <div className="space-y-1" data-testid="round-pool">
                  <p className="text-[11px] text-slate-500">{t("rr.group.pool").replace("{sector}", (groups.find((g) => g.id === activeId) || groups[0]).name || "?")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {pool.map((b, i) => (
                      <button key={`${b}-${i}`} type="button" onClick={() => onGroups(addBoxTo(groups, (groups.find((g) => g.id === activeId) || groups[0]).id, b))} className="min-w-[2.5rem] h-9 px-2 rounded-md border border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300 text-xs" data-testid="round-pool-box" data-box={b}>{b}</button>
                    ))}
                  </div>
                  <p className="text-[11px] text-red-500" data-testid="round-group-pool-left">{t("rr.group.poolLeft")}</p>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => { const next = addGroup(groups); onGroups(next); setActive(next[next.length - 1].id); }} className="min-h-[36px]" data-testid="round-group-add"><Plus className="w-4 h-4 mr-1" />{t("rr.group.add")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => { onGroups(null); setOpen(false); }} className="min-h-[36px]" data-testid="round-group-reset">{t("rr.group.reset")}</Button>
                </div>
                <span className="text-xs text-slate-400">{t("rr.group.total")}: {chosen.reduce((n, x) => n + x.boxes.length, 0) - pool.length}/{chosen.reduce((n, x) => n + x.boxes.length, 0)}</span>
              </div>
              {error && pool.length === 0 && <p className="text-[11px] text-red-500" data-testid="round-group-error">{t(error)}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
