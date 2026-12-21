import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { base44 } from "@/api/base44Client";
import { termsAcceptanceNeeded } from "@/lib/termsVersion";
import { setNavSender, trackPage, flushNav, clearNav } from "@/lib/navTracker";

// v7.017 - sends the NAMES of the pages the signed-in user opens (see lib/navTracker.js, terms section 20).
// Nothing is sent before the user has accepted the terms, for a visitor who is not signed in, or in the demo mode.
export default function PageTracker() {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();
  const active = !!(isAuthenticated && user && !termsAcceptanceNeeded(user));

  useEffect(() => {
    if (!active) {
      setNavSender(null);
      clearNav();
      return undefined;
    }
    setNavSender((items, opts) => base44.analytics.nav(items, opts));
    const onHide = () => {
      if (typeof document === "undefined" || document.visibilityState === "hidden") flushNav({ keepalive: true });
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      clearNav();
      setNavSender(null);
    };
  }, [active, user?.id]);

  useEffect(() => {
    if (active) trackPage(location.pathname);
  }, [active, user?.id, location.pathname]);

  return null;
}
