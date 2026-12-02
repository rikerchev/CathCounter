import { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { useLanguage } from "@/lib/i18n";
import { Upload, X, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import MerchantBanner from "@/components/MerchantBanner";
import { detectLogoBackgroundFromFile, detectLogoBackground, normalizeBannerBg, DEFAULT_BANNER_BG } from "@/lib/bannerColor";

// v4.025 — the banner part of every merchant form (request, venue edit, water
// body edit): logo, description, link, logo size and banner background, with a
// LIVE preview of the real banner on top. A merchant (non-admin) only uploads
// the logo — size and background are automatic; an admin can change both.
//
// `value` = { name, logo_url, logo_size, ad_description, ad_link, banner_bg }
// `onChange(patch)` receives only the changed fields.
export default function MerchantBannerEditor({ value, onChange, isAdmin = false }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [uploading, setUploading] = useState(false);

  const LOGO_SIZES = [
    { value: "16x16", label: "16×16" },
    { value: "32x16", label: "32×16" },
    { value: "48x16", label: "48×16" },
    { value: "auto", label: t("adv.sizeAuto") },
  ];

  async function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const [{ file_url }, detected] = await Promise.all([
        base44.integrations.Core.UploadFile({ file }),
        detectLogoBackgroundFromFile(file),
      ]);
      onChange({ logo_url: file_url, banner_bg: detected || "", ...(isAdmin ? {} : { logo_size: "auto" }) });
      toast({ title: t("adv.logoUploaded") });
    } catch (err) {
      toast({ title: t("adv.uploadError"), description: err.message });
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function redetect() {
    if (!value.logo_url) return;
    const detected = await detectLogoBackground(value.logo_url);
    onChange({ banner_bg: detected || "" });
  }

  const bg = value.banner_bg || DEFAULT_BANNER_BG;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>{t("mbe.preview")}</Label>
        <MerchantBanner
          name={value.name}
          description={value.ad_description}
          logoUrl={value.logo_url}
          logoSize={value.logo_size || "auto"}
          bg={value.banner_bg}
        />
      </div>

      <div className="space-y-1.5">
        <Label>{t("tv.logo")}</Label>
        <div className="flex items-center gap-3">
          <label className="flex-1 cursor-pointer">
            <span className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full rounded-md border border-input bg-transparent text-sm font-medium hover:bg-accent hover:text-accent-foreground transition-colors">
              {uploading ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> {t("adv.uploading")}</>
              ) : (
                <><Upload className="w-4 h-4" /> {value.logo_url ? t("ca.changeLogo") : t("adv.uploadLogo")}</>
              )}
            </span>
            <input type="file" accept="image/*" className="hidden" disabled={uploading} onChange={handleFile} />
          </label>
          {value.logo_url && (
            <button
              type="button"
              onClick={() => onChange({ logo_url: "", banner_bg: "" })}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-accent"
              title={t("ca.removeLogo")}
            >
              <X className="w-4 h-4 text-slate-500" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>{t("mr.adDescription")}</Label>
        <Textarea
          value={value.ad_description || ""}
          onChange={(e) => onChange({ ad_description: e.target.value })}
          rows={2}
          placeholder={t("mr.adDescriptionPlaceholder")}
        />
      </div>

      <div className="space-y-1.5">
        <Label>{t("mr.adLink")}</Label>
        <Input
          value={value.ad_link || ""}
          onChange={(e) => onChange({ ad_link: e.target.value })}
          placeholder={t("ca.linkPlaceholder")}
          className="min-h-[44px]"
        />
      </div>

      {isAdmin && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>{t("adv.logoSize")}</Label>
            <Select value={value.logo_size || "auto"} onValueChange={(v) => onChange({ logo_size: v })}>
              <SelectTrigger className="min-h-[44px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {LOGO_SIZES.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("mbe.bg")}</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={normalizeBannerBg(bg)}
                onChange={(e) => onChange({ banner_bg: e.target.value })}
                className="h-11 w-12 rounded-md border border-input bg-transparent p-1 cursor-pointer"
              />
              <button
                type="button"
                onClick={redetect}
                disabled={!value.logo_url}
                className="flex-1 min-h-[44px] rounded-md border border-input text-xs font-medium hover:bg-accent disabled:opacity-50"
              >
                {t("mbe.bgAuto")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
