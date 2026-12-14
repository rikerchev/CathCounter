import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Bell, Mail } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { quietSubscribe } from "@/lib/compPush";
import { localizeMessage } from "@/lib/inboxText";
import * as sessionStore from "@/lib/sessionStore";
import { raceIsFarAway } from "@/lib/competitionLink";

// v3.197 — how often the bell asks the server while the app is open in front. It was 30 s: with many
// users that alone is the biggest part of the free Vercel/Supabase request budget (about 120 requests an
// hour per open app). 2 minutes is a quarter of it; the bell is also refreshed at once when the app comes
// back to the front, so nothing feels stale.
const NOTIFICATION_POLL_MS = 120000;
// v6.129 / v6.130 - how often the bell asks. IN A RACE (the session is linked to a competition that is not far away, or the live screen of the
// competition is open) every 30 seconds - the messages of the organizer (a pause, a resume, a change of the weather) must reach the
// participants at once, and the slow rhythm below must never touch that. Otherwise: a phone that allowed notifications is told at once by Web
// Push (the "cc-inbox-push" message below refreshes the bell), so it only needs a slow safety look: 4 minutes; without the permission 3 minutes.
// The bell is also refreshed at once when the app comes back to the front.
function bellPollMs() {
  try {
    if (typeof window !== "undefined" && /^\/competition-live/.test(window.location.pathname || "")) return 30000;
    const c = sessionStore.getCompetition();
    if (c && c.enabled && c.link && !c.link.invalid && !raceIsFarAway(c)) return 30000;
  } catch {
    // ignore
  }
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") return 240000;
  } catch {
    // ignore
  }
  return 180000;
}

