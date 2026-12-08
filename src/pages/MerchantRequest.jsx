import React, { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";
import { Waves, Store, MapPin, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import MerchantBannerEditor from "@/components/MerchantBannerEditor";
import MerchantTermsConsent from "@/components/MerchantTermsConsent";
import PageSaveBar from "@/components/PageSaveBar";
import { getCurrentLocation } from "@/lib/geolocation";
import { useLanguage } from "@/lib/i18n";
import { hasRole } from "@/lib/roles";
// v3.61 — same country list WaterBodyEditDialog.jsx already uses for water
// bodies (grouped by language, src/lib/countries.js), now also offered here
// at REGISTRATION time for both types, so a new merchant/water body can be
// filtered by country (CommercialVenues.jsx/WaterBodies.jsx) as soon as it's
// approved, without waiting for a separate admin edit to set it. Optional
// for both — unlike WaterBodyEditDialog's own required picker (an existing,
// pre-v3.61 UI decision this change doesn't touch).
import { COUNTRY_GROUPS } from "@/lib/countries";

// v2.77 — replaces the old water-body-only WaterBodyRequest.jsx. Any
// registered user can submit either object type here; nothing requires
// already holding the "Търговец" (water_owner) role first — that role is
// still granted automatically, the same way as before, the moment an admin
// approves this user's first water body or venue (see AdminTraders.jsx).
// Both branches submit with status: "pending" and go into that same shared
// approval queue.
export default function MerchantRequest() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  // v5.004 — a third kind: "advertiser" (a company/person outside fishing that wants to advertise
  // in the app); it is stored as a Venue with merchant_kind = "advertiser"
  const [type, setType] = useState(["venue", "advertiser"].includes(searchParams.get("type")) ? searchParams.get("type") : "water_body");
  // v4.031 — "Регистрация" from the Търговци menu (and its Админ. Водоеми /
  // Админ. Търговски обекти submenus): an ADMINISTRATOR registers a merchant
  // directly, without the approval step — it is stored as approved and opens
  // right away in its management page. v4.032 — nobody else can do that: for
  // every other user group the registration is an ordinary request waiting for
  // an admin (the server also forces status "pending" for non-admins, see
  // server/routes/entities.ts). With a `type` in the link the category is
  // fixed, otherwise the toggle stays.
  const isAdmin = hasRole(user, "admin");
  const auto = searchParams.get("auto") === "1" && isAdmin;
  const typeLocked = auto && ["venue", "water_body", "advertiser"].includes(searchParams.get("type"));
  const [submitting, setSubmitting] = useState(false);
  // v6.079 — terms for merchants (section 16): required for everybody except an administrator who registers a merchant (auto)
  const [termsAck, setTermsAck] = useState(false);
  const [locating, setLocating] = useState(false);

  const [wbForm, setWbForm] = useState({
    name: "",
    owner_name: user?.full_name || "",
    contact_phone: "",
    contact_email: user?.email || "",
    location: "",
    country: "",
    latitude: "",
    longitude: "",
    usage_conditions: "",
    fish_population: "",
    max_depth: "",
    capacity: "",
    fee_per_person: "",
    logo_url: "",
    logo_size: "auto",
    ad_description: "",
    ad_link: "",
    banner_bg: "",
  });
  // v3.44 — ad_description/ad_link: shown only if/when an admin later
  // attaches this venue to a "Реклами на партньори" banner (see
  // CustomAds.jsx's "Търговци в банера" section) — the venue's own `name`
  // above already serves as that banner's title, so only these two are new.
  const [venueForm, setVenueForm] = useState({
    name: "", address: "", contact_phone: "", contact_email: user?.email || "", website: "", logo_url: "", logo_size: "auto",
    country: "", ad_description: "", ad_link: "", banner_bg: "",
  });

  const setWb = (key) => (e) => setWbForm((f) => ({ ...f, [key]: e.target.value }));
  const setVenue = (key) => (e) => setVenueForm((f) => ({ ...f, [key]: e.target.value }));

  async function captureLocation() {
    setLocating(true);
    try {
      const loc = await getCurrentLocation("bg");
      setWbForm((f) => ({
        ...f,
        latitude: loc.latitude ? String(loc.latitude) : f.latitude,
        longitude: loc.longitude ? String(loc.longitude) : f.longitude,
        location: loc.name || f.location,
      }));
      toast({ title: t("wbr.locationCaptured") });
    } catch (e) {
      toast({ title: t("wbr.locationError"), description: e.message, variant: "destructive" });
    } finally {
      setLocating(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!auto && !termsAck) {
      toast({ title: t("merch.consentRequired"), variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      let created;
      const status = auto ? "approved" : "pending";
      if (type === "water_body") {
        created = await base44.entities.WaterBody.create({
          ...wbForm,
          country: wbForm.country || null,
          max_depth: wbForm.max_depth ? Number(wbForm.max_depth) : null,
          capacity: wbForm.capacity || null,
          fee_per_person: wbForm.fee_per_person ? Number(wbForm.fee_per_person) : 0,
          latitude: wbForm.latitude ? Number(wbForm.latitude) : null,
          longitude: wbForm.longitude ? Number(wbForm.longitude) : null,
          status,
        });
      } else {
        created = await base44.entities.Venue.create({
          ...venueForm,
          country: venueForm.country || null,
          ...(type === "advertiser" ? { merchant_kind: "advertiser" } : {}),
          status,
          is_active: true,
        });
      }
      if (auto) {
        toast({ title: t("mr.registered") });
        const page = type === "water_body" ? "/water-body-management" : type === "advertiser" ? "/trader-advertisers" : "/trader-venues";
        navigate(created?.id ? `${page}?open=${created.id}` : page);
        return;
      }
      toast({ title: t("wbr.requestSent"), description: t("wbr.requestSentDesc") });
      navigate(type === "water_body" ? "/water-bodies" : type === "advertiser" ? "/advertisers" : "/commercial-venues");
    } catch (err) {
      toast({ title: t("wbr.sendError"), description: err.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <PageSaveBar
        icon={Waves}
        title={t("mr.title")}
        formId={type === "water_body" ? "merchant-request-wb" : "merchant-request-venue"}
        saving={submitting}
        saveLabel={auto ? t("mr.register") : t("wbr.submit")}
        onCancel={auto ? () => navigate(-1) : undefined}
      />
      {!auto && <p className="text-sm text-slate-500 dark:text-muted-foreground">{t("mr.description")}</p>}

      {!typeLocked && (
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setType("water_body")}
          className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-medium min-h-[48px] transition-colors ${
            type === "water_body" ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground"
          }`}
        >
          <Waves className="w-4 h-4" /> {t("mr.typeWaterBody")}
        </button>
        <button
          type="button"
          onClick={() => setType("venue")}
          className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-medium min-h-[48px] transition-colors ${
            type === "venue" ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground"
          }`}
        >
          <Store className="w-4 h-4" /> {t("mr.typeVenue")}
        </button>
        <button
          type="button"
          onClick={() => setType("advertiser")}
          className={`flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-medium min-h-[48px] transition-colors ${
            type === "advertiser" ? "bg-cyan-600 text-white" : "bg-slate-100 text-slate-500 dark:bg-accent dark:text-muted-foreground"
          }`}
        >
          <Briefcase className="w-4 h-4" /> {t("mr.typeAdvertiser")}
        </button>
      </div>
      )}
      {type === "advertiser" && <p className="text-sm text-slate-500 dark:text-muted-foreground">{t("adv.about")}</p>}

      {type === "water_body" ? (
        <form id="merchant-request-wb" onSubmit={handleSubmit} className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-5 shadow-sm space-y-4">
          <div className="space-y-1.5">
            <Label>{t("wbr.name")} *</Label>
            <Input value={wbForm.name} onChange={setWb("name")} required className="min-h-[44px]" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t("wbr.ownerName")}</Label>
              <Input value={wbForm.owner_name} onChange={setWb("owner_name")} className="min-h-[44px]" />
            </div>
            <div className="space-y-1.5">
              <Label>{t("wbr.phone")} *</Label>
              <Input value={wbForm.contact_phone} onChange={setWb("contact_phone")} required className="min-h-[44px]" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t("wbr.email")}</Label>
            <Input type="email" value={wbForm.contact_email} onChange={setWb("contact_email")} className="min-h-[44px]" />
          </div>

          <div className="space-y-1.5">
            <Label>{t("wbr.address")} *</Label>
            <Input value={wbForm.location} onChange={setWb("location")} required className="min-h-[44px]" />
          </div>

          <div className="space-y-1.5">
            <Label>{t("wbd.country")}</Label>
            <select
              value={wbForm.country}
              onChange={setWb("country")}
              className="flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-card dark:text-foreground"
            >
              <option value="">{t("wbd.select")}</option>
              {COUNTRY_GROUPS.map((group) => (
                <optgroup key={group.language} label={group.label}>
                  {group.countries.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t("wbr.latitude")}</Label>
              <Input type="number" step="any" value={wbForm.latitude} onChange={setWb("latitude")} className="min-h-[44px]" />
            </div>
            <div className="space-y-1.5">
              <Label>{t("wbr.longitude")}</Label>
              <Input type="number" step="any" value={wbForm.longitude} onChange={setWb("longitude")} className="min-h-[44px]" />
            </div>
          </div>
          <Button type="button" variant="outline" onClick={captureLocation} disabled={locating} className="w-full min-h-[44px]">
            <MapPin className="w-4 h-4 mr-1" /> {locating ? t("wbr.locating") : t("wbr.captureLocation")}
          </Button>

          <div className="space-y-1.5">
            <Label>{t("wbr.conditions")} *</Label>
            <Textarea value={wbForm.usage_conditions} onChange={setWb("usage_conditions")} required rows={3} />
          </div>

          <div className="space-y-1.5">
            <Label>{t("wbr.fishPopulation")} *</Label>
            <Textarea
              value={wbForm.fish_population}
              onChange={setWb("fish_population")}
              required
              rows={3}
              placeholder={t("wbr.fishPopulationPlaceholder")}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t("wbr.maxDepth")}</Label>
              <Input type="number" step="any" value={wbForm.max_depth} onChange={setWb("max_depth")} className="min-h-[44px]" />
            </div>
            <div className="space-y-1.5">
              <Label>{t("wbr.capacity")}</Label>
              <Input value={wbForm.capacity} onChange={setWb("capacity")} placeholder={t("wbr.capacityPlaceholder")} className="min-h-[44px]" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t("wbr.feePerPerson")}</Label>
            <Input type="number" step="any" value={wbForm.fee_per_person} onChange={setWb("fee_per_person")} placeholder={t("wbr.feePlaceholder")} className="min-h-[44px]" />
          </div>

          <MerchantBannerEditor
            value={{ ...wbForm, name: wbForm.name }}
            onChange={(patch) => setWbForm((f) => ({ ...f, ...patch }))}
            isAdmin={auto}
          />

          {!auto && <MerchantTermsConsent checked={termsAck} onChange={setTermsAck} />}

        </form>
      ) : (
        <form id="merchant-request-venue" onSubmit={handleSubmit} className="rounded-2xl bg-white border border-slate-100 dark:bg-card dark:border-border p-5 shadow-sm space-y-4">
          <div className="space-y-1.5">
            <Label>{t("tv.name")} *</Label>
            <Input value={venueForm.name} onChange={setVenue("name")} required className="min-h-[44px]" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("tv.address")}</Label>
            <Input value={venueForm.address} onChange={setVenue("address")} className="min-h-[44px]" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("wbd.country")}</Label>
            <select
              value={venueForm.country}
              onChange={setVenue("country")}
              className="flex h-11 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-card dark:text-foreground"
            >
              <option value="">{t("wbd.select")}</option>
              {COUNTRY_GROUPS.map((group) => (
                <optgroup key={group.language} label={group.label}>
                  {group.countries.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("tv.phone")}</Label>
            <Input type="tel" value={venueForm.contact_phone} onChange={setVenue("contact_phone")} className="min-h-[44px]" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("tv.email")}</Label>
            <Input type="email" value={venueForm.contact_email} onChange={setVenue("contact_email")} className="min-h-[44px]" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("tv.website")}</Label>
            <Input value={venueForm.website} onChange={setVenue("website")} placeholder="https://" className="min-h-[44px]" />
          </div>
          <MerchantBannerEditor
            value={{ ...venueForm, name: venueForm.name }}
            onChange={(patch) => setVenueForm((f) => ({ ...f, ...patch }))}
            isAdmin={auto}
          />

          {!auto && <MerchantTermsConsent checked={termsAck} onChange={setTermsAck} />}

        </form>
      )}
    </div>
  );
}
