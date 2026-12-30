import { useEffect, useRef } from "react";
import { backState } from "@/lib/nativeBack";

// v7.061 - publishes window.__ccBackState for the Android shell (see lib/nativeBack.js). Does nothing visible in a browser.
export default function useNativeBackState(state) {
  const ref = useRef(state);
  ref.current = state;
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const fn = () => backState(ref.current);
    window.__ccBackState = fn;
    return () => { if (window.__ccBackState === fn) delete window.__ccBackState; };
  }, []);
}
