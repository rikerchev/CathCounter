import React, { useEffect, useMemo, useState } from "react";
import MerchantBanner from "@/components/MerchantBanner";
import { useLanguage } from "@/lib/i18n";
import { parseSponsors } from "@/lib/sponsorBanners";

// v7.048 — the sponsor banner(s) of ONE league / ONE competition (see lib/sponsorBanners.js). One sponsor = one banner (the same
// look as the banners of the merchants, MerchantBanner); several sponsors take turns every `seconds` seconds. A banner with a link
// opens the site of the sponsor in a new tab. Nothing is drawn when there is no sponsor. The change is not made while the page is
// hidden (a locked phone, another tab), so nothing runs in the background.
export default function SponsorBanners({ value, className = "" }) {
  const { t } = useLanguage();
  const { seconds, items } = useMemo(() => parseSponsors(value), [value]);
  const [idx, setIdx] = useState(0);
  const count = items.length;

  useEffect(() => { setIdx(0); }, [count, seconds]);
  useEffect(() => {
    if (count < 2) return undefined;
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setIdx((i) => (i + 1) % count);
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [count, seconds]);

  if (count === 0) return null;
  const it = items[Math.min(idx, count - 1)];
  const banner = <MerchantBanner name={it.name} description={it.description} logoUrl={it.logo_url} logoSize={it.logo_size} bg={it.bg} className="py-1" />;
  return (
    <div className={`space-y-1 ${className}`} data-testid="sponsor-banners" aria-live="off">
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{t("sp.label")}</p>
      {it.link ? (
        <a href={it.link} target="_blank" rel="noopener noreferrer sponsored" className="block" aria-label={`${t("sp.open")}: ${it.name || it.link}`} data-testid="sponsor-link">{banner}</a>
      ) : banner}
      {count > 1 && (
        <div className="flex justify-center gap-1" data-testid="sponsor-dots">
          {items.map((_, i) => (
            <span key={i} className={`h-1.5 w-1.5 rounded-full ${i === idx ? "bg-slate-500" : "bg-slate-300"}`} />
          ))}
        </div>
      )}
    </div>
  );
}
