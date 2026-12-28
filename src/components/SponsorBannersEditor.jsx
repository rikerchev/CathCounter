import React from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import MerchantBannerEditor from "@/components/MerchantBannerEditor";
import { useLanguage } from "@/lib/i18n";
import { SPONSOR_MAX, SPONSOR_SECONDS_MAX, SPONSOR_SECONDS_MIN, emptySponsor } from "@/lib/sponsorBanners";

// v7.048 — the form of the sponsor banners of a league / a competition: one banner per sponsor (name, logo, text, link; the
// background is taken from the logo), the order, and — when there are several — the seconds after which the banners change.
// `value` = { seconds, items } where the items may still be empty (a new row); the page cleans them with parseSponsors() on save.
export default function SponsorBannersEditor({ value, onChange, testid = "sponsor-editor" }) {
  const { t } = useLanguage();
  const items = value.items;
  const setItems = (next) => onChange({ ...value, items: next });
  const patch = (i, p) => setItems(items.map((it, j) => (j === i ? { ...it, ...p } : it)));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
  };
  return (
    <div className="space-y-3" data-testid={testid}>
      <div>
        <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{t("sp.title")}</p>
        <p className="text-[11px] text-slate-400">{t("sp.hint")}</p>
      </div>
      {items.map((it, i) => (
        <div key={i} className="rounded-xl border border-slate-200 dark:border-border p-3 space-y-3" data-testid="sponsor-item">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-700 dark:text-foreground">{t("sp.item")} {i + 1}</p>
            <div className="flex items-center gap-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t("sp.up")}><ArrowUp className="w-4 h-4" /></Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t("sp.down")}><ArrowDown className="w-4 h-4" /></Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={t("sp.remove")} data-testid="sponsor-remove"><X className="w-4 h-4" /></Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-slate-500">{t("sp.name")}</label>
            <Input value={it.name} onChange={(e) => patch(i, { name: e.target.value })} maxLength={80} className="min-h-[44px]" data-testid="sponsor-name" />
          </div>
          <MerchantBannerEditor
            value={{ name: it.name, logo_url: it.logo_url, logo_size: it.logo_size, ad_description: it.description, ad_link: it.link, banner_bg: it.bg }}
            onChange={(p) => patch(i, {
              ...("logo_url" in p ? { logo_url: p.logo_url } : {}),
              ...("logo_size" in p ? { logo_size: p.logo_size } : {}),
              ...("ad_description" in p ? { description: p.ad_description } : {}),
              ...("ad_link" in p ? { link: p.ad_link } : {}),
              ...("banner_bg" in p ? { bg: p.banner_bg } : {}),
            })}
          />
        </div>
      ))}
      {items.length < SPONSOR_MAX ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setItems([...items, emptySponsor()])} className="min-h-[40px]" data-testid="sponsor-add">
          <Plus className="w-4 h-4 mr-1" /> {t("sp.add")}
        </Button>
      ) : (
        <p className="text-[11px] text-slate-400">{t("sp.max").replace("{n}", String(SPONSOR_MAX))}</p>
      )}
      {items.length > 1 && (
        <div className="space-y-1" data-testid="sponsor-seconds-row">
          <label className="text-xs text-slate-500">{t("sp.seconds")}</label>
          <Input type="number" min={SPONSOR_SECONDS_MIN} max={SPONSOR_SECONDS_MAX} value={value.seconds} onChange={(e) => onChange({ ...value, seconds: e.target.value })} className="min-h-[44px] max-w-[8rem]" data-testid="sponsor-seconds" />
        </div>
      )}
    </div>
  );
}
