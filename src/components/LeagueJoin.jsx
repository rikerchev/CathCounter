import React, { useCallback, useEffect, useState } from "react";
import { UserPlus, UserMinus } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseLeagueConfig, activeMembers } from "@/lib/league";

// v6.051 — registration for the season of a league (a league with registration "season"): a participant registers himself
// (one per account) and, when the league has a team standing, up to three teams. Withdrawing is possible before the season starts.
export default function LeagueJoin({ league, user, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const cfg = parseLeagueConfig(league.config);
  const [members, setMembers] = useState([]);
  const [name, setName] = useState(user?.full_name || "");
  const [team, setTeam] = useState("");

  const load = useCallback(async () => {
    try { setMembers((await base44.entities.LeagueMember.filter({ league_id: league.id })) || []); } catch { setMembers([]); }
  }, [league.id]);
  useEffect(() => { load(); }, [load]);

  if (cfg.registration !== "season" || !user) return null;
  const mine = members.filter((m) => m.created_by_id === user.id);
  const me = mine.find((m) => m.kind === "player");
  const myTeams = mine.filter((m) => m.kind === "team");

  const fail = (e) => {
    const msg = e.message || "";
    toast({ title: t("lg.error"), description: /archived/i.test(msg) ? t("lg.arch.closedError") : /closed/i.test(msg) ? t("lg.regClosed") : /withdrawn|before the season/i.test(msg) ? t("lg.regLocked") : /already/i.test(msg) ? t("lg.regAlready") : msg, variant: "destructive" });
  };
  async function add(kind, value) {
    try {
      const saved = await base44.entities.LeagueMember.create({ league_id: league.id, kind, name: value });
      if (saved && saved.status === "pending") toast({ title: t("lm.sent") }); // v6.102 - the organizer approves the registrations of this league
      if (kind === "team") setTeam("");
      await load();
      if (onChanged) await onChanged();
    } catch (e) { fail(e); }
  }
  async function remove(m) {
    try {
      await base44.entities.LeagueMember.delete(m.id);
      await load();
      if (onChanged) await onChanged();
    } catch (e) { fail(e); }
  }

  return (
    <div className="space-y-2 rounded-xl bg-slate-50 dark:bg-accent p-3" data-testid="league-join">
      <p className="text-xs font-bold text-slate-700 dark:text-foreground">{t("lg.regTitle")} ({activeMembers(members).filter((m) => m.kind === "player").length})</p>
      {cfg.lateJoin === false && <p className="text-[11px] text-slate-400">{t("lg.regNoLate")}</p>}
      {cfg.registrationClosed && !me && <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="join-closed">{t("lm.closedNote")}</p>}
      {cfg.approval === "manual" && !me && !cfg.registrationClosed && <p className="text-[11px] text-slate-500 dark:text-muted-foreground" data-testid="join-approval-hint">{t("lm.joinHint")}</p>}
      {me ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="flex-1 min-w-0 truncate text-slate-700 dark:text-foreground" data-testid="join-me">{t("lg.regYou")}: {me.name}{me.status === "pending" && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" data-testid="join-pending">{t("lm.pendingTag")}</span>}</span>
          <Button size="sm" variant="outline" onClick={() => remove(me)} className="min-h-[36px] text-xs" data-testid="join-leave"><UserMinus className="w-3.5 h-3.5 mr-1" /> {t("lg.regLeave")}</Button>
        </div>
      ) : cfg.registrationClosed ? null : (
        <div className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("lg.regName")} className="min-h-[40px]" data-testid="join-name" />
          <Button size="sm" onClick={() => add("player", name)} disabled={!name.trim()} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px] shrink-0" data-testid="join-btn"><UserPlus className="w-4 h-4 mr-1" /> {t("lg.regJoin")}</Button>
        </div>
      )}
      {me && me.status === "pending" && <p className="text-[11px] text-amber-700 dark:text-amber-300" data-testid="join-pending-note">{t("lm.pendingYou")}</p>}
      {/* v6.077 — the name is shown in the general standing and on the public page of the league (terms, section 14) */}
      <p className="text-[11px] text-slate-500 dark:text-muted-foreground" data-testid="join-public-note">{t("lg.regPublicNote")}</p>
      {cfg.standing !== "individual" && (
        <div className="space-y-1.5">
          {myTeams.map((m) => (
            <div key={m.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1 min-w-0 truncate text-slate-700 dark:text-foreground" data-testid="join-team-mine">{t("lg.regTeam")}: {m.name}{m.status === "pending" && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">{t("lm.pendingTag")}</span>}</span>
              <Button size="sm" variant="outline" onClick={() => remove(m)} className="min-h-[36px] text-xs"><UserMinus className="w-3.5 h-3.5" /></Button>
            </div>
          ))}
          {!cfg.registrationClosed && <div className="flex gap-2">
            <Input value={team} onChange={(e) => setTeam(e.target.value)} placeholder={t("lg.regTeamName")} className="min-h-[40px]" data-testid="join-team-name" />
            <Button size="sm" variant="outline" onClick={() => add("team", team)} disabled={!team.trim()} className="min-h-[40px] shrink-0" data-testid="join-team-btn">{t("lg.regJoinTeam")}</Button>
          </div>}
        </div>
      )}
    </div>
  );
}
