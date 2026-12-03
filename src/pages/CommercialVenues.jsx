import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Store, MapPin, Phone, Mail, Globe, PlusCircle, Clock, ArrowLeft, Pencil, Briefcase, Image as ImageIcon } from "lucide-react";
import { isAdvertiser } from "@/lib/merchantKinds";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { useAuth } from "@/lib/AuthContext";
import { hasRole } from "@/lib/roles";
import MerchantBanner from "@/components/MerchantBanner";
import { MerchantSearchInput, MerchantRow, matchesSearch } from "@/components/MerchantList";
import { useBannerPreview } from "@/lib/bannerPreview";
// v3.61 — Country filter dropdown for this public browse list, grouped by
// the same 17 supported-language groups WaterBodyEditDialog.jsx's country
// picker already uses (src/lib/countries.js). See venues.country's own
// migration comment (server/schema/schema.sql) for why this field didn't
// exist on Venue before this version.
import { COUNTRY_GROUPS, COUNTRY_NAME_BY_CODE } from "@/lib/countries";

/**
 * CommercialVenues — public "Търговски обекти" browse page (v2.71).
 * Analogous to WaterBodies.jsx: anyone (not just admins/owners) can see the
 * list of active venues here and reach out to them (phone/email/website) —
 * this is deliberately separate from TraderVenues.jsx, which is the
 * water_owner/admin's own management screen (brochure QR + bonus ad-time
 * config) under Търговци. Same relationship as /water-bodies (public) vs
 * /water-body-management (owner admin).
 */
