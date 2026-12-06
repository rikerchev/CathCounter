import React, { useMemo } from "react";
import { useLanguage } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { detectedIdentities, renameIdentity, mergeIdentity, isRegistered } from "@/lib/league";

// v6.049 — the permanent identifiers of the participants and of the teams of a league. Every name written in the rounds
// belongs to one identifier; the organizer gives it a display name and joins the names of one participant / team that
// were written differently (the results then add up, whatever the spelling or the later change of the name).
const SELECT_CLS = "h-9 rounded-md border border-input bg-transparent px-2 text-xs shadow-sm dark:bg-card dark:border-border max-w-[10rem]";

function Group({ kind, cfg, comps, regs, onSave }) {
  const { t } = useLanguage();
  const rows = useMemo(() => detectedIdentities(cfg, kind, comps, regs), [cfg, kind, comps, regs]);
  if (rows.length === 0) return <p className="text-xs text-slate-400">{t("lg.idNone")}</p>;
  return (
    <div className="space-y-1.5" data-testid={`ident-${kind}`}>
      <p className="text-xs font-bold text-slate-700 dark:text-foreground">{kind === "team" ? t("lg.idTeams") : t("lg.idPlayers")}</p>
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-2 rounded-lg bg-slate-50 dark:bg-accent p-2" data-testid="ident-row">
          <span className="shrink-0 text-[10px] font-mono text-slate-400 w-16 truncate" title={isRegistered(row.key) ? row.key : ""}>{isRegistered(row.key) ? row.key : t("lg.idNoId")}</span>
          <Input
            defaultValue={row.name}
            onBlur={(e) => { const v = e.target.value.trim(); if (v && (v !== row.name || !isRegistered(row.key))) onSave(renameIdentity(cfg, kind, row, v)); }}
            className="min-h-[36px] text-sm flex-1 min-w-0"
            data-testid="ident-name"
          />
          {rows.length > 1 && (
            <select
              className={SELECT_CLS}
              value=""
              onChange={(e) => { const target = rows.find((x) => x.key === e.target.value); if (target) onSave(mergeIdentity(cfg, kind, row, target)); }}
              data-testid="ident-merge"
            >
              <option value="">{t("lg.idSame")}</option>
              {rows.filter((x) => x.key !== row.key).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
            </select>
          )}
        </div>
      ))}
    </div>
  );
}

export default function LeagueIdentities({ cfg, comps, regs, kinds, onSave }) {
  const { t } = useLanguage();
  return (
    <div className="mt-2 space-y-3 rounded-xl border border-slate-100 dark:border-border p-3" data-testid="league-identities">
      <p className="text-[11px] text-slate-400">{t("lg.idHint")}</p>
      {kinds.map((k) => <Group key={k} kind={k} cfg={cfg} comps={comps} regs={regs} onSave={onSave} />)}
    </div>
  );
}
