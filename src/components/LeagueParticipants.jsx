import { useState } from "react";
import { Lock, LockOpen, UserPlus, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import LeagueMemberApprovals from "@/components/LeagueMemberApprovals";
import { activeMembers } from "@/lib/league";

// v6.103 — "Участници и записване" in the menu of the league (the organizer and the administrator), ALWAYS shown for a saved league.
//  - the registration of the league: open (everybody who takes part in a round counts) or "for the season" (a registry of the league; the organizer
//    approves the registrations, lists the members of his club, and the participants can be renamed / moved between player and team / removed here);
//  - "close the registration": no new registration of an ordinary user, neither in the league nor in its rounds (the organizer still adds anybody).
const SELECT_CLS = "h-10 rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-input";

export default function LeagueParticipants({ leagueId, cfg, members, locked, onSaveConfig, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [newMember, setNewMember] = useState({ kind: "player", name: "" });
  const [busy, setBusy] = useState(false);
  const season = cfg.registration === "season";
  const active = activeMembers(members);
  const teams = cfg.standing !== "individual";

  const fail = (e) => {
    const msg = e && e.message ? e.message : "";
    toast({ title: t("lg.error"), description: /already/i.test(msg) ? t("lg.regAlready") : /archived/i.test(msg) ? t("lg.arch.closedError") : msg, variant: "destructive" });
  };
  async function run(fn) {
    setBusy(true);
    try { await fn(); } catch (e) { fail(e); } finally { setBusy(false); if (onChanged) await onChanged(); }
  }
  const add = () => run(async () => {
    if (!newMember.name.trim()) return;
    await base44.entities.LeagueMember.create({ league_id: leagueId, kind: newMember.kind, name: newMember.name });
    setNewMember((m) => ({ ...m, name: "" }));
  });
  const rename = (m, value) => {
    const name = String(value || "").trim().replace(/\s+/g, " ");
    if (!name || name === m.name) return undefined;
    return run(() => base44.entities.LeagueMember.update(m.id, { name }));
  };
  const setKind = (m, kind) => run(() => base44.entities.LeagueMember.update(m.id, { kind }));
  const remove = (m) => run(() => base44.entities.LeagueMember.delete(m.id));
  const toSeason = () => run(async () => { await onSaveConfig({ ...cfg, registration: "season" }); });
  const toggleClosed = () => run(async () => { await onSaveConfig({ ...cfg, registrationClosed: !cfg.registrationClosed }); });

  return (
    <div className="rounded-xl border border-slate-100 dark:border-border p-3 space-y-3" data-testid="league-members">
      <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lm.cardTitle")}</p>

      <div className="rounded-lg bg-slate-50 dark:bg-accent p-2.5 space-y-2">
        <p className="text-xs text-slate-600 dark:text-muted-foreground" data-testid="league-reg-mode">{season ? t("lg.reg.season") : t("lg.reg.open")}</p>
        {!season && (
          <>
            <p className="text-[11px] text-slate-500 dark:text-muted-foreground" data-testid="league-open-note">{t("lm.openNote")}</p>
            <Button size="sm" variant="outline" disabled={busy || locked} onClick={toSeason} className="min-h-[40px]" data-testid="league-to-season">{t("lm.toSeason")}</Button>
            {locked && <p className="text-[11px] text-amber-700 dark:text-amber-400">{t("lm.lockedNote")}</p>}
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={cfg.registrationClosed ? "default" : "outline"} disabled={busy} onClick={toggleClosed} className={`min-h-[40px] ${cfg.registrationClosed ? "bg-amber-600 hover:bg-amber-700 text-white" : ""}`} data-testid="league-close-reg">
            {cfg.registrationClosed ? <LockOpen className="w-4 h-4 mr-1" /> : <Lock className="w-4 h-4 mr-1" />}{cfg.registrationClosed ? t("lm.reopen") : t("lm.close")}
          </Button>
          <span className="text-[11px] text-slate-500 dark:text-muted-foreground flex-1 min-w-[10rem]" data-testid="league-closed-note">{cfg.registrationClosed ? t("lm.closedNote") : t("lm.closeHint")}</span>
        </div>
      </div>

      {(season || members.length > 0) && (
        <LeagueMemberApprovals key={`${cfg.approval}-${cfg.memberList.length}`} cfg={cfg} members={members} onSaveConfig={onSaveConfig} onChanged={onChanged} />
      )}

      {(season || active.length > 0) && (
        <div className="space-y-2" data-testid="league-member-list">
          <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.members")} ({active.length})</p>
          {active.length === 0 && <p className="text-xs text-slate-400">{t("lg.noMembers")}</p>}
          {active.map((m) => (
            <div key={`${m.id}-${m.name}-${m.kind}`} className="flex items-center gap-2 text-sm" data-testid="member-row">
              {teams ? (
                <select className={`${SELECT_CLS} w-28 shrink-0`} value={m.kind} onChange={(e) => setKind(m, e.target.value)} disabled={busy} aria-label={t("lm.kind")} data-testid="member-kind-edit">
                  <option value="player">{t("lg.player")}</option>
                  <option value="team">{t("team.teamWord")}</option>
                </select>
              ) : (
                <span className="text-[10px] uppercase rounded bg-slate-100 dark:bg-accent px-1.5 py-0.5 text-slate-500">{m.kind === "team" ? t("team.teamWord") : t("lg.player")}</span>
              )}
              <Input defaultValue={m.name} maxLength={80} onBlur={(e) => rename(m, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} disabled={busy} aria-label={t("lm.rename")} className="min-h-[40px] flex-1 min-w-0" data-testid="member-name-edit" />
              <Button size="sm" variant="ghost" onClick={() => remove(m)} disabled={busy} aria-label={t("lg.memberRemove")} data-testid="member-remove"><X className="w-4 h-4" /></Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {teams && (
              <select className={`${SELECT_CLS} w-28`} value={newMember.kind} onChange={(e) => setNewMember((m) => ({ ...m, kind: e.target.value }))} data-testid="member-kind">
                <option value="player">{t("lg.player")}</option>
                <option value="team">{t("team.teamWord")}</option>
              </select>
            )}
            <Input value={newMember.name} onChange={(e) => setNewMember((m) => ({ ...m, name: e.target.value }))} placeholder={t("lg.memberName")} className="min-h-[40px] flex-1 min-w-[10rem]" data-testid="member-name" />
            <Button size="sm" onClick={add} disabled={busy || !newMember.name.trim()} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px]" data-testid="member-add"><UserPlus className="w-4 h-4 mr-1" /> {t("lg.memberAdd")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
