import { DEFAULT_BANNER_BG, textColorForBg } from "@/lib/bannerColor";

// v4.025 — one merchant's banner exactly as visitors see it. Used by the live
// carousel (AdBannerItem.jsx) and by the live preview inside every merchant
// form (so the admin / merchant sees the real banner while editing).
export const MERCHANT_LOGO_SIZE_CLASSES = {
  "16x16": "w-16 h-16",
  "32x16": "w-32 h-16",
  "48x16": "w-48 h-16",
  auto: "max-h-16 max-w-[12rem]",
};

export default function MerchantBanner({ name, description, logoUrl, logoSize, bg, className = "" }) {
  const background = bg || DEFAULT_BANNER_BG;
  const color = textColorForBg(background);
  return (
    <div
      className={`rounded-md px-2 py-0.5 ${className}`}
      style={{ background, color }}
    >
      <div className="flex items-center gap-3 w-full">
        {logoUrl && (
          <div className={`${MERCHANT_LOGO_SIZE_CLASSES[logoSize] || MERCHANT_LOGO_SIZE_CLASSES.auto} rounded-lg shrink-0 flex items-center justify-center`}>
            <img src={logoUrl} alt={name || ""} className={`${logoSize === "auto" || !MERCHANT_LOGO_SIZE_CLASSES[logoSize] ? "max-h-16 max-w-[12rem] w-auto h-auto" : "w-full h-full"} object-contain`} />
          </div>
        )}
        <div className="flex-1 min-w-0 text-center">
          <p className="text-sm font-bold line-clamp-2 break-words">{name || "—"}</p>
          {description ? <p className="text-[11px] opacity-90 truncate">{description}</p> : null}
        </div>
      </div>
    </div>
  );
}
