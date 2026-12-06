import React, { useEffect, useState } from "react";
import { Trophy, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import LeagueBoard from "@/components/LeagueBoard";

// v6.048 — the general standing of a league for everybody: opened from a round of the league (the page of the competitions).
export default function LeagueView({ leagueId, onClose }) {
  const { t } = useLanguage();
  const [league, setLeague] = useState(null);
  const [state, setState] = useState("loading");

  useEffect(() => {
    if (!leagueId) return undefined;
    let alive = true;
    setState("loading");
    (async () => {
      try {
        const l = await base44.entities.League.get(leagueId);
        if (!alive) return;
        setLeague(l);
        setState("ok");
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => { alive = false; };
  }, [leagueId]);

  return (
    <Dialog open={!!leagueId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 break-words">
            <Trophy className="w-5 h-5 text-amber-500 shrink-0" /> <span>{t("lg.standings")}{league ? ` — ${league.name}` : ""}</span>
          </DialogTitle>
        </DialogHeader>
        {state === "loading" && <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>}
        {state === "error" && <p className="text-sm text-slate-500" data-testid="league-view-error">{t("lg.notFound")}</p>}
        {state === "ok" && league && <LeagueBoard league={league} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="min-h-[44px]">{t("comp.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
