import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Trophy, Loader2, Calendar, Link2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import AdBanner from "@/components/AdBanner";
import BottomAdBanner from "@/components/BottomAdBanner";
import SponsorBanners from "@/components/SponsorBanners";
import LeagueBoard, { useLeagueData } from "@/components/LeagueBoard";
import { parseLeagueConfig, leagueCompsFor, leagueStandings, leagueFinance } from "@/lib/league";

// v6.057 — the PUBLIC page of a league (/league/:id): readable by everybody with the link, without signing in - the standing(s),
// the chart, the calendar of the rounds, the regulation, the awards, the prizes and the sponsors. Nothing here is private: the
// payments are NOT part of it (they are readable only by the organizer), and the page has no editing.
const fmt = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toFixed(2));
const fill = (s, vars) => Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);

function Body({ league }) {
  const { t, lang } = useLanguage();
  const data = useLeagueData(league, 0);
  const cfg = parseLeagueConfig(league.config);
  const rounds = leagueCompsFor(league, data.records || [], data.comps);
  const st = leagueStandings(league, rounds, data.regs, Date.now(), data.members || []);
  const dateOf = (c) => {
    const d = c && c.date ? new Date(c.date) : null;
    return d && Number.isFinite(d.getTime()) ? d.toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric" }) : "—";
  };
  const list = (data.records || []).filter((r) => r.status !== "declined").sort((a, b) => (a.round_no || 0) - (b.round_no || 0));
  const compOf = (r) => (data.comps || []).find((c) => c.id === r.competition_id);
  const fromBoard = (b, kind) => (b ? b.rows.map((r) => ({ kind, name: r.name })) : []);
  const payers = cfg.registration === "season" ? (data.members || []) : [...fromBoard(st.individual, "player"), ...fromBoard(st.team, "team")];
  const winners = st.individual ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => st.individual.rows.filter((r) => r.rank === p).map((r) => r.name)) : [];
  const fin = leagueFinance(league, payers, [], winners);
  const f = cfg.finance;
  const hasMoney = f.fee > 0 || f.teamFee > 0 || f.sponsors.length > 0 || f.prizes.length > 0;
  return (
    <div className="space-y-5">
      {list.length > 0 && (
        <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm space-y-2" data-testid="public-calendar">
          <div className="flex items-center gap-2 pb-1 border-b border-slate-100 dark:border-border">
            <Calendar className="w-4 h-4 text-cyan-600 shrink-0" />
            <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.pub.calendar")}</p>
          </div>
          {list.map((r) => {
            const c = compOf(r);
            return (
              <div key={r.id} className="flex items-start gap-3 text-sm" data-testid="public-round">
                <span className="w-10 shrink-0 font-bold text-slate-500">{t("lg.roundShort")}{r.round_no}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-800 dark:text-foreground break-words">{c ? c.title : t("lg.pub.waiting")}</p>
                  <p className="text-xs text-slate-500">{r.water_body_name || "—"}{c ? ` · ${dateOf(c)}` : ""}{r.status === "invited" ? ` · ${t("lg.pub.invited")}` : ""}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm">
        <LeagueBoard league={league} />
      </div>

      <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm space-y-1" data-testid="public-rules">
        <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.pub.rules")} · {t("lg.version")} {cfg.version}</p>
        <p className="text-xs text-slate-600 dark:text-muted-foreground">{t(`lg.st.${cfg.standing}`)} · {t(`lg.sys.${cfg.system}`)} · {cfg.counting === "best" ? `${t("lg.countBest")}: ${cfg.best}` : t("lg.countAll")}</p>
        <p className="text-xs text-slate-600 dark:text-muted-foreground">{cfg.tiebreak.length === 0 ? t("lg.tieNone") : `${t("lg.tieIntro")} ${cfg.tiebreak.map((k, i) => `${i + 1}) ${t(`lg.tb.${k}`)}`).join("; ")}; ${t("lg.tieEnd")}`}</p>
        <p className="text-xs text-slate-600 dark:text-muted-foreground">{cfg.registration === "season" ? t("lg.reg.season") : t("lg.reg.open")}</p>
        <p className="text-[11px] text-slate-400">{t("lg.missedHint")}</p>
      </div>

      {hasMoney && (
        <div className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm space-y-2" data-testid="public-prizes">
          <p className="text-sm font-bold text-slate-800 dark:text-foreground">{t("lg.pub.prizes")}</p>
          {(f.fee > 0 || f.teamFee > 0) && <p className="text-xs text-slate-600 dark:text-muted-foreground">{f.fee > 0 ? `${t("lg.fin.fee")}: ${fmt(f.fee)} ${f.currency}` : ""}{f.fee > 0 && f.teamFee > 0 ? " · " : ""}{f.teamFee > 0 ? `${t("lg.fin.teamFee")}: ${fmt(f.teamFee)} ${f.currency}` : ""}</p>}
          {fin.payouts.length > 0 && (
            <div className="space-y-0.5">
              {fin.payouts.map((p) => (
                <p key={p.place} className="text-sm text-slate-700 dark:text-foreground" data-testid="public-payout">{p.place}. {p.names.join(", ") || "—"} <span className="text-xs text-slate-500">({fmt(p.pct)}% · {fmt(p.amountExpected)} {f.currency})</span></p>
              ))}
              <p className="text-[11px] text-slate-400">{fill(t("lg.fin.prizeFundExpected"), { n: `${fmt(fin.prizeFundExpected)} ${f.currency}` })}</p>
            </div>
          )}
          {f.sponsors.length > 0 && (
            <div className="space-y-0.5" data-testid="public-sponsors">
              <p className="text-xs font-bold text-slate-500">{t("lg.fin.sponsors")}</p>
              {f.sponsors.map((s, i) => <p key={i} className="text-sm text-slate-700 dark:text-foreground">{s.name}</p>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function PublicLeague() {
  const { id } = useParams();
  const { t, lang } = useLanguage();
  const { isAuthenticated } = useAuth();
  const [league, setLeague] = useState(undefined); // undefined = loading, null = not found
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const l = await base44.entities.League.get(id);
        if (alive) setLeague(l || null);
      } catch { if (alive) setLeague(null); }
    })();
    return () => { alive = false; };
  }, [id]);
  useEffect(() => {
    if (league && league.name) {
      const old = document.title;
      document.title = `${league.name} — CatchCount`;
      return () => { document.title = old; };
    }
    return undefined;
  }, [league]);

  const cfg = league ? parseLeagueConfig(league.config) : null;
  // v6.058 — the copied link carries the language of the app: the preview of the link in a group (title / description) is
  // then shown in that language (see server/routes/share.ts); the page itself ignores the parameter
  const link = `${window.location.origin}/league/${id}${lang ? `?lang=${encodeURIComponent(lang)}` : ""}`;
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the link is shown anyway */ }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-sky-50 via-white to-cyan-50 dark:from-background dark:via-background dark:to-background" style={{ paddingBottom: "var(--bottom-ads-h, 0px)" }} data-testid="public-league">
      {/* v7.047 — the banners of "CatchCount League" (the sponsors of the leagues) are shown here too, not only in the menu */}
      <AdBanner />
      <div className="max-w-2xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-cyan-700 dark:text-cyan-400">CatchCount League</p>
          <Link to={isAuthenticated ? "/leagues" : "/login"} className="text-sm text-cyan-700 dark:text-cyan-400 hover:underline min-h-[44px] flex items-center px-2" data-testid="public-enter">{isAuthenticated ? t("lg.pub.toLeagues") : t("lg.pub.signIn")}</Link>
        </div>
        {league === undefined && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>}
        {league === null && <p className="text-sm text-slate-500" data-testid="public-notfound">{t("lg.pub.notFound")}</p>}
        {league && (
          <>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Trophy className="w-6 h-6 text-amber-500 shrink-0" />
                <h1 className="text-xl font-bold text-slate-800 dark:text-foreground break-words" data-testid="public-title">{league.name}</h1>
              </div>
              {(cfg.series || cfg.season || cfg.level > 0) && <p className="text-sm text-cyan-700 dark:text-cyan-400">{cfg.series}{cfg.season ? ` · ${cfg.season}` : ""}{cfg.level ? ` · ${t("lg.div.levelRow").replace("{level}", String(cfg.level))}` : ""}</p>}
              {cfg.archived && <p className="text-xs text-slate-500" data-testid="public-archived">{t("lg.pub.archived")}</p>}
              <div className="flex items-center gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={copy} className="min-h-[36px] text-xs" data-testid="public-copy"><Link2 className="w-3.5 h-3.5 mr-1" /> {copied ? t("lg.pub.copied") : t("lg.pub.copy")}</Button>
              </div>
            </div>
            <SponsorBanners value={cfg.sponsorBanners} />
            <Body league={league} />
          </>
        )}
      </div>
      <BottomAdBanner />
    </div>
  );
}
