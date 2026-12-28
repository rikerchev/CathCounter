import React, { useCallback, useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { hasRole } from "@/lib/roles";
import { useLanguage } from "@/lib/i18n";
import { Check, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import MerchantBanner from "@/components/MerchantBanner";
import { parseLeagueConfig, stringifyLeagueConfig } from "@/lib/league";
import { parseSponsors, sponsorKey, withSponsorStatusByKey } from "@/lib/sponsorBanners";

// v7.049 - Администрация -> "Спонсорски банери": the banners of the sponsors that the organizers of leagues and competitions add wait here for
// the administrator. Only an approved banner is shown to everybody; a banner added by an administrator is approved at once. Approve / reject
// changes the status of ONE banner (found by its content in the freshly read record, so nothing else is touched). The server makes sure that
// only an administrator can set a status (server/lib/sponsorApproval.ts).

const FILTERS = [
  { id: "pending", label: "Чакат одобрение" },
  { id: "approved", label: "Одобрени" },
  { id: "rejected", label: "Отхвърлени" },
  { id: "all", label: "Всички" },
];
const BADGE = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
  rejected: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
};
const BADGE_TEXT = { pending: "Чака одобрение", approved: "Одобрен", rejected: "Отхвърлен" };

/** [{ rowKey, kind, recordId, title, who, item, key }] from the leagues and the competitions. */
export function collectSponsorRows(leagues, competitions) {
  const rows = [];
  for (const l of leagues || []) {
    const cfg = parseLeagueConfig(l.config);
    cfg.sponsorBanners.items.forEach((item, i) => rows.push({ rowKey: `L:${l.id}:${i}`, kind: "league", recordId: l.id, title: l.name || "(без име)", who: l.created_by || "", item, key: sponsorKey(item) }));
  }
  for (const c of competitions || []) {
    parseSponsors(c.sponsor_banners).items.forEach((item, i) => rows.push({ rowKey: `C:${c.id}:${i}`, kind: "competition", recordId: c.id, title: c.title || "(без име)", who: c.created_by || "", item, key: sponsorKey(item), date: c.date || "" }));
  }
  return rows;
}

export default function AdminSponsors() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const isAdmin = !user || hasRole(user, "admin");
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState("pending");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try {
      const [leagues, comps] = await Promise.all([
        base44.entities.League.list("-created_date", 300),
        base44.entities.Competition.list("-date", 500),
      ]);
      setRows(collectSponsorRows(leagues || [], comps || []));
    } catch (e) {
      setRows(null);
      setError(e?.message || "Грешка при зареждане");
    }
  }, []);

  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load, tick]);

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0, all: 0 };
    for (const r of rows || []) { c[r.item.status] += 1; c.all += 1; }
    return c;
  }, [rows]);
  const shown = (rows || []).filter((r) => filter === "all" || r.item.status === filter);

  async function setStatus(row, status) {
    setBusy(row.rowKey);
    setError("");
    try {
      if (row.kind === "league") {
        const fresh = await base44.entities.League.get(row.recordId);
        const { value, changed } = withSponsorStatusByKey(parseLeagueConfig(fresh.config).sponsorBanners, row.key, status);
        if (!changed) throw new Error("Банерът вече е променен от организатора - обновете списъка.");
        const cfg = { ...parseLeagueConfig(fresh.config), sponsorBanners: value };
        await base44.entities.League.update(row.recordId, { config: stringifyLeagueConfig(cfg) });
      } else {
        const fresh = await base44.entities.Competition.get(row.recordId);
        const { value, changed } = withSponsorStatusByKey(fresh.sponsor_banners, row.key, status);
        if (!changed) throw new Error("Банерът вече е променен от организатора - обновете списъка.");
        await base44.entities.Competition.update(row.recordId, { sponsor_banners: JSON.stringify(value) });
      }
      await load();
    } catch (e) {
      setError(e?.message || "Грешка при запис");
    } finally {
      setBusy("");
    }
  }

  if (!isAdmin) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 text-center">
        <p className="text-slate-400 text-sm">{t("menuGroup.noAccess")}</p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4" data-testid="admin-sponsors">
      <div>
        <h1 className="text-lg font-bold text-slate-800 dark:text-slate-100">Спонсорски банери</h1>
        <p className="text-xs text-slate-500 mt-1">
          Банерите, които организаторите на лиги и състезания добавят, се виждат от всички едва след вашето одобрение. Банер, добавен от администратор, е одобрен веднага.
          Ако организаторът промени одобрен банер, той отново чака одобрение. За сега банерите не се таксуват.
        </p>
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            data-testid={`sponsor-filter-${f.id}`}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
              filter === f.id ? "bg-sky-600 text-white border-sky-600" : "bg-white dark:bg-card text-slate-600 dark:text-slate-300 border-slate-200 dark:border-border"
            }`}
          >
            {f.label} ({counts[f.id]})
          </button>
        ))}
        <button
          onClick={() => setTick((n) => n + 1)}
          className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border bg-white dark:bg-card text-slate-600 dark:text-slate-300 border-slate-200 dark:border-border"
          aria-label="Обнови"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Обнови
        </button>
      </div>

      {error && <p className="text-xs text-red-600" role="alert" data-testid="sponsor-admin-error">{error}</p>}
      {rows === null && !error && <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>}
      {rows !== null && shown.length === 0 && <p className="text-sm text-slate-400 text-center py-8" data-testid="sponsor-admin-empty">Няма банери в този списък.</p>}

      <div className="space-y-3">
        {shown.map((r) => (
          <div key={r.rowKey} className="rounded-xl border border-slate-200 dark:border-border p-3 space-y-2 bg-white dark:bg-card" data-testid="sponsor-admin-row" data-status={r.item.status}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{r.kind === "league" ? "Лига" : "Състезание"}: {r.title}</p>
                <p className="text-[11px] text-slate-400 truncate">{[r.who, r.date].filter(Boolean).join(" · ")}</p>
              </div>
              <span className={`shrink-0 text-[11px] font-semibold rounded-full px-2 py-0.5 ${BADGE[r.item.status]}`}>{BADGE_TEXT[r.item.status]}</span>
            </div>
            <MerchantBanner name={r.item.name} description={r.item.description} logoUrl={r.item.logo_url} logoSize={r.item.logo_size} bg={r.item.bg} className="py-1" />
            {r.item.link ? (
              <a href={r.item.link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-400 break-all">
                <ExternalLink className="w-3 h-3 shrink-0" /> {r.item.link}
              </a>
            ) : <p className="text-[11px] text-slate-400">Без връзка</p>}
            <div className="flex gap-2">
              {r.item.status !== "approved" && (
                <button disabled={busy === r.rowKey} onClick={() => setStatus(r, "approved")} data-testid="sponsor-admin-approve"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white disabled:opacity-50">
                  <Check className="w-3.5 h-3.5" /> Одобри
                </button>
              )}
              {r.item.status !== "rejected" && (
                <button disabled={busy === r.rowKey} onClick={() => setStatus(r, "rejected")} data-testid="sponsor-admin-reject"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-300 text-red-700 disabled:opacity-50">
                  <X className="w-3.5 h-3.5" /> Отхвърли
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
