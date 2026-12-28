import React, { useCallback, useEffect, useState } from "react";
import { Trophy, Plus, Loader2, Settings2, ListOrdered, Mailbox, Archive, Globe } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { hasAnyRole, hasRole } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import LeagueBoard from "@/components/LeagueBoard";
import SponsorBanners from "@/components/SponsorBanners";
import LeagueManager from "@/components/LeagueManager";
import LeagueJoin from "@/components/LeagueJoin";
import LeagueChampions from "@/components/LeagueChampions";
import LeagueRoundAnswer from "@/components/LeagueRoundAnswer";
import { periodText } from "@/lib/leagueRound";
import { parseLeagueConfig } from "@/lib/league";

// v6.049 — CatchCount League: the leagues of the app (a championship of several competitions on one or on different water
// bodies, with a general standing). Everybody sees the leagues and their standings. A water body owner, a venue owner, an
// advertiser and the administrator organize leagues; an invitation to a water body is confirmed by its owner here.
const SELECT_CLS = "h-10 w-full rounded-md border border-input bg-transparent px-2 text-sm shadow-sm dark:bg-card dark:border-input";

function Invitations({ user, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [pick, setPick] = useState({});

  const load = useCallback(async () => {
    try {
      const [recs, wbs, comps, leagues] = await Promise.all([
        base44.entities.LeagueRound.list("-created_date", 500),
        base44.entities.WaterBody.list(),
        base44.entities.Competition.list("-date", 200),
        base44.entities.League.list("-created_date", 200),
      ]);
      const myWb = new Set((wbs || []).filter((w) => w.created_by_id === user?.id).map((w) => w.id));
      const taken = new Set((recs || []).filter((r) => r.status === "accepted" && r.competition_id).map((r) => r.competition_id));
      setItems((recs || []).filter((r) => (r.status === "invited" || r.status === "offered") && myWb.has(r.water_body_id)).map((r) => ({
        rec: r,
        league: (leagues || []).find((l) => l.id === r.league_id),
        allComps: comps || [],
        comps: (comps || []).filter((c) => c.water_body_id === r.water_body_id && c.created_by_id === user?.id && c.status !== "cancelled" && !taken.has(c.id)),
      })));
    } catch { setItems([]); }
  }, [user?.id]);
  useEffect(() => { load(); }, [load]);

  async function answer(it, accept) {
    try {
      if (accept) {
        const cid = pick[it.rec.id];
        if (!cid) return;
        await base44.entities.LeagueRound.update(it.rec.id, { status: "accepted", competition_id: cid });
        await base44.entities.Competition.update(cid, { league_id: it.rec.league_id, league_round: String(it.rec.round_no || "") });
      } else {
        await base44.entities.LeagueRound.update(it.rec.id, { status: "declined" });
      }
      await load();
      if (onChanged) await onChanged();
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    }
  }

  if (items.length === 0) return null;
  return (
    <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-900/10 dark:border-amber-900/40 p-3" data-testid="league-invitations">
      <p className="text-sm font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5"><Mailbox className="w-4 h-4" /> {t("lg.inv.title")} ({items.length})</p>
      {items.map((it) => (
        <div key={it.rec.id} className="rounded-xl bg-white dark:bg-card p-2.5 space-y-2" data-testid="league-invitation">
          <p className="text-sm text-slate-800 dark:text-foreground">
            <b>{it.league ? it.league.name : "—"}</b> · {t("lg.roundNo")} {it.rec.round_no} · {it.rec.water_body_name}
          </p>
          {it.rec.status === "offered" ? (
            // v6.081 — the owner has answered: the organizer of the league has to accept the offer (he can still withdraw it)
            <>
              <p className="text-xs text-slate-500" data-testid="invite-waiting">{t("lg.ans.waiting")}{it.rec.offer_date_from ? ` ${periodText(it.rec.offer_date_from, it.rec.offer_date_to)}` : ""}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => answer(it, false)} className="min-h-[36px]" data-testid="invite-decline">{t("lg.inv.decline")}</Button>
              </div>
            </>
          ) : it.rec.expected_participants || it.rec.request_sectors ? (
            <LeagueRoundAnswer rec={it.rec} league={it.league} comps={it.allComps} onDone={async () => { await load(); if (onChanged) await onChanged(); }} />
          ) : it.comps.length === 0 ? (
            <p className="text-xs text-slate-500">{t("lg.inv.noComp")}</p>
          ) : (
            <select className={SELECT_CLS} value={pick[it.rec.id] || ""} onChange={(e) => setPick((p) => ({ ...p, [it.rec.id]: e.target.value }))} data-testid="invite-pick">
              <option value="">{t("lg.inv.pickComp")}</option>
              {it.comps.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          )}
          {it.rec.status !== "offered" && !it.rec.expected_participants && !it.rec.request_sectors && (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => answer(it, true)} disabled={!pick[it.rec.id]} className="bg-emerald-600 hover:bg-emerald-700 min-h-[36px]" data-testid="invite-accept">{t("lg.inv.accept")}</Button>
              <Button size="sm" variant="outline" onClick={() => answer(it, false)} className="min-h-[36px]" data-testid="invite-decline">{t("lg.inv.decline")}</Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// the archived leagues grouped by series (the newest season first; the leagues without a series last)
function seriesGroups(list) {
  const map = new Map();
  for (const l of list) {
    const cfg = parseLeagueConfig(l.config);
    const key = cfg.series || "";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(l);
  }
  const bySeason = (a, b) => parseLeagueConfig(b.config).season.localeCompare(parseLeagueConfig(a.config).season) || (parseLeagueConfig(a.config).level || 99) - (parseLeagueConfig(b.config).level || 99);
  return [...map.entries()].map(([k, v]) => [k, v.sort(bySeason)]).sort((a, b) => (a[0] === "" ? 1 : b[0] === "" ? -1 : a[0].localeCompare(b[0])));
}

export default function Leagues() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const { user } = useAuth();
  const canOrganize = hasAnyRole(user, ["water_owner", "advertiser", "admin"]);
  const isAdmin = hasRole(user, "admin");
  const [leagues, setLeagues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState({}); // id -> "standings" | "manage"
  const [creating, setCreating] = useState(false);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      setLeagues((await base44.entities.League.list("-created_date", 200)) || []);
    } catch (e) {
      toast({ title: t("lg.error"), description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const toggle = (id, what) => setOpen((o) => ({ ...o, [id]: o[id] === what ? null : what }));
  const mineOrAdmin = (l) => isAdmin || l.created_by_id === user?.id;
  const isArchived = (l) => parseLeagueConfig(l.config).archived;
  const active = leagues.filter((l) => !isArchived(l));
  const archived = leagues.filter(isArchived);
  const [showArchive, setShowArchive] = useState(false);

  const renderCard = (l) => {
    const cfg = parseLeagueConfig(l.config);
    return (
        <div key={l.id} className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm space-y-3" data-testid="league-card">
          <div>
            <p className="font-bold text-slate-800 dark:text-foreground break-words">{l.name}</p>
            <p className="text-xs text-slate-400">{l.rounds_count} {t("lg.roundsWord")} · {t(`lg.st.${cfg.standing}`)} · {t(`lg.sys.${cfg.system}`)}</p>
            {cfg.archived && <LeagueChampions league={l} />}
            {cfg.series && <p className="text-xs text-cyan-700 dark:text-cyan-400" data-testid="league-badge">{cfg.series}{cfg.season ? ` · ${cfg.season}` : ""}{cfg.level ? ` · ${t("lg.div.levelRow").replace("{level}", String(cfg.level))}` : ""}</p>}
          </div>
          <SponsorBanners value={cfg.sponsorBanners} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => toggle(l.id, "standings")} className="min-h-[36px] text-xs" data-testid="league-standings-btn">
              <ListOrdered className="w-3.5 h-3.5 mr-1" /> {t("lg.standings")}
            </Button>
            <a href={`/league/${l.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center rounded-md border border-input bg-transparent px-3 min-h-[36px] text-xs font-medium shadow-sm hover:bg-accent dark:border-border" data-testid="league-public-link">
              <Globe className="w-3.5 h-3.5 mr-1" /> {t("lg.pub.open")}
            </a>
            {mineOrAdmin(l) && (
              <Button size="sm" variant="outline" onClick={() => toggle(l.id, "manage")} className="min-h-[36px] text-xs" data-testid="league-manage-btn">
                <Settings2 className="w-3.5 h-3.5 mr-1" /> {t("lg.manageBtn")}
              </Button>
            )}
          </div>
          {cfg.registration === "season" && <LeagueJoin league={l} user={user} onChanged={() => setTick((x) => x + 1)} />}
          {open[l.id] === "standings" && <LeagueBoard league={l} reloadKey={tick} />}
          {open[l.id] === "manage" && mineOrAdmin(l) && (
            <LeagueManager league={l} user={user} allLeagues={leagues} onSaved={load} onCopied={async (n) => { await load(); if (n && n.id) setOpen((o) => ({ ...o, [l.id]: null, [n.id]: "manage" })); }} onDeleted={async () => { setOpen((o) => ({ ...o, [l.id]: null })); await load(); }} />
          )}
        </div>

    );
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-5" data-testid="leagues-page">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="w-6 h-6 text-amber-500 shrink-0" />
          <h1 className="text-xl font-bold text-slate-800 dark:text-foreground truncate">{t("nav.leagues")}</h1>
        </div>
        {canOrganize && (
          <Button size="sm" onClick={() => setCreating((x) => !x)} className="bg-cyan-600 hover:bg-cyan-700 min-h-[40px] shrink-0" data-testid="league-new">
            <Plus className="w-4 h-4 mr-1" /> {t("lg.new")}
          </Button>
        )}
      </div>
      <p className="text-xs text-slate-400">{canOrganize ? t("lg.pageHint") : t("lg.pageHintUser")}</p>

      {canOrganize && <Invitations user={user} onChanged={load} />}

      {creating && (
        <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm">
          <LeagueManager league={null} user={user} onSaved={async (saved) => { setCreating(false); await load(); if (saved && saved.id) setOpen((o) => ({ ...o, [saved.id]: "manage" })); }} />
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>
      ) : leagues.length === 0 ? (
        <p className="text-sm text-slate-400" data-testid="leagues-empty">{t("lg.noneAll")}</p>
      ) : (
        <div className="space-y-3">
          {active.map(renderCard)}
        </div>
      )}

      {archived.length > 0 && (
        <div className="space-y-3" data-testid="leagues-archive">
          <Button variant="outline" size="sm" onClick={() => setShowArchive((x) => !x)} className="min-h-[40px]" data-testid="archive-toggle">
            <Archive className="w-4 h-4 mr-1" /> {t("lg.arch.title")} ({archived.length})
          </Button>
          {showArchive && seriesGroups(archived).map(([name, list]) => (
            <div key={name || "—"} className="space-y-3" data-testid="archive-group">
              <p className="text-xs font-bold text-slate-500">{name || t("lg.arch.noSeries")}</p>
              {list.map(renderCard)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