// v5.004 — merchantKind "advertiser": the same public page for the advertisers ("Рекламодатели");
// (also: the ImageIcon used below for a venue without a logo was never imported)
export default function CommercialVenues({ merchantKind = "venue" }) {
  const { toast } = useToast();
  const { t } = useLanguage();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const adv = merchantKind === "advertiser";
  const HeaderIcon = adv ? Briefcase : Store;
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(searchParams.get("open") || "");
  const [venues, setVenues] = useState([]);
  const [loading, setLoading] = useState(true);
  // v3.61 — "" = all countries (no filtering). Client-side only, same as
  // the rest of this page's filtering (is_active/status, done in load()
  // below) — the venue list here is small enough not to need a server round
  // trip per filter change.
  const [countryFilter, setCountryFilter] = useState("");

  const load = useCallback(async () => {
    try {
      const all = await base44.entities.Venue.list();
      // v2.77 — venues now go through the same admin-approval workflow as
      // water bodies (status undefined on an old row, from before this
      // column existed, is treated as approved — see the v2.77 migration's
      // DEFAULT 'approved', which backfills exactly that for existing rows).
      setVenues((all || []).filter((v) => v.is_active !== false && v.status !== "pending" && v.status !== "rejected" && isAdvertiser(v) === adv));
    } catch (e) {
      toast({ title: t("cv.errorLoading"), description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast, t, adv]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredVenues = useMemo(
    () => (countryFilter ? venues.filter((v) => v.country === countryFilter) : venues).filter((v) => matchesSearch(v, search, ["address"])),
    [venues, countryFilter, search]
  );
  const selected = venues.find((v) => v.id === selectedId) || null;
  // v4.027 — the selected merchant's banner replaces the normal top banner.
  useBannerPreview("venue", selected);
  const canEdit = (v) => !!user && (hasRole(user, "admin") || v.created_by_id === user.id);

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HeaderIcon className="w-6 h-6 text-cyan-600" />
          <h1 className="text-xl font-bold text-slate-800 dark:text-foreground">{adv ? t("nav.advertisers") : t("cv.title")}</h1>
        </div>
        <Link
          to={`/merchant-request?type=${adv ? "advertiser" : "venue"}`}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 text-white text-sm font-medium hover:bg-cyan-700 min-h-[44px]"
        >
          <PlusCircle className="w-4 h-4" /> {t("cv.register")}
        </Link>
      </div>

      {adv && !selected && <p className="text-sm text-slate-500 dark:text-muted-foreground">{t("adv.about")}</p>}

      {!loading && venues.length > 0 && !selected && <MerchantSearchInput value={search} onChange={setSearch} />}

      {!loading && venues.length > 0 && !selected && (
        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-muted-foreground">
            <Globe className="w-3.5 h-3.5" /> {t("wbd.country")}
          </label>
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm dark:bg-card dark:text-foreground"
          >
            <option value="">{t("common.allCountries")}</option>
            {COUNTRY_GROUPS.map((group) => (
              <optgroup key={group.language} label={group.label}>
                {group.countries.map((c) => (
                  <option key={c.code} value={c.code}>{c.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-slate-200 border-t-cyan-600 rounded-full animate-spin" />
        </div>
      ) : filteredVenues.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <HeaderIcon className="w-12 h-12 text-slate-200 mb-3" />
          <p className="text-slate-400 text-sm">{search ? t("mbe.noResults") : adv ? t("adv.none") : t("cv.noVenues")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {!selected && filteredVenues.map((v) => (
            <MerchantRow
              key={v.id}
              name={v.name}
              logoUrl={v.logo_url}
              subtitle={[v.address, v.country ? COUNTRY_NAME_BY_CODE[v.country] : null].filter(Boolean).join(", ")}
              onClick={() => setSelectedId(v.id)}
            />
          ))}
          {selected && (
            <>
              <button type="button" onClick={() => setSelectedId("")} className="inline-flex items-center gap-1 text-sm text-cyan-600 hover:underline">
                <ArrowLeft className="w-4 h-4" /> {t("common.back")}
              </button>
              <MerchantBanner
                name={selected.name}
                description={selected.ad_description}
                logoUrl={selected.logo_url}
                logoSize={selected.logo_size || "auto"}
                bg={selected.banner_bg}
              />
              {canEdit(selected) && (
                <Link
                  to={`/${adv ? "trader-advertisers" : "trader-venues"}?open=${selected.id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-input text-sm font-medium hover:bg-slate-50 min-h-[40px]"
                >
                  <Pencil className="w-4 h-4" /> {t("common.edit")}
                </Link>
              )}
            </>
          )}
          {(selected ? [selected] : []).map((v) => (
            <div
              key={v.id}
              className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                {v.logo_url ? (
                  <div className="w-12 h-12 rounded-xl bg-white dark:bg-card border border-slate-100 dark:border-border flex items-center justify-center overflow-hidden flex-shrink-0">
                    <img src={v.logo_url} alt={v.name} className="w-full h-full object-contain p-1" />
                  </div>
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-slate-50 dark:bg-accent flex items-center justify-center flex-shrink-0">
                    <ImageIcon className="w-5 h-5 text-slate-300" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="font-bold text-slate-800 dark:text-foreground truncate">{v.name}</h2>
                  {(v.address || v.country) && (
                    <div className="flex items-center gap-1 text-xs text-slate-400 mt-1">
                      <MapPin className="w-3 h-3 flex-shrink-0" />
                      <span className="truncate">
                        {[v.address, v.country ? COUNTRY_NAME_BY_CODE[v.country] : null].filter(Boolean).join(", ")}
                      </span>
                    </div>
                  )}
                  {v.working_hours && (
                    <div className="flex items-center gap-1 text-xs text-slate-400 mt-1">
                      <Clock className="w-3 h-3 flex-shrink-0" /> <span className="truncate">{v.working_hours}</span>
                    </div>
                  )}
                </div>
              </div>

              {(v.contact_phone || v.contact_email || v.website) && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {v.contact_phone && (
                    <a
                      href={`tel:${v.contact_phone}`}
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-accent text-slate-600 dark:text-muted-foreground hover:bg-slate-100 min-h-[36px]"
                    >
                      <Phone className="w-3.5 h-3.5" /> {v.contact_phone}
                    </a>
                  )}
                  {v.contact_email && (
                    <a
                      href={`mailto:${v.contact_email}`}
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-accent text-slate-600 dark:text-muted-foreground hover:bg-slate-100 min-h-[36px]"
                    >
                      <Mail className="w-3.5 h-3.5" /> {t("cv.email")}
                    </a>
                  )}
                  {v.website && (
                    <a
                      href={/^https?:\/\//i.test(v.website) ? v.website : `https://${v.website}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl bg-cyan-50 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-400 hover:bg-cyan-100 min-h-[36px]"
                    >
                      <Globe className="w-3.5 h-3.5" /> {t("cv.visitWebsite")}
                    </a>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
