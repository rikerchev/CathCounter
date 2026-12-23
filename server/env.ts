// Central place that reads every env var the server needs.
// Plain Node.js (no Deno) — works on any Node host: Render, Railway, Fly.io,
// a VPS, systemd, PM2, whatever. Loads server/.env via dotenv (see main.ts).

function required(name: string): string {
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `Missing required environment variable: ${name}. See .env.example.`,
    );
  }
  return v;
}

function optional(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

// v6.071 — without JWT_SECRET the sign-in tokens are signed with a value that is public (it is in this file): anybody could then forge a token for
// any account. The server does not refuse to start (that would take the site down at once) but says so loudly in the logs of every cold start.
if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === "dev-insecure-secret-change-me" || secret.length < 24) {
    console.error("[SECURITY] JWT_SECRET is missing, default or shorter than 24 characters - set a long random value in the environment variables NOW (every sign-in token can be forged otherwise).");
  }
}

export const env = {
  // --- core ---
  PORT: Number(optional("PORT", "8787")),
  PUBLIC_APP_URL: optional("PUBLIC_APP_URL", "http://localhost:5173"),
  // Public URL of THIS API server. Set this explicitly on most hosts (Render,
  // Railway, ...) — they terminate TLS at a proxy in front of the container,
  // so the request the app actually sees looks like plain HTTP and the
  // catch-photos URL-building code can't reliably auto-detect "https"
  // otherwise. Leave empty only for local dev.
  PUBLIC_API_URL: optional("PUBLIC_API_URL"),
  JWT_SECRET: optional("JWT_SECRET", "dev-insecure-secret-change-me"),

  // --- database ---
  get DATABASE_URL() {
    return required("DATABASE_URL");
  },

  // --- google oauth (social login) ---
  GOOGLE_CLIENT_ID: optional("GOOGLE_CLIENT_ID"),
  GOOGLE_CLIENT_SECRET: optional("GOOGLE_CLIENT_SECRET"),
  GOOGLE_REDIRECT_URI: optional(
    "GOOGLE_REDIRECT_URI",
    "http://localhost:8787/api/auth/google/callback",
  ),

  // --- email (SMTP — any provider: your own mail server, a free-tier
  // transactional sender like Brevo/SMTP2GO, or even Gmail SMTP for testing) ---
  SMTP_HOST: optional("SMTP_HOST"),
  SMTP_PORT: optional("SMTP_PORT", "587"),
  SMTP_SECURE: optional("SMTP_SECURE", "false"), // "true" for port 465 (implicit TLS)
  SMTP_USER: optional("SMTP_USER"),
  SMTP_PASSWORD: optional("SMTP_PASSWORD"),
  EMAIL_FROM: optional("EMAIL_FROM", "CatchCount <noreply@catchcount.app>"),

  // --- llm (stubbed unless a key is supplied) ---
  LLM_PROVIDER: optional("LLM_PROVIDER", "none"), // "anthropic" | "openai" | "none"
  LLM_API_KEY: optional("LLM_API_KEY"),

  // --- keep-alive cron (server/router.ts /api/cron/keep-alive) ---
  // Not required. If set, Vercel Cron automatically sends it back as
  // "Authorization: Bearer <value>" on the scheduled request, and the
  // endpoint checks it. Left empty, the endpoint just accepts any request —
  // acceptable since all it does is run a trivial read-only query.
  CRON_SECRET: optional("CRON_SECRET"),

  // --- v7.031 timer push (server/lib/pushSchedule.ts, POST /api/push/due): the secret that Supabase Cron sends as "Authorization: Bearer <value>".
  // Without it /api/push/due answers 503 (nothing is sent). A long random value, only in Vercel and in the SQL of the Supabase cron job.
  PUSH_CRON_SECRET: optional("PUSH_CRON_SECRET"),

  // --- v6.083 phone number check (server/lib/phoneLookup.ts): OPTIONAL online check of a new phone number with Veriphone (free key from veriphone.io,
  // 1 000 checks a month). Empty = only the offline check of the format. PHONE_LOOKUP_BLOCK=false = a number reported as not valid is only logged.
  PHONE_LOOKUP_KEY: optional("PHONE_LOOKUP_KEY"),
  PHONE_LOOKUP_BLOCK: optional("PHONE_LOOKUP_BLOCK", "true"),

  // --- weather (server/routes/weather.ts): WeatherAPI.com ---
  // Free key from weatherapi.com (100 000 calls/month). Without it /api/weather
  // answers 503 and the app uses its second source (MET Norway).
  WEATHERAPI_KEY: optional("WEATHERAPI_KEY"),
  // free plan: 3 days of forecast (incl. today), 1 day of past; raise with a bigger plan
  WEATHERAPI_FORECAST_DAYS: optional("WEATHERAPI_FORECAST_DAYS", "3"),
  WEATHERAPI_HISTORY_DAYS: optional("WEATHERAPI_HISTORY_DAYS", "1"),
};
