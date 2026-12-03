import { useCallback, useEffect, useState } from "react";
import { Check, X, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { setMerchantStatus } from "@/lib/merchantAdmin";
import MerchantBanner from "@/components/MerchantBanner";
import { isAdvertiser } from "@/lib/merchantKinds";

// v4.026 — admin-only queue of newly registered merchants, shown at the very
// top of "Водоеми" / "Търговски обекти" (Одобрени търговци). Replaces the
// approval queue of the removed "Търговци" menu. Renders nothing when there is
// nothing pending.
export default function PendingMerchantApprovals({ type, onChanged }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    try {
      const list = type === "water_body" ? await base44.entities.WaterBody.list() : await base44.entities.Venue.list();
      // v5.004 — "venue" = commercial venues only, "advertiser" = the advertisers (also Venue records)
      setItems((list || []).filter((x) => x.status === "pending" && (type === "water_body" || isAdvertiser(x) === (type === "advertiser"))));
    } catch {
      setItems([]);
    }
  }, [type]);

  useEffect(() => { load(); }, [load]);

  async function decide(item, status) {
    setBusyId(item.id);
    try {
      await setMerchantStatus(type, item, status);
      toast({ title: status === "approved" ? t("awb.approved") : t("awb.rejected") });
      await load();
      if (onChanged) await onChanged();
    } catch (e) {
      toast({ title: t("awb.error"), description: e.message, variant: "destructive" });
    } finally {
      setBusyId("");
    }
  }

  if (items.length === 0) return null;

  return (
    <div className="rounded-2xl bg-amber-50 border border-amber-200 dark:bg-amber-900/20 dark:border-amber-800 p-3 space-y-3">
      <p className="text-sm font-semibold text-amber-800 dark:text-amber-400">
        {t("awb.pending")} ({items.length})
      </p>
      {items.map((item) => (
        <div key={item.id} className="rounded-xl bg-white dark:bg-card border border-amber-100 dark:border-amber-900/40 p-3 space-y-2">
          <MerchantBanner
            name={item.name}
            description={item.ad_description}
            logoUrl={item.logo_url}
            logoSize={item.logo_size || "auto"}
            bg={item.banner_bg}
          />
          <div className="text-xs text-slate-500 dark:text-muted-foreground space-y-0.5">
            {(item.location || item.address) && <p>{item.location || item.address}</p>}
            {item.owner_name && <p>{t("awb.owner")}: {item.owner_name}</p>}
            {item.contact_phone && <p>{t("awb.phone")}: {item.contact_phone}</p>}
            {item.contact_email && <p>{t("awb.email")}: {item.contact_email}</p>}
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={busyId === item.id} onClick={() => decide(item, "approved")} className="bg-emerald-600 hover:bg-emerald-700 min-h-[40px]">
              {busyId === item.id ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Check className="w-4 h-4 mr-1" />} {t("awb.approve")}
            </Button>
            <Button size="sm" variant="outline" disabled={busyId === item.id} onClick={() => decide(item, "rejected")} className="min-h-[40px]">
              <X className="w-4 h-4 mr-1" /> {t("awb.reject")}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
