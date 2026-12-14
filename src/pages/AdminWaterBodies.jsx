import React, { useState, useEffect, useCallback } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import { ShieldCheck, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/lib/i18n";
import { effectiveRoles, highestRole } from "@/lib/roles";

// v6.133 — the percent of the commission of CatchCount that the water body owes (of the price without VAT, 6% by default). Only the admin sets it:
// when the registration of the water body is approved, or later for an approved one. It is kept in its own table (never in the public water body).
function CommissionField({ value, onChange, onSave, saving }) {
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2" data-testid="commission-field">
      <div className="space-y-1">
        <label className="text-xs text-slate-500">Комисиона на CatchCount (% от цената без ДДС)</label>
        <Input inputMode="decimal" className="w-28 min-h-[40px]" placeholder="6" value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
      {onSave && (
        <Button type="button" variant="outline" size="sm" className="min-h-[40px]" disabled={saving} onClick={onSave}>Запази процента</Button>
      )}
      <span className="text-xs text-slate-400 pb-2">0 - 50, празно = 6%</span>
    </div>
  );
}

export default function AdminWaterBodies() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { t } = useLanguage();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  // v6.133 — percent of the commission per water body: { [id]: "6" } (text of the field), and whether the billing tables exist
  const [pct, setPct] = useState({});
  const [pctSaved, setPctSaved] = useState({});
  const [billingReady, setBillingReady] = useState(false);
  const [pctBusy, setPctBusy] = useState("");

  const loadPercents = useCallback(async () => {
    try {
      const data = await base44.billing.waterBodies();
      const map = {};
      for (const w of data.water_bodies || []) map[w.id] = String(w.commission_percent ?? 6);
      setPct(map);
      setPctSaved(map);
      setBillingReady(true);
    } catch {
      setBillingReady(false); // the update v6.132 is not applied yet (or not an admin): the field is simply not shown
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const all = await base44.entities.WaterBody.list();
      setRequests(all || []);
      loadPercents();
    } catch (e) {
      toast({ title: t("wb.errorLoading"), description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast, loadPercents]);

  useEffect(() => {
    load();
  }, [load]);

  // saves the percent of one water body; true when it is saved (or there is nothing to save)
  async function savePercent(wb, silent = false) {
    if (!billingReady) return true;
    const value = String(pct[wb.id] ?? "6").trim();
    if (value === String(pctSaved[wb.id] ?? "6")) return true;
    setPctBusy(wb.id);
    try {
      const r = await base44.billing.setCommission(wb.id, value);
      setPct((m) => ({ ...m, [wb.id]: String(r.commission_percent) }));
      setPctSaved((m) => ({ ...m, [wb.id]: String(r.commission_percent) }));
      if (!silent) toast({ title: `Комисионата е ${r.commission_percent}%` });
      return true;
    } catch (e) {
      toast({ title: "Комисионата не е запазена", description: e?.message || "", variant: "destructive" });
      return false;
    } finally {
      setPctBusy("");
    }
  }

  async function setStatus(wb, status) {
    // approving a registration: the percent is saved first; when it is refused the water body is not approved
    if (status === "approved" && !(await savePercent(wb, true))) return;
    try {
      await base44.entities.WaterBody.update(wb.id, { status });
      if (status === "approved" && wb.created_by_id) {
        try {
          const users = await base44.asServiceRole.entities.User.filter({ id: wb.created_by_id });
          const u = users && users[0];
          if (u) {
            // v2.76 — was `Array.isArray(u.roles) ? u.roles : []` +
            // `u.role === "admin" ? "admin" : "water_owner"`. The explicit
            // "keep admin" check only protected `role`, not `roles` — and if
            // this ran (or a role-request approval ran) on a stale read
            // right after/before that other flow's write, the two
            // independent read-modify-writes could still race. Routing
            // through the same effectiveRoles()+highestRole() pair used
            // everywhere else means "admin" is folded in before computing
            // the new role, however u.roles looked at read time.
            const currentRoles = effectiveRoles(u);
            const newRoles = currentRoles.includes("water_owner") ? currentRoles : [...currentRoles, "water_owner"];
            const newRole = highestRole(newRoles);
            await base44.asServiceRole.entities.User.update(u.id, { roles: newRoles, role: newRole });
          }
        } catch (e) {
          console.error("Failed to update user role:", e);
        }
      }
      toast({ title: status === "approved" ? t("awb.approved") : t("awb.rejected") });
      await load();
    } catch (e) {
      toast({ title: t("awb.error"), description: e.message, variant: "destructive" });
    }
  }

  if (user && user.role !== "admin") {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 text-center">
        <p className="text-slate-400 text-sm">{t("awb.noAccess")}</p>
      </div>
    );
  }

  const pending = requests.filter((w) => w.status === "pending");
  const others = requests.filter((w) => w.status !== "pending");

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-6 h-6 text-cyan-600" />
        <h1 className="text-xl font-bold text-slate-800 dark:text-foreground">{t("awb.title")}</h1>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-slate-200 border-t-cyan-600 rounded-full animate-spin" />
        </div>
      ) : (
        <>
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">{t("awb.pending")} ({pending.length})</h2>
            {pending.length === 0 ? (
              <p className="text-sm text-slate-400">{t("awb.noPending")}</p>
            ) : (
              pending.map((w) => (
                <div key={w.id} className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm">
                  <h3 className="font-bold text-slate-800 dark:text-foreground">{w.name}</h3>
                  <p className="text-xs text-slate-400">{w.location}</p>
                  <div className="mt-2 text-sm text-slate-600 dark:text-muted-foreground space-y-1">
                    {w.owner_name && <p>{t("awb.owner")}: {w.owner_name}</p>}
                    {w.contact_phone && <p>{t("awb.phone")}: {w.contact_phone}</p>}
                    {w.contact_email && <p>{t("awb.email")}: {w.contact_email}</p>}
                    {w.fish_population && <p>{t("awb.population")}: {w.fish_population}</p>}
                    {w.usage_conditions && <p>{t("awb.conditions")}: {w.usage_conditions}</p>}
                    <div className="flex gap-3 text-xs text-slate-400">
                      {w.max_depth != null && <span>{t("awb.depth")}: {w.max_depth}м</span>}
                      {w.capacity && <span>{t("awb.capacity")}: {w.capacity}</span>}
                    </div>
                  </div>
                  {billingReady && (
                    <CommissionField value={pct[w.id] ?? "6"} onChange={(v) => setPct((m) => ({ ...m, [w.id]: v }))} />
                  )}
                  <div className="flex gap-2 mt-3">
                    <Button onClick={() => setStatus(w, "approved")} size="sm" className="bg-emerald-600 hover:bg-emerald-700 min-h-[40px]">
                      <Check className="w-4 h-4 mr-1" /> {t("awb.approve")}
                    </Button>
                    <Button onClick={() => setStatus(w, "rejected")} variant="outline" size="sm" className="min-h-[40px]">
                      <X className="w-4 h-4 mr-1" /> {t("awb.reject")}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          {others.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wide">{t("awb.resolved")} ({others.length})</h2>
              {others.map((w) => (
                <div key={w.id} className="rounded-xl bg-white border border-slate-100 dark:bg-card dark:border-border p-3">
                  <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-sm text-slate-800 dark:text-foreground">{w.name}</p>
                    <p className="text-xs text-slate-400">{w.location}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                    w.status === "approved"
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                      : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                  }`}>
                    {w.status === "approved" ? t("awb.statusApproved") : t("awb.statusRejected")}
                  </span>
                  </div>
                  {billingReady && w.status === "approved" && (
                    <CommissionField value={pct[w.id] ?? "6"} onChange={(v) => setPct((m) => ({ ...m, [w.id]: v }))} onSave={() => savePercent(w)} saving={pctBusy === w.id} />
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}