// v6.061 — the bell shows the messages of the inbox ("Съобщения", pages/Messages.jsx) together with the notifications and counts
// both. A push notification (public/sw.js) refreshes it at once, and a tap on that notification opens the inbox.
export default function NotificationsBell() {
  const { t } = useLanguage();
  const [notifications, setNotifications] = useState([]);
  const [messages, setMessages] = useState([]);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelRef = useRef(null);
  const [pos, setPos] = useState(null);
  const navigate = useNavigate();
  // the effect below must not start again at every page change (that would be a new request each time): it reads the current navigate from here
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const loadNotifications = useCallback(async () => {
    try {
      const data = await base44.entities.Notification.list("-created_date", 20);
      setNotifications(data || []);
    } catch {
      // ignore
    }
    try {
      const inbox = await base44.messages.inbox(10);
      setMessages((inbox && inbox.items) || []);
      setUnreadMessages((inbox && inbox.unread) || 0);
    } catch {
      // ignore (offline, or the demo mode)
    }
  }, []);

  useEffect(() => {
    // Small stagger (not immediate) — this bell mounts on EVERY page via
    // Layout.jsx, at the exact same moment as that page's own primary data
    // fetch, the ad banner's CustomAd/AdSlot fetch, and (a couple seconds
    // later) the sync engine's Catch/Bait pull. All landing in the same
    // instant was overwhelming the DB's connection limit (`max: 1` per
    // serverless instance, see server/db.ts) badly enough that some of them
    // — Notification included — were hitting the client's 12s timeout
    // (src/api/base44Client.js) before the server even got a connection
    // free to answer on. Nothing here is time-critical for the first paint,
    // so a brief delay costs nothing and meaningfully lowers that peak.
    const initialLoadId = setTimeout(loadNotifications, 700);
    // v6.061 — a phone that has allowed notifications is given to the server also outside the Competition mode (without asking
    // anything), so that a message of an organizer reaches it; it does nothing when the permission was not given
    const subscribeId = setTimeout(() => { try { quietSubscribe(); } catch { /* ignore */ } }, 4000);
    // Skip the network request on ticks while the tab/app is in the
    // background (screen off, another app in front) — nobody is watching
    // the bell count then anyway — and refresh immediately the moment it
    // becomes visible again, so nothing feels stale, it just isn't polled
    // while unwatched.
    let lastAsk = Date.now();
    const interval = setInterval(() => {
      if (document.hidden) return;
      if (Date.now() - lastAsk < bellPollMs() - 2000) return;
      lastAsk = Date.now();
      loadNotifications();
    }, 30000);
    const onVisible = () => {
      if (!document.hidden) loadNotifications();
    };
    document.addEventListener("visibilitychange", onVisible);
    // the inbox page tells the bell that something was read; a push notification asks for a fresh look
    const onChanged = () => loadNotifications();
    window.addEventListener("cc-inbox-changed", onChanged);
    const onSw = (e) => {
      const d = e && e.data;
      if (!d) return;
      if (d.type === "cc-inbox-push") loadNotifications();
      if (d.type === "cc-goto" && typeof d.url === "string" && /^\/messages/.test(d.url)) navigateRef.current(d.url);
    };
    if (typeof navigator !== "undefined" && navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", onSw);
    return () => {
      clearTimeout(initialLoadId);
      clearTimeout(subscribeId);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("cc-inbox-changed", onChanged);
      if (typeof navigator !== "undefined" && navigator.serviceWorker) navigator.serviceWorker.removeEventListener("message", onSw);
    };
  }, [loadNotifications]);

  useEffect(() => {
    function handleClick(e) {
      const inBell = ref.current && ref.current.contains(e.target);
      const inPanel = panelRef.current && panelRef.current.contains(e.target);
      if (!inBell && !inPanel) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("touchstart", handleClick, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("touchstart", handleClick);
    };
  }, []);

  // v6.066 / v6.067 — the list is drawn on top of the page (a fixed box in <body>), placed from the position of the bell:
  //   - in the narrow header (phone) it opens under the bell AND UNDER the top ad banner, as wide as the screen allows;
  //   - in the left menu (computer) the bell is at the bottom-left, so it opens ABOVE the bell, next to the menu.
  // Before, it was a child of the bell: the sticky blurred header and the sidebar cut it off (the top was under the ad strip,
  // on the computer it ran out of the menu).
  useLayoutEffect(() => {
    if (!open) return undefined;
    function place() {
      const btn = ref.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const gap = 8;
      const width = Math.min(380, vw - 2 * gap);
      const bellOnRight = r.left + r.width / 2 > vw / 2;
      const left = Math.max(gap, Math.min(bellOnRight ? r.right - width : r.left, vw - width - gap));
      // the ad banners (marked data-ad-zone in AdBanner / BottomAdBanner) are never covered: the list lives between them
      let minTop = gap;
      let maxBottom = vh - gap;
      document.querySelectorAll("[data-ad-zone]").forEach((el) => {
        const z = el.getBoundingClientRect();
        if (z.height <= 0 || z.bottom <= 0 || z.top >= vh) return;
        if (z.top + z.height / 2 < vh / 2) minTop = Math.max(minTop, z.bottom + gap);
        else maxBottom = Math.min(maxBottom, z.top - gap);
      });
      const belowStart = Math.max(r.bottom + gap, minTop);
      const belowSpace = maxBottom - belowStart;
      const aboveEnd = Math.min(r.top - gap, maxBottom);
      const aboveSpace = aboveEnd - minTop;
      if (belowSpace >= 260 || belowSpace >= aboveSpace) {
        setPos({ left, width, top: belowStart, maxHeight: Math.min(480, Math.max(120, belowSpace)) });
      } else {
        setPos({ left, width, bottom: vh - aboveEnd, maxHeight: Math.min(480, Math.max(120, aboveSpace)) });
      }
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const unreadTotal = unreadNotifications + unreadMessages;

  const items = [
    ...messages.map((m) => ({ type: "msg", id: m.id, at: m.created_at, m })),
    ...notifications.map((n) => ({ type: "note", id: n.id, at: n.created_date, n })),
  ].sort((a, b) => (new Date(b.at).getTime() || 0) - (new Date(a.at).getTime() || 0));

  async function handleClick(n) {
    if (!n.read) {
      try {
        await base44.entities.Notification.update(n.id, { read: true });
        setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      } catch {
        // ignore
      }
    }
    if (n.link) navigate(n.link);
    setOpen(false);
  }

  function openMessage(m) {
    setOpen(false);
    navigate(`/messages?open=${encodeURIComponent(m.id)}`);
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="p-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-accent transition-colors relative"
        aria-label="Известия"
        data-testid="bell"
      >
        <Bell className="w-5 h-5 text-slate-600 dark:text-foreground" />
        {unreadTotal > 0 && (
          <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1" data-testid="bell-count">
            {unreadTotal > 9 ? "9+" : unreadTotal}
          </span>
        )}
      </button>
      {open && pos && createPortal(
        <div
          ref={panelRef}
          className="fixed bg-white dark:bg-card border border-slate-200 dark:border-border rounded-xl shadow-lg overflow-y-auto z-[90]"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}
          data-testid="bell-panel"
        >
          {items.length === 0 ? (
            <p className="text-center text-sm text-slate-400 py-8">{t("inb.none")}</p>
          ) : (
            items.map((it) =>
              it.type === "msg" ? (
                <button
                  key={`m-${it.id}`}
                  onClick={() => openMessage(it.m)}
                  className={`w-full text-left p-3 border-b border-slate-100 dark:border-border hover:bg-slate-50 dark:hover:bg-accent transition-colors ${!it.m.read_at ? "bg-cyan-50 dark:bg-cyan-950/20" : ""}`}
                  data-testid="bell-message"
                >
                  <p className="text-sm font-medium text-slate-800 dark:text-foreground flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                    <span className="truncate">{localizeMessage(it.m, t).title || it.m.scope_title || t(`inb.kind.${it.m.kind || "message"}`)}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-muted-foreground mt-0.5 line-clamp-5 whitespace-pre-line break-words">{localizeMessage(it.m, t).body}</p>
                </button>
              ) : (
                <button
                  key={`n-${it.id}`}
                  onClick={() => handleClick(it.n)}
                  className={`w-full text-left p-3 border-b border-slate-100 dark:border-border hover:bg-slate-50 dark:hover:bg-accent transition-colors ${!it.n.read ? "bg-cyan-50 dark:bg-cyan-950/20" : ""}`}
                >
                  <p className="text-sm font-medium text-slate-800 dark:text-foreground">{it.n.title}</p>
                  {it.n.message && <p className="text-xs text-slate-500 dark:text-muted-foreground mt-0.5">{it.n.message}</p>}
                </button>
              ),
            )
          )}
          <button
            onClick={() => { setOpen(false); navigate("/messages"); }}
            className="w-full text-center p-2.5 text-xs font-medium text-cyan-700 dark:text-cyan-400 hover:bg-slate-50 dark:hover:bg-accent"
            data-testid="bell-all"
          >
            {t("inb.all")}
          </button>
        </div>,
        document.body,
      )}
    </div>
  );
}
