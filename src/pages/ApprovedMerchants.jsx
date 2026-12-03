import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Store, Waves, Trash2, Loader2, PlusCircle, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { useAuth } from "@/lib/AuthContext";
import { base44 } from "@/api/base44Client";
import { hasRole } from "@/lib/roles";
import { venueKind } from "@/lib/merchantKinds";
import PendingMerchantApprovals from "@/components/PendingMerchantApprovals";
import { CountryFilterSelect, MerchantSearchInput, MerchantRow, MerchantStatusBadge, matchesSearch, sortPendingFirst } from "@/components/MerchantList";

// v4.029 — the page behind the "Одобрени търговци" menu itself: EVERY merchant
// (water bodies and commercial venues together), the ones waiting for approval
// first. A tap opens the merchant in its own submenu page (Водоеми / Търговски
// обекти) where it is viewed and edited. Rejected requests can be deleted here,
// one by one or all at once.
const ENTITY = { water_body: "WaterBody", venue: "Venue", advertiser: "Venue" };

export default function ApprovedMerchants() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const isAdmin = hasRole(user, "admin");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [busyKey, setBusyKey] = useState("");

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [wbs, venues] = await Promise.all([
        base44.entities.WaterBody.list(),
        base44.entities.Venue.list("-created_date", 200),
      ]);
      const mine = (list) => (isAdmin ? list || [] : (list || []).filter((x) => x.created_by_id === user.id));
      setItems([
        ...mine(wbs).map((x) => ({ ...x, _type: "water_body" })),
        // v5.004 — advertisers are Venue records with a marker: shown with their own type
        ...mine(venues).map((x) => ({ ...x, _type: venueKind(x) })),
      ]);
    } catch (e) {
      toast({ title: t("common.couldNotLoad"), description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin, toast, t]);

  useEffect(() => { load(); }, [load]);

  async function removeOne(item) {
    if (!window.confirm(t("am.confirmDelete").replace("{name}", item.name || ""))) return;
    setBusyKey(`${item._type}:${item.id}`);
    try {
      await base44.entities[ENTITY[item._type]].delete(item.id);
      toast({ title: t("am.deleted") });
      await load();
    } catch (e) {
      toast({ title: t("awb.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusyKey("");
    }
  }

  const rejected = items.filter((x) => x.status === "rejected");

  async function removeAllRejected() {
    if (!window.confirm(t("am.confirmDeleteAll").replace("{n}", String(rejected.length)))) return;
    setBusyKey("all");
    try {
      for (const item of rejected) {
        await base44.entities[ENTITY[item._type]].delete(item.id);
      }
      toast({ title: t("am.deleted") });
    } catch (e) {
      toast({ title: t("awb.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusyKey("");
      await load();
    }
  }

  function open(item) {
    const page = item._type === "water_body" ? "/water-body-management" : item._type === "advertiser" ? "/trader-advertisers" : "/trader-venues";
    navigate(`${page}?open=${item.id}`);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-cyan-600 rounded-full animate-spin" />
      </div>
    );
  }

  const shown = sortPendingFirst(
    items.filter((x) => (!countryFilter || x.country === countryFilter) && matchesSearch(x, search, ["location", "address"]))
  );

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Store className="w-6 h-6 text-cyan-600 shrink-0" />
          <h1 className="text-xl font-bold text-slate-800 dark:text-foreground truncate">{t("nav.approvedTraders")}</h1>
        </div>
        <Link
          to="/merchant-request?auto=1"
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 text-white text-sm font-medium hover:bg-cyan-700 min-h-[44px] shrink-0"
        >
          <PlusCircle className="w-4 h-4" /> {t("mr.register")}
        </Link>
      </div>

      {isAdmin && (
        <>
          <PendingMerchantApprovals type="water_body" onChanged={load} />
          <PendingMerchantApprovals type="venue" onChanged={load} />
          <PendingMerchantApprovals type="advertiser" onChanged={load} />
        </>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-slate-400 text-center py-10">{t("mbe.noResults")}</p>
      ) : (
        <div className="space-y-3">
          <MerchantSearchInput value={search} onChange={setSearch} />
          <CountryFilterSelect value={countryFilter} onChange={setCountryFilter} />
          {rejected.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              disabled={busyKey === "all"}
              onClick={removeAllRejected}
              className="min-h-[40px] text-red-600 border-red-200 hover:text-red-700 dark:text-red-400 dark:border-red-900/40"
            >
              {busyKey === "all" ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Trash2 className="w-4 h-4 mr-1" />}
              {t("am.deleteAllRejected")} ({rejected.length})
            </Button>
          )}
          {shown.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6">{t("mbe.noResults")}</p>
          ) : (
            shown.map((x) => {
              const key = `${x._type}:${x.id}`;
              return (
                <div key={key} className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <MerchantRow
                      name={x.name}
                      logoUrl={x.logo_url}
                      subtitle={x.location || x.address}
                      onClick={() => open(x)}
                      badges={
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-accent dark:text-muted-foreground">
                            {x._type === "water_body" ? <Waves className="w-3 h-3" /> : x._type === "advertiser" ? <Briefcase className="w-3 h-3" /> : <Store className="w-3 h-3" />}
                            {x._type === "water_body" ? t("mr.typeWaterBody") : x._type === "advertiser" ? t("mr.typeAdvertiser") : t("mr.typeVenue")}
                          </span>
                          <MerchantStatusBadge status={x.status} isActive={x._type === "water_body" ? true : x.is_active} />
                        </span>
                      }
                    />
                  </div>
                  {x.status === "rejected" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => removeOne(x)}
                      disabled={busyKey === key || busyKey === "all"}
                      title={t("common.delete")}
                      aria-label={t("common.delete")}
                      className="h-11 w-11 p-0 shrink-0 text-red-600 border-red-200 hover:text-red-700 dark:text-red-400 dark:border-red-900/40"
                    >
                      {busyKey === key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
