import React, { useState, useEffect, useMemo, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Plus, Trash2, Pencil, X, Loader2, ArrowUp, ArrowDown, Zap, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/AuthContext";
import { hasRole } from "@/lib/roles";
import { COUNTRY_GROUPS } from "@/lib/countries";
import MerchantBanner from "@/components/MerchantBanner";
import PageSaveBar from "@/components/PageSaveBar";
import { merchantSnapshot, MERCHANT_ENTITY } from "@/lib/merchantBanner";
import { rotationUiToSeconds, findSlotForPosition, setLastAdSyncAt } from "@/lib/adCache";
import { dbPlacementFor } from "@/lib/adPlacements";

// v4.025 — "Собствени реклами", redesigned: an ad is only a TITLE. The banners
// themselves are the merchants attached to it (logo, name, link, description and
// background come from the merchant's own data). Each title says for which
// language, in which countries using it, and in which menus its banners show.

const PLACEMENT_KEYS = {
  all: "nav.allPages",
  home: "nav.home",
  session: "nav.activeSession",
  log_catch: "nav.logCatch",
  history: "nav.catchHistory",
  sessions: "nav.sessions",
  statistics: "nav.statistics",
  locations: "nav.locations",
  personal_best: "nav.personalBest",
  bait_inventory: "nav.tackleInventory",
  water_bodies: "nav.waterBodies",
  competitions: "nav.competitions",
  leagues: "nav.leagues", // v7.047 — banners for "CatchCount League" (the page in the menu and the public page of a league)
  sector_reservations: "nav.sectorReservations",
  advertise: "nav.advertise",
  profile: "nav.profile",
};

const UNIT_OPTIONS = [
  { value: "seconds", label: "сек" },
  { value: "minutes", label: "мин" },
  { value: "hours", label: "ч" },
];

function secondsToUi(seconds) {
  const n = Number(seconds);
  if (!n || n <= 0) return { value: "10", unit: "seconds" };
  if (n % 3600 === 0) return { value: String(n / 3600), unit: "hours" };
  if (n % 60 === 0) return { value: String(n / 60), unit: "minutes" };
  return { value: String(n), unit: "seconds" };
}

function formatRemaining(hours) {
  const h = Number(hours);
  if (!h || h <= 0) return "";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} мин`;
  if (h < 48) return `${Math.round(h)} ч`;
  return `${Math.round(h / 24)} дни`;
}

const emptyForm = {
  title: "",
  language: "all", // "all" or a language code from COUNTRY_GROUPS
  countries: [], // codes (only meaningful when language !== "all")
  placements: [],
  merchants: [], // [{type,id,name,logo_url,logo_size,description,link,bg,forced,duration_value,duration_unit}]
  is_active: true,
};

function groupFor(language) {
  return COUNTRY_GROUPS.find((g) => g.language === language) || null;
}

export default function CustomAdsManager() {
  const { toast } = useToast();
  const { t } = useLanguage();
  const { user } = useAuth();
  const isAdmin = hasRole(user, "admin");

  const [ads, setAds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [merchantPool, setMerchantPool] = useState([]); // approved venues + water bodies
  const [eligibility, setEligibility] = useState({});
  const [addKey, setAddKey] = useState("");

  const placementLabel = (key) => (PLACEMENT_KEYS[key] ? t(PLACEMENT_KEYS[key]) : key);

  useEffect(() => {
    if (!isAdmin) return;
    loadAds();
    Promise.all([base44.entities.WaterBody.list(), base44.entities.Venue.list()])
      .then(([wbList, venueList]) => {
        setMerchantPool([
          ...(wbList || []).filter((w) => w.status === "approved").map((w) => ({ ...w, _type: "water_body" })),
          ...(venueList || []).filter((v) => v.status === "approved").map((v) => ({ ...v, _type: "venue" })),
        ]);
      })
      .catch(() => setMerchantPool([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  async function loadAds() {
    try {
      const data = await base44.entities.CustomAd.list("sort_order");
      setAds(data || []);
    } catch (e) {
      toast({ title: "Грешка при зареждане", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  // Remaining QR-bonus time of the attached (non-forced) merchants.
  const eligibilityKeys = (form.merchants || []).filter((m) => !m.forced).map((m) => `${m.type}:${m.id}:${Math.max(1, Math.round(Number(m.bonus_days)) || 3)}`);
  const eligibilitySig = eligibilityKeys.join(",");
  useEffect(() => {
    if (!isAdmin || !formOpen || eligibilityKeys.length === 0) {
      setEligibility({});
      return undefined;
    }
    let cancelled = false;
    base44.merchantReferrals
      .eligibilityRemaining(eligibilityKeys.map((k) => {
        const [type, id, bonus_days] = k.split(":");
        return { type, id, bonus_days: Number(bonus_days) };
      }))
      .then((data) => { if (!cancelled) setEligibility(data || {}); })
      .catch(() => { if (!cancelled) setEligibility({}); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, formOpen, eligibilitySig]);

  const poolByKey = useMemo(() => {
    const map = {};
    for (const m of merchantPool) map[`${m._type}:${m.id}`] = m;
    return map;
  }, [merchantPool]);

  // A merchant may have changed its own logo / description / link / background
  // (e.g. the merchant edited it) — bring every attached snapshot up to date
  // once, when the page opens.
  const syncedRef = useRef(false);
  useEffect(() => {
    if (syncedRef.current || loading || merchantPool.length === 0 || ads.length === 0) return;
    syncedRef.current = true;
    (async () => {
      let changed = false;
      for (const ad of ads) {
        if (ad.ad_version !== 2 || !ad.merchants) continue;
        let list;
        try { list = JSON.parse(ad.merchants); } catch { continue; }
        if (!Array.isArray(list)) continue;
        let dirty = false;
        const next = list.map((m) => {
          const live = poolByKey[`${m.type}:${m.id}`];
          if (!live) return m;
          const snap = merchantSnapshot(m.type, live);
          const merged = { ...m, name: snap.name, logo_url: snap.logo_url, logo_size: snap.logo_size, description: snap.description, link: snap.link, bg: snap.bg };
          if (JSON.stringify(merged) !== JSON.stringify(m)) dirty = true;
          return merged;
        });
        if (!dirty) continue;
        try {
          await base44.entities.CustomAd.update(ad.id, { merchants: JSON.stringify(next) });
          changed = true;
        } catch {
          // non-fatal
        }
      }
      if (changed) {
        setLastAdSyncAt(0);
        loadAds();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, merchantPool, ads]);

  if (user && !isAdmin) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 text-center">
        <p className="text-slate-400 text-sm">{t("awb.noAccess")}</p>
      </div>
    );
  }

  function resetForm() {
    setForm(emptyForm);
    setEditing(null);
    setFormOpen(false);
    setAddKey("");
  }

  function startNew() {
    setForm(emptyForm);
    setEditing(null);
    setFormOpen(true);
  }

  function startEdit(ad) {
    let list = [];
    try {
      const parsed = ad.merchants ? JSON.parse(ad.merchants) : [];
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
    // Always show the merchant's CURRENT data (logo, name, link, background).
    const merchants = list.map((m) => {
      const live = poolByKey[`${m.type}:${m.id}`];
      const base = live ? merchantSnapshot(m.type, live) : m;
      const ui = secondsToUi(m.duration_seconds);
      return { ...base, forced: m.forced === true, duration_value: ui.value, duration_unit: ui.unit, bonus_days: String(Number(m.bonus_days) > 0 ? m.bonus_days : 3) };
    });
    const langs = (ad.languages || "all") === "all" ? [] : String(ad.languages).split(",").map((x) => x.trim()).filter(Boolean);
    const language = langs[0] || "all";
    const group = groupFor(language);
    const countryCodes =
      (ad.countries || "all") === "all"
        ? (group ? group.countries.map((c) => c.code) : [])
        : String(ad.countries).split(",").map((x) => x.trim()).filter(Boolean);
    const placements = ad.placements
      ? String(ad.placements).split(",").map((x) => x.trim()).filter(Boolean)
      : ad.placement ? [ad.placement] : [];
    setForm({
      title: ad.title || "",
      language,
      countries: countryCodes,
      placements,
      merchants,
      is_active: ad.is_active !== false,
    });
    setEditing(ad.id);
    setFormOpen(true);
    setAddKey("");
  }

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  function setLanguage(language) {
    const group = groupFor(language);
    set({ language, countries: group ? group.countries.map((c) => c.code) : [] });
  }

  function toggleCountry(code) {
    setForm((f) => ({
      ...f,
      countries: f.countries.includes(code) ? f.countries.filter((c) => c !== code) : [...f.countries, code],
    }));
  }

  function togglePlacement(key) {
    setForm((f) => {
      if (key === "all") return { ...f, placements: f.placements.includes("all") ? [] : ["all"] };
      const without = f.placements.filter((p) => p !== "all");
      return {
        ...f,
        placements: without.includes(key) ? without.filter((p) => p !== key) : [...without, key],
      };
    });
  }

  function addMerchant(key) {
    if (!key) return;
    const m = poolByKey[key];
    if (!m) return;
    setForm((f) => ({
      ...f,
      merchants: [...f.merchants, { ...merchantSnapshot(m._type, m), forced: false, duration_value: "10", duration_unit: "seconds", bonus_days: "3" }],
    }));
    setAddKey("");
  }

  function patchMerchant(index, patch) {
    setForm((f) => {
      const arr = [...f.merchants];
      if (!arr[index]) return f;
      arr[index] = { ...arr[index], ...patch };
      return { ...f, merchants: arr };
    });
  }

  function removeMerchant(index) {
    setForm((f) => ({ ...f, merchants: f.merchants.filter((_, i) => i !== index) }));
  }

  function moveMerchant(index, dir) {
    setForm((f) => {
      const arr = [...f.merchants];
      const j = index + dir;
      if (j < 0 || j >= arr.length) return f;
      [arr[index], arr[j]] = [arr[j], arr[index]];
      return { ...f, merchants: arr };
    });
  }

  async function save() {
    const title = form.title.trim();
    if (!title) return toast({ title: "Въведи заглавие" });
    if (form.placements.length === 0) return toast({ title: "Избери поне едно меню" });
    if (form.language !== "all" && form.countries.length === 0) return toast({ title: "Избери поне една държава" });
    setSaving(true);
    try {
      // v7.047 — `placement` (one value, a fixed list in the database) never gets the menus that exist only in `placements`
      const firstValid = dbPlacementFor(form.placements, Object.keys(PLACEMENT_KEYS));
      // Refresh every attached merchant from its live record right before saving.
      const merchants = form.merchants.map((m) => {
        const live = poolByKey[`${m.type}:${m.id}`];
        const base = live ? merchantSnapshot(m.type, live) : m;
        return {
          type: base.type,
          id: base.id,
          name: base.name || "",
          logo_url: base.logo_url || "",
          logo_size: base.logo_size || "auto",
          description: base.description || "",
          link: base.link || "",
          bg: base.bg || "",
          forced: m.forced === true,
          duration_seconds: rotationUiToSeconds(m.duration_value, m.duration_unit),
          bonus_days: Math.max(1, Math.round(Number(m.bonus_days)) || 3),
        };
      });
      const payload = {
        title,
        description: title,
        link: "/",
        placement: firstValid,
        placements: form.placements.join(","),
        languages: form.language === "all" ? "all" : form.language,
        countries: form.language === "all" ? "all" : form.countries.join(","),
        merchants: JSON.stringify(merchants),
        is_active: form.is_active,
        ad_version: 2,
        status: "active",
        banner_position: "top",
        banner_size: "normal",
        // 0 = the title itself is never shown, only the merchants' banners.
        own_content_duration_seconds: 0,
      };
      if (editing) await base44.entities.CustomAd.update(editing, payload);
      else await base44.entities.CustomAd.create({ ...payload, sort_order: ads.length });

      // An AdSense slot on one of the chosen menus must give way to own ads.
      try {
        const slots = await base44.entities.AdSlot.list();
        for (const p of form.placements) {
          const slot = findSlotForPosition(slots, p, "top");
          if (slot && slot.source_type === "adsense") {
            await base44.entities.AdSlot.update(slot.id, { source_type: "custom" });
          }
        }
      } catch {
        // non-fatal
      }
      setLastAdSyncAt(0);
      toast({ title: editing ? "Рекламата е обновена" : "Рекламата е добавена" });
      resetForm();
      await loadAds();
    } catch (e) {
      toast({ title: "Грешка при запис", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    try {
      await base44.entities.CustomAd.delete(id);
      setLastAdSyncAt(0);
      if (editing === id) resetForm();
      await loadAds();
      toast({ title: "Изтрито" });
    } catch (e) {
      toast({ title: "Грешка", description: e.message, variant: "destructive" });
    }
  }

  async function toggleActive(ad, value) {
    try {
      await base44.entities.CustomAd.update(ad.id, { is_active: value });
      setLastAdSyncAt(0);
      await loadAds();
    } catch (e) {
      toast({ title: "Грешка", description: e.message, variant: "destructive" });
    }
  }

  const group = groupFor(form.language);
  const usedKeys = new Set(form.merchants.map((m) => `${m.type}:${m.id}`));
  const available = merchantPool.filter((m) => !usedKeys.has(`${m._type}:${m.id}`));

  function adSummary(ad) {
    const langs = (ad.languages || "all") === "all" ? "всички езици" : String(ad.languages).toUpperCase();
    const countries = (ad.countries || "all") === "all" ? "" : ` · ${ad.countries}`;
    const menus = (ad.placements || ad.placement || "all")
      .split(",")
      .map((p) => placementLabel(p.trim()))
      .join(", ");
    let n = 0;
    try { n = (JSON.parse(ad.merchants || "[]") || []).length; } catch { n = 0; }
    return `${langs}${countries} · ${menus} · ${n} търг.`;
  }

  return (
    <div className="max-w-2xl mx-auto px-3 py-4 space-y-3">
      {formOpen ? (
        <PageSaveBar
          title={editing ? "Редакция на реклама" : "Ново заглавие"}
          onSave={save}
          onCancel={resetForm}
          saving={saving}
        />
      ) : (
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Собствени реклами</h1>
          <Button size="sm" onClick={startNew}>
            <Plus className="w-4 h-4 mr-1" /> Ново заглавие
          </Button>
        </div>
      )}

      {formOpen && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-3">
          <div className="flex items-center gap-2">
            <Input
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="Заглавие"
              className="h-9"
            />
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-xs text-slate-500">Активна</span>
              <Switch checked={form.is_active} onCheckedChange={(v) => set({ is_active: v })} />
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-slate-500">Език и държави</p>
            <Select value={form.language} onValueChange={setLanguage}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Всички езици и държави</SelectItem>
                {COUNTRY_GROUPS.map((g) => (
                  <SelectItem key={g.language} value={g.language}>{g.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {group && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {group.countries.map((c) => {
                  const on = form.countries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleCountry(c.code)}
                      className={`px-2 py-1 rounded-full text-xs border ${on ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300"}`}
                    >
                      {on && <Check className="inline w-3 h-3 mr-0.5" />}{c.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-slate-500">Менюта, в които се показва</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(PLACEMENT_KEYS).map((key) => {
                const on = form.placements.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => togglePlacement(key)}
                    className={`px-2 py-1 rounded-full text-xs border ${on ? "bg-blue-600 border-blue-600 text-white" : "border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300"}`}
                  >
                    {placementLabel(key)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-500">Банери на търговци</p>
            {form.merchants.map((m, idx) => {
              const key = `${m.type}:${m.id}`;
              const rem = eligibility[key];
              return (
                <div key={key} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 space-y-1.5">
                  <MerchantBanner name={m.name} description={m.description} logoUrl={m.logo_url} logoSize={m.logo_size} bg={m.bg} />
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        min="1"
                        value={m.duration_value}
                        onChange={(e) => patchMerchant(idx, { duration_value: e.target.value })}
                        className="h-8 w-16 text-xs"
                      />
                      <Select value={m.duration_unit} onValueChange={(v) => patchMerchant(idx, { duration_unit: v })}>
                        <SelectTrigger className="h-8 w-[70px] text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {UNIT_OPTIONS.map((u) => <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <button
                      type="button"
                      onClick={() => patchMerchant(idx, { forced: !m.forced })}
                      title="Принудително показване"
                      className={`h-8 px-2 rounded-md text-xs border flex items-center gap-1 ${m.forced ? "bg-amber-500 border-amber-500 text-white" : "border-slate-300 dark:border-slate-600 text-slate-500"}`}
                    >
                      <Zap className="w-3.5 h-3.5" /> {m.forced ? "Принудително" : "Автоматично"}
                    </button>
                    {!m.forced && (
                      <label className="flex items-center gap-1 text-xs text-slate-500" title="Колко дни банерът се показва след всяка нова регистрация през QR кода на търговеца">
                        Бонус дни
                        <Input
                          type="number"
                          min="1"
                          max="365"
                          value={m.bonus_days}
                          onChange={(e) => patchMerchant(idx, { bonus_days: e.target.value })}
                          className="h-8 w-16 text-xs"
                        />
                      </label>
                    )}
                    {!m.forced && (
                      <span className="text-xs text-slate-500">
                        {rem ? (rem.eligible ? `остава ${formatRemaining(rem.remainingHours)}` : "неактивен") : ""}
                      </span>
                    )}
                    <div className="ml-auto flex items-center">
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => moveMerchant(idx, -1)} disabled={idx === 0}><ArrowUp className="w-4 h-4" /></Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => moveMerchant(idx, 1)} disabled={idx === form.merchants.length - 1}><ArrowDown className="w-4 h-4" /></Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500" onClick={() => removeMerchant(idx)}><X className="w-4 h-4" /></Button>
                    </div>
                  </div>
                </div>
              );
            })}
            <Select value={addKey} onValueChange={addMerchant}>
              <SelectTrigger className="h-9"><SelectValue placeholder="+ Добави търговец" /></SelectTrigger>
              <SelectContent>
                {available.length === 0 && <div className="px-3 py-2 text-xs text-slate-500">Няма други одобрени търговци</div>}
                {available.map((m) => (
                  <SelectItem key={`${m._type}:${m.id}`} value={`${m._type}:${m.id}`}>
                    {m.name} · {m._type === "venue" ? (m.merchant_kind === "advertiser" ? "Рекламодател" : "Обект") : "Водоем"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

        </div>
      )}

      {loading ? (
        <div className="py-8 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto text-slate-400" /></div>
      ) : ads.length === 0 ? (
        <p className="text-sm text-slate-500 text-center py-6">Още няма реклами.</p>
      ) : (
        <div className="space-y-1.5">
          {ads.map((ad) => {
            const legacy = ad.ad_version !== 2;
            return (
              <div
                key={ad.id}
                className={`flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 ${legacy ? "opacity-60" : ""}`}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {ad.title}{legacy && <span className="ml-2 text-[10px] font-normal text-slate-500">стара</span>}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">{adSummary(ad)}</p>
                </div>
                {!legacy && <Switch checked={ad.is_active !== false} onCheckedChange={(v) => toggleActive(ad, v)} />}
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => startEdit(ad)}><Pencil className="w-4 h-4" /></Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500" onClick={() => remove(ad.id)}><Trash2 className="w-4 h-4" /></Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
