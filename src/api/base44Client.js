// Drop-in replacement for the removed `@base44/sdk`. It exposes the exact
// same shape (`base44.entities.X.list/filter/create/update/delete`,
// `base44.auth.*`, `base44.functions.invoke`, `base44.integrations.Core.*`,
// `base44.users.inviteUser`) so the ~45 files that import `{ base44 }` from
// here did not need to change. Only this file talks to the network.

// Same-origin by default — the API now lives in the SAME Vercel project as
// this frontend (api/[...path].ts at the repo root), so no separate backend
// URL needs to be configured at all. Set VITE_API_URL only if the API is
// ever hosted on a different origin (e.g. the optional standalone
// server/main.ts running elsewhere).

// v3.117 — only used by auth.loginWithProvider below, to forward a pending
// referral/merchant code into the Google OAuth redirect.
import { getPendingReferralCode, getPendingMerchantCode } from "@/lib/referral";
// v4.035 — demo mode: every request is answered from memory, see src/lib/demo/.
import { isDemoMode } from "@/lib/demo/demoMode";
import { demoFetch } from "@/lib/demo/demoServer";
import { APP_VERSION } from "@/lib/version";

const API_BASE = import.meta.env.VITE_API_URL || "";
// v7.043 - the page tells the server which version of the app it runs (shown to the administrator in Управление на потребители)
const ME_PATH = `/api/auth/me?cv=${encodeURIComponent(APP_VERSION)}`;
const TOKEN_KEY = "token";

// Builds an absolute URL for a same-API path — needed by callers that fetch
// a resource directly (not through apiFetch's JSON request/response
// handling), e.g. downloading a catch photo's raw bytes for the global
// backup (src/lib/globalBackup.js).
export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

// A Google-login redirect comes back as a full-page navigation to
// `/...#access_token=...` (see server/routes/auth.ts google/callback) since
// there's no XHR to hand the token back through. Capture it once on boot.
(function captureTokenFromUrlHash() {
  if (typeof window === "undefined") return;
  const match = window.location.hash.match(/access_token=([^&]+)/);
  if (match) {
    localStorage.setItem(TOKEN_KEY, decodeURIComponent(match[1]));
    const url = new URL(window.location.href);
    url.hash = "";
    window.history.replaceState({}, document.title, url.toString());
  }
})();

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

// A flaky mobile connection can leave a fetch() neither resolving nor
// rejecting for a long time (the browser is still waiting on a stalled
// socket). Without a cap, that hangs whatever awaited it forever — e.g. the
// background sync engine's "Синхронизиране..." indicator never clears,
// because its own try/catch/finally never gets to run. 12s is still
// generous for a slow mobile network, but short enough that a single bad
// request doesn't make the whole sync (which makes several requests) feel
// like it hung for a very long time.
const REQUEST_TIMEOUT_MS = 12000;

// v3.148 — read requests (GET and the read-only POST .../filter) are retried
// on a transient failure: a timeout, a dropped connection, a 500/502/503/504
// from a cold serverless instance or a database connection busy with the other
// startup requests. Without this a single slow answer left /api/auth/me
// "failed" (=> the login page was shown to an already signed-in user) and
// pages such as Users/Statistics silently empty until a manual refresh. Writes
// are never retried (they could be applied twice). Not retried while the
// browser says it is offline. A timeout is retried once, other failures twice.
const RETRY_DELAYS_MS = [1000, 2500];

async function apiFetch(path, opts = {}) {
  const method = opts.method || "GET";
  const canRetry = opts.retry ?? (method === "GET" || /\/filter$/.test(path));
  let attempt = 0;
  for (;;) {
    try {
      return await apiFetchOnce(path, opts);
    } catch (e) {
      const timedOut = e && e.message === "Request timed out";
      const transient = e && (e.isNetworkError || e.status === 500 || e.status === 502 || e.status === 503 || e.status === 504);
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      const maxAttempts = timedOut ? 1 : RETRY_DELAYS_MS.length;
      if (!canRetry || !transient || offline || attempt >= maxAttempts) throw e;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt++]));
    }
  }
}

async function apiFetchOnce(path, { method = "GET", body, headers, raw, timeoutMs, noAuth, keepalive } = {}) {
  // v4.035 — demo mode never touches the network for the account's own data.
  if (isDemoMode()) return demoFetch(path, { method, body, raw }, API_BASE);
  const token = getToken();
  const finalHeaders = { ...headers };
  let finalBody = body;
  if (body !== undefined && !raw) {
    finalHeaders["Content-Type"] = "application/json";
    finalBody = JSON.stringify(body);
  }
  // v6.129 - noAuth: a public answer that the edge of Vercel may keep for everybody (no Authorization header on the request)
  if (token && !noAuth) finalHeaders["Authorization"] = `Bearer ${token}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs ?? REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: finalHeaders,
      body: finalBody,
      signal: controller.signal,
      // v7.017 - keepalive: the last batch of opened pages leaves the phone when the app is put away (see lib/navTracker.js)
      ...(keepalive ? { keepalive: true } : {}),
    });
  } catch (e) {
    // v3.60 — every request that never actually reached the network (no
    // connectivity, DNS failure, a dropped mobile signal mid-request, or
    // this 12s timeout above firing on a stalled socket) used to surface
    // its raw, English, browser-specific message straight to the user —
    // e.g. Login.jsx's `err.message || ...` would show literally "Failed
    // to fetch" (Chrome) or "NetworkError when attempting to fetch
    // resource." (Firefox), neither translated nor meaningful to someone
    // standing by a lake with no signal trying to log in. Both cases are
    // marked `isNetworkError` here so any screen that catches the error
    // can show one clear, translated message instead (see
    // t("common.networkError") — used by Login.jsx; Register.jsx/
    // ForgotPassword.jsx/ResetPassword.jsx aren't on the translation
    // system yet, so they check the same flag and show their own
    // hardcoded Bulgarian equivalent). This is purely about which message
    // reaches the user — it changes no actual request/retry behavior.
    if (e.name === "AbortError") {
      const err = new Error("Request timed out");
      err.status = 0;
      err.isNetworkError = true;
      throw err;
    }
    if (e instanceof TypeError) {
      const err = new Error("Network error — check your connection");
      err.status = 0;
      err.isNetworkError = true;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timeoutId);
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const err = new Error((data && data.error) || res.statusText || "Request failed");
    err.status = res.status;
    err.data = data;
    // v6.130 - the server no longer knows this sign-in (an hour without activity, a sign-in on another device, a changed password):
    // AuthContext checks it once and signs the person out, so a device left open does not keep asking the server
    if (res.status === 401 && token && typeof window !== "undefined" && !/^\/api\/auth\//.test(path)) {
      try { window.dispatchEvent(new Event("cc-auth-401")); } catch { /* ignore */ }
    }
    throw err;
  }
  return data;
}

function makeEntityClient(entityName) {
  return {
    list: (sort, limit) => {
      const params = new URLSearchParams();
      if (sort) params.set("sort", sort);
      if (limit) params.set("limit", String(limit));
      const qs = params.toString();
      return apiFetch(`/api/entities/${entityName}${qs ? `?${qs}` : ""}`);
    },
    filter: (criteria = {}) =>
      apiFetch(`/api/entities/${entityName}/filter`, { method: "POST", body: criteria }),
    get: (id) => apiFetch(`/api/entities/${entityName}/${id}`),
    create: (data) => apiFetch(`/api/entities/${entityName}`, { method: "POST", body: data }),
    update: (id, data) => apiFetch(`/api/entities/${entityName}/${id}`, { method: "PUT", body: data }),
    delete: (id) => apiFetch(`/api/entities/${entityName}/${id}`, { method: "DELETE" }),
    bulkCreate: (records) =>
      apiFetch(`/api/entities/${entityName}/bulk-create`, { method: "POST", body: { records } }),
    bulkUpdate: (records) =>
      apiFetch(`/api/entities/${entityName}/bulk-update`, { method: "PUT", body: { records } }),
  };
}

// Lazily builds an entities.<Name> client for any name accessed — new
// entities added to server/schema/entities.generated.ts work automatically,
// no change needed here.
const entities = new Proxy(
  {},
  { get: (_target, name) => makeEntityClient(String(name)) },
);

// Photos are stored directly in Postgres (server/routes/catchPhotos.ts) —
// compressed client-side to ~400-500KB first (src/lib/imageCompression.js)
// so a free-tier database can hold a large number of catches. No external
// object storage (S3/R2/etc.) or paid service is involved.
async function uploadFile(file) {
  const data = await apiFetch(`/api/catch-photos`, {
    method: "POST",
    raw: true,
    body: file,
    headers: { "Content-Type": file.type || "application/octet-stream" },
    // v3.151 — a photo is far bigger than the usual JSON request: on a weak
    // mobile connection 12 s was often not enough and the upload kept failing.
    timeoutMs: 60000,
  });
  return { file_url: data.file_url };
}

export const base44 = {
  entities,
  // The original SDK's `asServiceRole` bypassed row-level security; here an
  // admin account already gets that same full access on every normal
  // endpoint (see server/middleware/authorize.ts), so this is just an alias.
  asServiceRole: { entities },

  auth: {
    isAuthenticated: async () => {
      if (!getToken()) return false;
      try {
        await apiFetch(ME_PATH);
        return true;
      } catch {
        return false;
      }
    },
    me: () => apiFetch(ME_PATH),
    updateMe: (patch) => apiFetch("/api/auth/me", { method: "PUT", body: patch }),
    // v6.130 - `remember` = "Stay signed in" (the default): a longer sign-in for an ordinary user (see lib/authSession.js)
    loginViaEmailPassword: async (email, password, remember = true) => {
      const data = await apiFetch("/api/auth/login", { method: "POST", body: { email, password, remember } });
      setToken(data.access_token);
      return data;
    },
    // v6.130 - the same sign-in, a new lifetime (only while the person uses the app, see lib/authSession.js)
    refreshSession: async () => {
      const data = await apiFetch("/api/auth/refresh", { method: "POST", retry: false });
      if (data && data.access_token) setToken(data.access_token);
      return data;
    },
    loginWithProvider: (provider, returnTo) => {
      if (provider !== "google") throw new Error(`Unsupported provider: ${provider}`);
      const params = new URLSearchParams({ returnTo: returnTo || "/" });
      // v3.117 — carry any pending peer-invite (?ref=) or merchant-brochure
      // (?merchant=) code into the OAuth round trip, same as Register.jsx's
      // email/password payload does — see server/routes/auth.ts's google
      // initiate/callback handlers (they bundle these into `state`, since a
      // GET redirect has no request body) and resolveReferralLabel().
      const refCode = getPendingReferralCode();
      const merchantCode = getPendingMerchantCode();
      if (refCode) params.set("ref", refCode);
      if (merchantCode) params.set("merchant", merchantCode);
      window.location.href = `${API_BASE}/api/auth/google?${params.toString()}`;
    },
    register: (payload) => apiFetch("/api/auth/register", { method: "POST", body: payload }),
    // v2.98 — see server/routes/auth.ts's "accept-terms" action / TermsGate.jsx.
    acceptTerms: () => apiFetch("/api/auth/accept-terms", { method: "POST" }),
    // v7.039 - an account made with Google sets a password (e-mail + password sign-in, the Android app); the answer brings a new token
    setPassword: async (password) => {
      const data = await apiFetch("/api/auth/set-password", { method: "POST", body: { password }, retry: false });
      if (data && data.access_token) setToken(data.access_token);
      return data;
    },
    verifyOtp: (payload) => apiFetch("/api/auth/verify-otp", { method: "POST", body: payload }),
    resendOtp: (email) => apiFetch("/api/auth/resend-otp", { method: "POST", body: { email } }),
    resetPasswordRequest: (email) =>
      apiFetch("/api/auth/reset-password-request", { method: "POST", body: { email } }),
    resetPassword: (payload) => apiFetch("/api/auth/reset-password", { method: "POST", body: payload }),
    setToken,
    logout: (redirectUrl) => {
      setToken(null);
      if (redirectUrl) window.location.href = redirectUrl;
    },
    redirectToLogin: (returnTo) => {
      const params = new URLSearchParams({ returnTo: returnTo || "/" });
      window.location.href = `/login?${params.toString()}`;
    },
  },

  // v3.120 — anonymous catches of the other anglers (no user ids, notes or
  // photos) for the "Всички риболовци" statistics tab; see
  // server/routes/community.ts.
  community: {
    catches: () => apiFetch("/api/community/catches"),
  },

  // v3.164 — admin-only statistics of the public pages (server/routes/analytics.ts).
  analytics: {
    summary: (days) => apiFetch(`/api/analytics/summary?days=${days}`),
    // v7.017 - the pages (menus) the signed-in users open: nav = the app sends a batch (lib/navTracker.js), userNav/navTop = admin only
    nav: (items, opts = {}) => apiFetch("/api/analytics/nav", { method: "POST", body: { items }, retry: false, timeoutMs: 8000, keepalive: !!opts.keepalive }),
    userNav: (userId, days) => apiFetch(`/api/analytics/user-nav?user_id=${encodeURIComponent(userId)}&days=${days}`),
    navTop: (days) => apiFetch(`/api/analytics/nav-top?days=${days}`),
  },

  // v7.038 - Администрация -> Опити за регистрация (server/lib/registrationAttempts.ts), admin only
  registrationAttempts: {
    list: (days, result) => apiFetch(`/api/auth/registration-attempts?days=${days}${result ? `&result=${encodeURIComponent(result)}` : ""}`),
  },

  // v7.008 — Администрация → Имейли (server/routes/adminEmails.ts): e-mails of the administrator to the users who have not opened the app for a while.
  adminEmails: {
    config: (preset) => apiFetch(`/api/admin/emails/config${preset ? `?preset=${encodeURIComponent(preset)}` : ""}`),
    saveDraft: (template, preset) => apiFetch("/api/admin/emails/draft", { method: "PUT", body: { template, preset } }),
    facets: () => apiFetch("/api/admin/emails/facets"),
    users: (q) => apiFetch("/api/admin/emails/users", { method: "POST", body: { q } }),
    log: (id) => apiFetch("/api/admin/emails/log", { method: "POST", body: { id }, timeoutMs: 25000 }),
    recipients: (body) => apiFetch("/api/admin/emails/recipients", { method: "POST", body, timeoutMs: 25000 }),
    audience: (body) => apiFetch("/api/admin/emails/audience", { method: "POST", body, timeoutMs: 25000 }),
    preview: (template, version) => apiFetch("/api/admin/emails/preview", { method: "POST", body: { template, version } }),
    test: (template, version, to, replyTo) => apiFetch("/api/admin/emails/test", { method: "POST", body: { template, version, to, replyTo }, timeoutMs: 25000 }),
    saveSettings: (settings) => apiFetch("/api/admin/emails/settings", { method: "PUT", body: settings }),
    start: (body) => apiFetch("/api/admin/emails/start", { method: "POST", body }),
    // one batch of at most 10 e-mails (~12 s): the page calls it again until "done"; never retried automatically (a retry must not send twice)
    sendBatch: (id) => apiFetch("/api/admin/emails/send-batch", { method: "POST", body: { id }, timeoutMs: 40000, retry: false }),
    stop: (id) => apiFetch("/api/admin/emails/stop", { method: "POST", body: { id } }),
    campaigns: () => apiFetch("/api/admin/emails/campaigns"),
  },

  // v6.012 — push notifications (the pause of a race reaches a locked phone), see server/routes/push.ts
  push: {
    key: () => apiFetch("/api/push/key"),
    subscribe: (subscription) => apiFetch("/api/push/subscribe", { method: "POST", body: subscription }),
    unsubscribe: (endpoint) => apiFetch("/api/push/unsubscribe", { method: "POST", body: { endpoint } }),
    // v7.031 — the signals of the counters / stages / rods at their exact moment, sent by the server (server/lib/pushSchedule.ts); now = the clock of the phone
    diagnose: (endpoint, direct) => apiFetch("/api/push/diagnose", { method: "POST", body: { endpoint, direct: !!direct }, retry: false }),
    schedule: (endpoint, group, items, now) => apiFetch("/api/push/schedule", { method: "POST", body: { endpoint, group, items, now } }),
    competitionPause: (competitionId) => apiFetch("/api/push/competition-pause", { method: "POST", body: { competition_id: competitionId } }),
    // v6.013 — the message of the organizer (saved in Competition.race_notice first)
    // v6.020 — messageId: a private message (Competition.race_msgs) goes only to the participants it is for
    competitionMessage: (competitionId, messageId) => apiFetch("/api/push/competition-message", { method: "POST", body: messageId ? { competition_id: competitionId, message_id: messageId } : { competition_id: competitionId } }),
    // v6.020 — a participant tells the organizer (his registration's msg_out item): the organizer's phones get the notification
    competitionInbox: (competitionId, registrationId, itemId) => apiFetch("/api/push/competition-inbox", { method: "POST", body: { competition_id: competitionId, registration_id: registrationId, item_id: itemId } }),
  },

  // v6.061 — the messages inside the app (server/routes/messages.ts): the inbox of the signed-in user, and for the organizer of a
  // competition / league: who a message would reach, sending it, and the status of the sent ones (per recipient)
  messages: {
    inbox: (limit = 20) => apiFetch(`/api/messages/inbox?limit=${limit}`),
    read: (id) => apiFetch("/api/messages/read", { method: "POST", body: { id } }),
    readAll: () => apiFetch("/api/messages/read", { method: "POST", body: { all: true } }),
    recipients: (scope, scopeId) => apiFetch(`/api/messages/recipients?scope=${encodeURIComponent(scope)}&scope_id=${encodeURIComponent(scopeId)}`),
    send: (body) => apiFetch("/api/messages/send", { method: "POST", body }),
    sent: (scope, scopeId) => apiFetch(scope && scopeId ? `/api/messages/sent?scope=${encodeURIComponent(scope)}&scope_id=${encodeURIComponent(scopeId)}` : "/api/messages/sent"),
    sentDetail: (id) => apiFetch(`/api/messages/sent/${encodeURIComponent(id)}`),
  },

  functions: {
    invoke: (name, payload) => apiFetch(`/api/functions/${name}`, { method: "POST", body: payload }),
  },

  integrations: {
    Core: {
      UploadFile: ({ file }) => uploadFile(file),
      UploadPublicFile: ({ file }) => uploadFile(file),
      SendEmail: (payload) => apiFetch("/api/integrations/send-email", { method: "POST", body: payload }),
      InvokeLLM: (payload) => apiFetch("/api/integrations/invoke-llm", { method: "POST", body: payload }),
    },
  },

  users: {
    inviteUser: (email, role) => apiFetch("/api/auth/invite", { method: "POST", body: { email, role } }),
  },

  // Not part of the original base44 SDK surface — powers the in-app Setup
  // Wizard (Admin → Setup) for optional integrations (Google OAuth, photo
  // storage, email, Stripe, LLM).
  admin: {
    getSettingsStatus: () => apiFetch("/api/admin/settings"),
    updateSettings: (patch) => apiFetch("/api/admin/settings", { method: "PUT", body: patch }),
    // Sends a real test email through the currently saved SMTP settings —
    // powers the "Изпрати тестов имейл" button in the SMTP section of the
    // Setup Wizard (AdminSetup.jsx).
    sendTestEmail: (to) => apiFetch("/api/admin/settings/test-email", { method: "POST", body: { to } }),

    // Full-database backup/restore — powers the "Глобален експорт/импорт"
    // buttons in AdminDataExport.jsx (see src/lib/globalBackup.js for the
    // zip assembly and the batching that keeps every request/response under
    // Vercel's 4.5MB body limit). Admin-only; see server/routes/adminBackup.ts.
    //
    // A longer client-side timeout than the default 12s: some of these calls
    // (a full table dump, a multi-row restore) can legitimately take longer
    // than a normal UI request. server/router.ts already caps any single
    // request at 20s server-side and returns a clean, friendly error if it's
    // exceeded — this just needs to stay a bit above that so the browser
    // doesn't abort first and hide that better error behind a generic
    // "Request timed out".
    backup: {
      manifest: () => apiFetch("/api/admin/backup/manifest", { timeoutMs: 25000 }),
      table: (name) => apiFetch(`/api/admin/backup/table/${name}`, { timeoutMs: 25000 }),
      photosList: () => apiFetch("/api/admin/backup/photos-list", { timeoutMs: 25000 }),
      restoreBegin: () => apiFetch("/api/admin/backup/restore/begin", { method: "POST", timeoutMs: 25000 }),
      restoreTable: (name, rows) =>
        apiFetch(`/api/admin/backup/restore/table/${name}`, { method: "POST", body: { rows }, timeoutMs: 25000 }),
      restorePhotos: (photos) =>
        apiFetch("/api/admin/backup/restore/photos", { method: "POST", body: { photos }, timeoutMs: 25000 }),
      // "Осиротели" снимки — catch_photos rows nothing references anymore
      // (a replaced or deleted catch's old photo). New replacements/deletes
      // clean up after themselves automatically now (see entities.ts); this
      // is for the backlog from before that existed. See server/lib/photoGc.ts.
      orphanedPhotosCount: () => apiFetch("/api/admin/backup/orphaned-photos", { timeoutMs: 25000 }),
      cleanupOrphanedPhotos: () =>
        apiFetch("/api/admin/backup/orphaned-photos/cleanup", { method: "POST", timeoutMs: 25000 }),
      // Some older catch_photos URLs got stamped with a misspelled host
      // ("cath-counter" instead of "catch-counter") — see
      // server/routes/adminBackup.ts's wrong-domain-photo-urls handler.
      // Re-derives the correct URL from each photo's own id.
      // v3.170 — "несвързани" photos: proposals to match them to their owner's
      // catches that have no photo, and applying the confirmed ones.
      unlinkedPhotos: () => apiFetch("/api/admin/backup/unlinked-photos", { timeoutMs: 25000 }),
      linkUnlinkedPhotos: (links) =>
        apiFetch("/api/admin/backup/unlinked-photos/link", { method: "POST", body: { links }, timeoutMs: 25000 }),
      wrongDomainPhotoUrlsCount: () => apiFetch("/api/admin/backup/wrong-domain-photo-urls", { timeoutMs: 25000 }),
      fixWrongDomainPhotoUrls: () =>
        apiFetch("/api/admin/backup/wrong-domain-photo-urls/fix", { method: "POST", timeoutMs: 25000 }),
    },

    // v2.77 — admin-only "reassign which registered user owns this water
    // body / venue" action, from the Търговци admin screen. Not a generic
    // entity field (created_by_id is deliberately excluded from every
    // entity's writable columns, see server/routes/entities.ts's
    // sanitizePayload comment), so it needs its own small endpoint — see
    // server/routes/adminMerchants.ts.
    merchants: {
      reassignOwner: (type, id, newOwnerId) =>
        apiFetch(`/api/admin/merchants/${type}/${id}`, { method: "PATCH", body: { created_by_id: newOwnerId } }),
    },
  },

  // Public (no admin rights needed) — how to pay the platform owner, for
  // pages like Advertise.jsx that need to show this to any visitor.
  settings: {
    getPaymentInfo: () => apiFetch("/api/settings/payment"),
    // v2.68 — whether Google AdSense fallback ads are configured/enabled;
    // used by AdSenseLoader.jsx to decide whether to load the script at all.
    getAdSenseInfo: () => apiFetch("/api/settings/adsense"),
    // v2.88 — admin-configurable display order of the nav menu; read by
    // EVERY user's own Layout.jsx (see src/lib/menuOrder.js). Saving it is
    // admin-only, through admin.updateSettings({ MENU_ORDER: ... }) below.
    getMenuOrder: () => apiFetch("/api/settings/menu-order"),
    // v3.64 — tiny public "did custom_ads/ad_slots change" signal, polled
    // often by useEligibleAds.js (see AD_VERSION_POLL_INTERVAL_MS in
    // src/lib/adCache.js) so a fresh admin change reaches an already-open
    // device within seconds instead of waiting for the next navigation or
    // the slower 10-minute ad resync throttle. See
    // server/routes/publicSettings.ts's own comment on this route.
    getAdsVersion: () => apiFetch("/api/settings/ads-version"),
    // v6.129 - the same for every visitor: all translation overrides + the active languages, kept 5 minutes at the edge of Vercel.
    // `fresh` (after an admin edit) asks for a new copy.
    getI18n: (fresh = false) => apiFetch("/api/settings/i18n" + (fresh ? `?fresh=${Date.now()}` : ""), { noAuth: true }),
    // v6.132 - for which water bodies the owner allows online payment (it is in development and test: nobody can pay yet)
    getOnlinePay: () => apiFetch("/api/settings/online-pay", { noAuth: true }),
  },

  // v6.132 - admin only: the data of the owners of the water bodies, the monthly report of the commission, the Paypercut test
  billing: {
    waterBodies: () => apiFetch("/api/admin/billing/water-bodies"),
    saveWaterBody: (id, data) => apiFetch(`/api/admin/billing/water-bodies/${encodeURIComponent(id)}`, { method: "PUT", body: data }),
    // v6.133: only the percent of the commission of a water body (admin, at registration / approval); "" = the default 6
    setCommission: (id, commission_percent) => apiFetch(`/api/admin/billing/water-bodies/${encodeURIComponent(id)}/commission`, { method: "PUT", body: { commission_percent } }),
    report: (waterBodyId, month) => apiFetch(`/api/admin/billing/report?water_body_id=${encodeURIComponent(waterBodyId)}&month=${encodeURIComponent(month)}`),
    overview: (month) => apiFetch(`/api/admin/billing/overview?month=${encodeURIComponent(month)}`),
    closeMonth: (body) => apiFetch("/api/admin/billing/report/close", { method: "POST", body }),
    reopenMonth: (body) => apiFetch("/api/admin/billing/report/reopen", { method: "POST", body }),
    paypercutStatus: () => apiFetch("/api/admin/billing/paypercut/status"),
    paypercutEvents: () => apiFetch("/api/admin/billing/paypercut/events"),
    paypercutTestCheckout: (body) => apiFetch("/api/admin/billing/paypercut/test-checkout", { method: "POST", body, timeoutMs: 25000 }),
    paypercutCheckoutStatus: (body) => apiFetch("/api/admin/billing/paypercut/checkout-status", { method: "POST", body, timeoutMs: 25000 }),
  },

  // v2.90 — "assign this registration to a real system account" (organizer's
  // participant-edit dialog, WaterBodyManagement.jsx). NOT under `admin` —
  // the competition's organizer (not just an admin) is allowed to call this
  // too, see server/routes/competitionRegistrations.ts.
  competitionRegistrations: {
    reassign: (id, email) =>
      apiFetch(`/api/competition-registrations/${id}/reassign`, { method: "POST", body: { email } }),
  },

  // v2.68 — QR referral/sharing system (Табло → "Покани приятел"). See
  // server/routes/referrals.ts.
  referrals: {
    redeem: (code) => apiFetch("/api/referrals/redeem", { method: "POST", body: { code } }),
    stats: () => apiFetch("/api/referrals/stats"),
    // v3.51 — admin-only: for every referred user, who referred them (peer
    // invite or merchant QR/brochure) and when. See
    // server/routes/referrals.ts's own comment on this route.
    adminSources: () => apiFetch("/api/referrals/admin-sources"),
  },

  // v2.69 — "Търговци" printed-brochure QR codes (water bodies + commercial
  // venues). See server/routes/merchantReferrals.ts.
  merchantReferrals: {
    redeem: (code) => apiFetch("/api/merchant-referrals/redeem", { method: "POST", body: { code } }),
    stats: (type, id) => apiFetch(`/api/merchant-referrals/stats?type=${type}&id=${id}`),
    // v3.51 — owner/admin: ordered list of every user who redeemed this
    // merchant's own QR/brochure code, oldest first. See
    // server/routes/merchantReferrals.ts's own comment on this route.
    registrations: (type, id) => apiFetch(`/api/merchant-referrals/registrations?type=${type}&id=${id}`),
    // v3.53 — one round trip for the "Регистрации (N)" count badge shown on
    // the button itself in TraderVenues.jsx/WaterBodyManagement.jsx's list.
    // `items` is [{type, id}, ...]; response is { "type:id": count, ... },
    // missing an entry for anything the caller isn't allowed to see (see
    // server/routes/merchantReferrals.ts's own comment on this route).
    counts: (items) => apiFetch("/api/merchant-referrals/counts", { method: "POST", body: { items } }),
    // v3.68 — owner/admin: how many hours are left before each given
    // merchant drops out of the live banner carousel's eligibility (see
    // server/routes/merchantReferrals.ts's own comment on this route).
    // Powers the per-merchant "remaining time" shown in CustomAds.jsx's
    // "Търговци в банера" editor.
    eligibilityRemaining: (items) => apiFetch("/api/merchant-referrals/eligibility-remaining", { method: "POST", body: { items } }),
    // v3.44 — batch-resolves, for each given ad (1+ attached merchants),
    // which of its merchants are currently ELIGIBLE for the live banner
    // carousel (see AdBannerItem.jsx) — a plain array of "type:id" keys per
    // ad id, never the underlying referral counts. See
    // server/routes/merchantReferrals.ts's own comment on this route for
    // the privacy rationale (replaces v3.30's weighted single-winner pick).
    activeMerchants: (ads) => apiFetch("/api/merchant-referrals/active-merchants", { method: "POST", body: { ads } }),
  },

  // v2.97 — "Връзка с нас" (Contact Us). See server/routes/contact.ts.
  contact: {
    send: (email, phone, message) =>
      apiFetch("/api/contact", { method: "POST", body: { email, phone, message } }),
  },

  // Not part of the original base44 SDK surface — admin-only "apply the
  // latest database update" buttons (Admin → Настройка → База данни),
  // powered by server/routes/adminMigrations.ts. See that file for why this
  // exists instead of asking the admin to run a terminal command.
  migrations: {
    status: () => apiFetch("/api/admin/migrations"),
    apply: (id) => apiFetch(`/api/admin/migrations/${id}`, { method: "POST" }),
  },

  catchPhotos: {
    // Best-effort cleanup for a single photo — deletes it ONLY if nothing
    // references it anywhere (see server/lib/photoGc.ts), so it's always
    // safe to call speculatively. Used by catchRepository.js when a catch
    // that was never synced to the server (still a "local_..." id) gets
    // deleted locally after its photo already made it to the cloud.
    gcIfOrphaned: (id) => apiFetch(`/api/catch-photos/${id}`, { method: "DELETE" }),
  },
};
