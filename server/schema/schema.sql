-- Auto-generated from base44/entities/*.jsonc — CatchCount self-hosted schema
-- Generated once; edit the resulting migration by hand from here on, this is not re-run automatically.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,                 -- NULL if the account only ever used Google login
  google_id TEXT UNIQUE,
  full_name TEXT,
  -- Single "primary" role (kept for simple checks/back-compat) plus the
  -- multi-role array the frontend actually reads/writes (src/lib/roles.js) —
  -- a user can be e.g. both water_owner and advertiser at once.
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin','water_owner','advertiser')),
  roles TEXT[] NOT NULL DEFAULT '{}',
  country TEXT,
  menu_group_id UUID,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE otp_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,              -- 'verify_email' | 'password_reset'
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_otp_codes_email ON otp_codes(email);

-- Powers the in-app Setup Wizard (admin-only): lets an admin paste in
-- Google OAuth / S3 / Resend / Stripe / LLM credentials through the UI
-- instead of editing server/.env and restarting. DATABASE_URL and JWT_SECRET
-- can't live here (you need a DB connection before you can read this table),
-- so those two stay in .env — everything else can be set from either place,
-- with a value here taking priority (see server/lib/settings.ts).
CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ad_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  placement TEXT CHECK (placement IN ('all', 'home', 'session', 'log_catch', 'history', 'sessions', 'statistics', 'locations', 'personal_best', 'bait_inventory', 'water_bodies', 'competitions', 'sector_reservations', 'advertise', 'profile')) DEFAULT 'all',
  price_per_month DOUBLE PRECISION DEFAULT 0,
  country_pricing TEXT,
  is_available BOOLEAN DEFAULT TRUE,
  status TEXT CHECK (status IN ('available', 'rented')) DEFAULT 'available',
  -- Where the "advertise here" placeholder banner renders for this slot
  -- while it has no advertiser yet, and how much space it takes — same
  -- fields/values as custom_ads.banner_position/banner_size (v2.46), added
  -- v2.49 so an admin-defined, still-unrented slot shows up live on the
  -- site with the standard invite-to-advertise text instead of being
  -- invisible until someone actually rents it. See useEligibleAds.js.
  banner_position TEXT CHECK (banner_position IN ('top', 'bottom')) DEFAULT 'top',
  banner_size TEXT CHECK (banner_size IN ('compact', 'normal', 'large')) DEFAULT 'normal',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ad_slots_created_by ON ad_slots(created_by_id);

CREATE TABLE ad_slot_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ad_slot_id TEXT,
  ad_slot_name TEXT,
  placement TEXT,
  advertiser_email TEXT,
  advertiser_name TEXT,
  ad_title TEXT,
  ad_description TEXT,
  ad_cta TEXT,
  website_url TEXT,
  logo_url TEXT,
  ad_logo_size TEXT CHECK (ad_logo_size IN ('16x16', '32x16', '48x16', 'auto')) DEFAULT 'auto',
  ad_bg_class TEXT DEFAULT 'bg-gradient-to-r from-cyan-600 to-blue-600',
  ad_text_class TEXT DEFAULT 'text-white',
  months INTEGER DEFAULT 1,
  additional_info TEXT,
  price_per_month DOUBLE PRECISION,
  total_price DOUBLE PRECISION,
  countries TEXT,
  country_pricing TEXT,
  country_content TEXT,
  status TEXT CHECK (status IN ('pending', 'approved', 'rejected', 'paid', 'cancelled')) DEFAULT 'pending',
  checkout_url TEXT,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ad_slot_requests_created_by ON ad_slot_requests(created_by_id);

CREATE TABLE app_languages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT,
  name TEXT,
  native_name TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  sort_order INTEGER DEFAULT 0,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_app_languages_created_by ON app_languages(created_by_id);

CREATE TABLE baits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  category TEXT CHECK (category IN ('rod', 'groundbait', 'bait', 'hook', 'line', 'feeder', 'other')) DEFAULT 'bait',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_baits_created_by ON baits(created_by_id);

CREATE TABLE base_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  category TEXT CHECK (category IN ('groundbait', 'bait')) DEFAULT 'groundbait',
  brand TEXT,
  shop_url TEXT,
  image_url TEXT,
  description TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  sort_order INTEGER DEFAULT 0,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_base_items_created_by ON base_items(created_by_id);

CREATE TABLE catches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rod INTEGER CHECK (rod IN ('1', '2', '3', '4', '5', '6', '7', '8', '9', '10')) DEFAULT 1,
  rod_model TEXT,
  bait TEXT,
  hook_size TEXT,
  line TEXT,
  feeder TEXT,
  feeder2 TEXT,
  feeder_basket TEXT,
  rig_details TEXT,
  distance TEXT,
  location TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  water_name TEXT,
  duration INTEGER DEFAULT 0,
  weight DOUBLE PRECISION,
  photo_url TEXT,
  species TEXT,
  air_temperature DOUBLE PRECISION,
  cloudiness TEXT CHECK (cloudiness IN ('clear', 'partly_cloudy', 'cloudy', 'overcast')),
  wind_speed DOUBLE PRECISION,
  notes TEXT,
  date TEXT,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_catches_created_by ON catches(created_by_id);

-- Catch photos are stored directly in the database (BYTEA) instead of an
-- external object store (S3/R2/B2/...) — no separate paid file-storage
-- account is needed. The client compresses every photo to roughly
-- 100-150KB before upload (src/lib/imageCompression.js) specifically so a
-- large number of catches still fit inside a free-tier Postgres database
-- (e.g. Supabase's free plan). catches.photo_url holds the URL
-- (/api/catch-photos/:id) that serves the bytes below.
CREATE TABLE catch_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  data BYTEA NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_catch_photos_created_by ON catch_photos(created_by_id);

CREATE TABLE competitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  water_body_id TEXT,
  water_body_name TEXT,
  title TEXT,
  -- v2.83: was CHECK (fishing_type IN (...)) — dropped (see the v2.83 ALTER
  -- block near the bottom of this file) so the organizer can type any text
  -- instead of picking from a fixed list. Shown here without the CHECK, for
  -- a fresh database; existing databases need the migration to drop it.
  fishing_type TEXT DEFAULT 'feeder',
  max_participants INTEGER DEFAULT 20,
  max_reserves INTEGER DEFAULT 5,
  conditions TEXT,
  prize_fund TEXT,
  fee DOUBLE PRECISION DEFAULT 0,
  date TEXT,
  registration_deadline TEXT,
  status TEXT CHECK (status IN ('open', 'closed', 'completed', 'cancelled')) DEFAULT 'open',
  -- v2.83: JSON-encoded sectors. v2.84: each sector holds its own list of
  -- individually named/numbered boxes: [{name, boxes: [...]}, ...] — see
  -- the matching column comment in server/schema/entities.generated.ts.
  sectors_config TEXT,
  -- v2.87: how many rounds ("манш") this competition is fished over. NULL/
  -- unset reads as 1 (a single overall weigh-in) client-side.
  rounds_count INTEGER,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_competitions_created_by ON competitions(created_by_id);

CREATE TABLE competition_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id TEXT,
  participant_name TEXT,
  participant_phone TEXT,
  slot_type TEXT CHECK (slot_type IN ('main', 'reserve')) DEFAULT 'main',
  payment_status TEXT CHECK (payment_status IN ('pending', 'paid', 'transferred')) DEFAULT 'pending',
  status TEXT CHECK (status IN ('active', 'cancelled')) DEFAULT 'active',
  -- v2.83: set by the organizer's "draw lots" action — see the matching
  -- column comments in server/schema/entities.generated.ts. v2.84:
  -- assigned_box is TEXT (was INTEGER) — boxes now carry organizer-chosen
  -- labels, not just an auto-numbered sequence.
  assigned_sector TEXT,
  assigned_box TEXT,
  -- v2.87: JSON-encoded per-round catch weight in kg, e.g. "[12.5,null,8.3]"
  -- — see the matching column comment in server/schema/entities.generated.ts.
  catch_results TEXT,
  -- v3.69: companion "Кантарни риби" per-round array + manual-placement flag
  -- — see the matching column comments in server/schema/entities.generated.ts.
  catch_results_scale TEXT,
  box_manual BOOLEAN DEFAULT FALSE,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_competition_registrations_created_by ON competition_registrations(created_by_id);

CREATE TABLE custom_ads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT,
  description TEXT,
  cta TEXT,
  link TEXT,
  logo_url TEXT,
  logo_size TEXT CHECK (logo_size IN ('16x16', '32x16', '48x16', 'auto')) DEFAULT 'auto',
  -- v3.26 — one or more approved merchants (water_bodies/venues) attached to
  -- this banner by an admin (CustomAds.jsx "Търговци в банера"). JSON array
  -- of denormalized snapshots taken at attach time —
  -- [{type, id, name, logo_url, logo_size}, ...], in rotation order — same
  -- JSON-in-TEXT pattern as country_content/language_content below, so the
  -- ad-rendering hot path never needs an extra fetch. See the ALTER TABLE
  -- note near the bottom of this file for existing databases, and
  -- src/components/AdBannerItem.jsx for the rotation-resolution logic.
  merchants TEXT,
  -- Rotation interval in MINUTES regardless of the UI unit picked
  -- (minute/hour/day); unused when merchants has 0 or 1 entries.
  merchant_rotation_minutes INTEGER,
  bg_class TEXT DEFAULT 'bg-gradient-to-r from-cyan-600 to-blue-600',
  text_class TEXT DEFAULT 'text-white',
  is_active BOOLEAN DEFAULT TRUE,
  placement TEXT CHECK (placement IN ('all', 'home', 'session', 'log_catch', 'history', 'sessions', 'statistics', 'locations', 'personal_best', 'bait_inventory', 'water_bodies', 'competitions', 'sector_reservations', 'advertise', 'profile')) DEFAULT 'all',
  sort_order INTEGER DEFAULT 0,
  -- Where this banner renders, and how much space it takes — added v2.46 so
  -- several banners can be active on the same placement at once, stacked
  -- with a gap between them, instead of only ever one banner per page.
  banner_position TEXT CHECK (banner_position IN ('top', 'bottom')) DEFAULT 'top',
  banner_size TEXT CHECK (banner_size IN ('compact', 'normal', 'large')) DEFAULT 'normal',
  ad_slot_id TEXT,
  advertiser_id TEXT,
  countries TEXT DEFAULT 'all',
  country_content TEXT,
  language_content TEXT,
  -- Which app UI language(s) this ad is targeted to ("all", or a
  -- comma-separated list like "bg,ru"). Added in v2.30 so the same
  -- placement can carry a different sponsor per language — see the
  -- `ALTER TABLE` note near the bottom of this file for existing databases.
  languages TEXT DEFAULT 'all',
  status TEXT CHECK (status IN ('active', 'pending_review')) DEFAULT 'active',
  -- Billing period / renewal notices, added v2.38 — see the ALTER TABLE
  -- note near the bottom of this file for existing databases, and
  -- src/lib/adBilling.js for the proration rule and src/pages/CustomAds.jsx
  -- / server/routes/adRenewals.ts for how they're used.
  advertiser_email TEXT,
  starts_at TEXT,
  duration_months INTEGER,
  expires_at TEXT,
  renewal_notice_sent BOOLEAN DEFAULT FALSE,
  expiry_notice_sent BOOLEAN DEFAULT FALSE,
  -- v3.67 — third, more urgent notice fired ~24h before expires_at (see the
  -- ALTER TABLE note near the bottom of this file and adRenewals.ts).
  final_notice_sent BOOLEAN DEFAULT FALSE,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_custom_ads_created_by ON custom_ads(created_by_id);
CREATE INDEX idx_custom_ads_expires_at ON custom_ads(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE menu_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  description TEXT,
  menu_items TEXT,
  status TEXT CHECK (status IN ('active', 'inactive')) DEFAULT 'active',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_menu_groups_created_by ON menu_groups(created_by_id);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT,
  type TEXT CHECK (type IN ('competition', 'system', 'info')) DEFAULT 'info',
  title TEXT,
  message TEXT,
  link TEXT,
  read BOOLEAN DEFAULT FALSE,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_created_by ON notifications(created_by_id);

CREATE TABLE role_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_role TEXT CHECK (requested_role IN ('water_owner', 'advertiser', 'admin')),
  user_email TEXT,
  user_name TEXT,
  reason TEXT,
  status TEXT CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_role_requests_created_by ON role_requests(created_by_id);

CREATE TABLE sector_availabilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  water_body_id TEXT,
  water_body_name TEXT,
  date TEXT,
  end_date TEXT,
  total_sectors INTEGER DEFAULT 10,
  fee_per_person DOUBLE PRECISION DEFAULT 0,
  status TEXT CHECK (status IN ('open', 'closed')) DEFAULT 'open',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sector_availabilities_created_by ON sector_availabilities(created_by_id);

CREATE TABLE sector_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  water_body_id TEXT,
  water_body_name TEXT,
  availability_id TEXT,
  date TEXT,
  sector_number INTEGER,
  reserved_by_name TEXT,
  reserved_by_phone TEXT,
  arrival_time TEXT,
  fee DOUBLE PRECISION DEFAULT 0,
  payment_status TEXT CHECK (payment_status IN ('pending', 'paid', 'refunded')) DEFAULT 'pending',
  status TEXT CHECK (status IN ('active', 'cancelled')) DEFAULT 'active',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sector_reservations_created_by ON sector_reservations(created_by_id);

CREATE TABLE session_syncs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_data TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  device_id TEXT,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_session_syncs_created_by ON session_syncs(created_by_id);

CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_reference_id TEXT,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  status TEXT CHECK (status IN ('active', 'canceled', 'past_due', 'incomplete')) DEFAULT 'incomplete',
  current_period_end TEXT,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_subscriptions_created_by ON subscriptions(created_by_id);

CREATE TABLE translations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT,
  values TEXT DEFAULT '{}',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_translations_created_by ON translations(created_by_id);

CREATE TABLE user_inventories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name TEXT,
  category TEXT CHECK (category IN ('groundbait', 'bait', 'rod', 'hook', 'line', 'feeder', 'other')) DEFAULT 'bait',
  brand TEXT,
  quantity DOUBLE PRECISION DEFAULT 0,
  unit TEXT CHECK (unit IN ('g', 'kg', 'pcs', 'ml', 'l')) DEFAULT 'g',
  description TEXT,
  shop_url TEXT,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_user_inventories_created_by ON user_inventories(created_by_id);

CREATE TABLE water_bodies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  owner_name TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  location TEXT,
  country TEXT,
  region TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  usage_conditions TEXT,
  fish_population TEXT,
  max_depth DOUBLE PRECISION,
  capacity TEXT,
  fee_per_person DOUBLE PRECISION DEFAULT 0,
  iban TEXT,
  logo_url TEXT,
  status TEXT CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_water_bodies_created_by ON water_bodies(created_by_id);

-- Leftover from the (now removed) Stripe Connect payout flow — no code
-- reads or writes this column anymore. Kept only so an already-migrated
-- database doesn't need a destructive column drop; safe to ignore or drop
-- yourself later.
ALTER TABLE water_bodies ADD COLUMN stripe_account_id TEXT;

-- v2.30: per-language ad targeting (custom_ads.languages) — run this once
-- against an existing database that was created before this column was
-- added above.
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS languages TEXT DEFAULT 'all';

-- v2.38: billing period / renewal notices (custom_ads) — run this once
-- against an existing database that was created before these columns were
-- added above. Safe to re-run.
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS advertiser_email TEXT;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS starts_at TEXT;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS duration_months INTEGER;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS expires_at TEXT;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS renewal_notice_sent BOOLEAN DEFAULT FALSE;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS expiry_notice_sent BOOLEAN DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_custom_ads_expires_at ON custom_ads(expires_at) WHERE expires_at IS NOT NULL;

-- v2.46: banner stacking position (top/bottom) and size — run this once
-- against an existing database that was created before these columns
-- existed (custom_ads). Safe to re-run.
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS banner_position TEXT DEFAULT 'top';
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS banner_size TEXT DEFAULT 'normal';

-- v2.49: same banner_position/banner_size fields on ad_slots, so a
-- still-unrented slot's "advertise here" placeholder banner can use the
-- admin's chosen position/size instead of always defaulting to top/normal.
-- Safe to re-run.
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS banner_position TEXT DEFAULT 'top';
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS banner_size TEXT DEFAULT 'normal';

-- v2.68: QR referral/sharing system (Табло → "Покани приятел") — grants
-- stacking, capped, ad-free premium time to both the person who shares
-- their invite QR/link and the person who scans it and registers. Safe to
-- re-run. This is applied automatically by the "Приложи обновление" button
-- in Admin → Настройка → База данни (server/routes/adminMigrations.ts) —
-- there is no need to run this file by hand for this version; it is kept
-- here only as the documented reference copy, same as every entry above.
ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_until TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT referrals_no_self_referral CHECK (referrer_id <> referred_id)
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer_id ON referrals(referrer_id);

-- v2.69: brochure QR codes for "Търговци" (Водоеми + Търговски обекти) —
-- a printed brochure's QR encodes a specific merchant (water body or
-- commercial venue) directly (no GPS/location guessing). When someone
-- registers through it, that ONE merchant can earn free banner-advertising
-- time (bonus_days_per_referral, applied to linked_custom_ad_id — both 0/
-- unset by default, i.e. no banner, until the owner/admin configures them
-- in Търговци → Водоеми / Търговски обекти). Safe to re-run. Applied via
-- the same "Приложи обновление" admin button as v2.68 — see
-- server/routes/adminMigrations.ts.
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS bonus_days_per_referral INTEGER NOT NULL DEFAULT 0;
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS linked_custom_ad_id UUID REFERENCES custom_ads(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS venues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  address TEXT,
  bonus_days_per_referral INTEGER NOT NULL DEFAULT 0,
  linked_custom_ad_id UUID REFERENCES custom_ads(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_venues_created_by ON venues(created_by_id);

-- One row per NEW ACCOUNT that ever redeemed a merchant brochure QR (see
-- server/routes/merchantReferrals.ts) — referred_id UNIQUE makes it
-- one-time, merchant_type/merchant_id together say which water body or
-- venue gets the credit (and the bonus banner days, if any are configured).
CREATE TABLE IF NOT EXISTS merchant_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_type TEXT NOT NULL CHECK (merchant_type IN ('water_body', 'venue')),
  merchant_id UUID NOT NULL,
  referred_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_merchant_referrals_merchant ON merchant_referrals(merchant_type, merchant_id);

-- v2.71: public-facing contact/branding fields for a commercial venue — the
-- new "Търговски обекти" browse menu (src/pages/CommercialVenues.jsx, public,
-- analogous to "Водоеми"/water_bodies) shows these so an angler can actually
-- contact a venue or visit its site, not just see its name. All optional —
-- a venue created before this migration (or without these filled in) simply
-- shows without that row on its card. Same names as the equivalent
-- water_bodies columns (contact_phone, contact_email, logo_url) on purpose.
-- Safe to re-run. Applied via the same "Приложи обновление" admin button —
-- see server/routes/adminMigrations.ts.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS contact_phone TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS contact_email TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS website TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- v2.77: commercial venues now go through the same admin-approval workflow
-- as water bodies (see AdminTraders.jsx, the merged "Търговци" admin
-- screen). DEFAULT 'approved' (not 'pending') so every already-live venue
-- stays visible on /commercial-venues without needing re-approval — new
-- venues are created with an explicit status: "pending" by the client
-- (MerchantRequest.jsx). Safe to re-run. Applied via the same "Приложи
-- обновление" admin button as v2.68/v2.69/v2.71 — see
-- server/routes/adminMigrations.ts.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS status TEXT CHECK (status IN ('pending','approved','rejected')) NOT NULL DEFAULT 'approved';

-- v2.80: snapshot of the logged-in account's email at the moment of a
-- competition registration (participant_name is free-typed and can name
-- someone else, e.g. a family member) — lets the organizer's participant
-- list (WaterBodyManagement.jsx, "Участници" dialog + CSV export) always
-- trace a registration back to a real account. Never written to after
-- create. Safe to re-run. Applied via the same "Приложи обновление" admin
-- button as v2.68/v2.69/v2.71/v2.77 — see server/routes/adminMigrations.ts.
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS registered_by_email TEXT;

-- v2.83: (1) fishing_type on competitions becomes free text — drop its old
-- fixed-list CHECK constraint (auto-named by Postgres as
-- "<table>_<column>_check" since it was declared inline with no explicit
-- name). (2) sectors_config on competitions holds the organizer's named
-- sectors (JSON). (3) assigned_sector/assigned_box on
-- competition_registrations hold each participant's drawn box. v2.84:
-- assigned_box is created/kept as TEXT, not INTEGER — the ALTER COLUMN TYPE
-- block below defensively converts it if an earlier partial run of this
-- same migration already created it as INTEGER. Safe to re-run either way.
-- Applied via the same "Приложи обновление" admin button as
-- v2.68/v2.69/v2.71/v2.77/v2.80 — see server/routes/adminMigrations.ts.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'competitions' AND constraint_name = 'competitions_fishing_type_check'
  ) THEN
    ALTER TABLE competitions DROP CONSTRAINT competitions_fishing_type_check;
  END IF;
END $$;
ALTER TABLE competitions ADD COLUMN IF NOT EXISTS sectors_config TEXT;
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS assigned_sector TEXT;
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS assigned_box TEXT;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'competition_registrations' AND column_name = 'assigned_box' AND data_type <> 'text'
  ) THEN
    ALTER TABLE competition_registrations ALTER COLUMN assigned_box TYPE TEXT USING assigned_box::TEXT;
  END IF;
END $$;

-- v2.87: multi-round ("манш") catch-weight results. rounds_count on
-- competitions is how many rounds it's fished over (NULL/unset reads as 1
-- client-side). catch_results on competition_registrations is a
-- JSON-encoded array of that participant's per-round weight in kg — see the
-- matching column comments in server/schema/entities.generated.ts and
-- src/lib/competitionResults.js. Safe to re-run. Applied via the same
-- "Приложи обновление" admin button as the migrations above — see
-- server/routes/adminMigrations.ts.
ALTER TABLE competitions ADD COLUMN IF NOT EXISTS rounds_count INTEGER;
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS catch_results TEXT;

-- v2.90: list_order_at (ISO timestamp, set by the organizer's "edit
-- participant" dialog on every save) drives the participants list's
-- display order — see the matching column comment in
-- server/schema/entities.generated.ts. assigned_user_email is set only by
-- the dedicated reassign endpoint (server/routes/competitionRegistrations.ts),
-- never through the generic entity update path — a snapshot of which system
-- account a registration is currently assigned to, kept separate from
-- registered_by_email (who originally submitted it). Safe to re-run.
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS list_order_at TEXT;
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS assigned_user_email TEXT;

-- v2.96: box_labels on sector_availabilities is a JSON-encoded array of
-- custom box/sector names (string[]), mirroring the sectors_config box
-- naming already used by competitions since v2.84 — see src/lib/sectorLabels.js
-- and the matching column comment in server/schema/entities.generated.ts.
-- NULL/empty falls back to plain sequential numbering ("1".."total_sectors").
-- scheme_image_url on water_bodies is an uploaded reference photo/map of the
-- water body's layout (Postgres-backed storage via /api/catch-photos, same
-- mechanism as catch photos and ad logos — not the optional S3 integration).
-- sector_number on sector_reservations is widened from INTEGER to TEXT so it
-- can hold a chosen custom box label instead of only a numeric index — same
-- pattern as assigned_box on competition_registrations (v2.84 block above).
-- Safe to re-run. Applied via the same "Приложи обновление" admin button as
-- the migrations above — see server/routes/adminMigrations.ts.
ALTER TABLE sector_availabilities ADD COLUMN IF NOT EXISTS box_labels TEXT;
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS scheme_image_url TEXT;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'sector_reservations' AND column_name = 'sector_number' AND data_type <> 'text'
  ) THEN
    ALTER TABLE sector_reservations ALTER COLUMN sector_number TYPE TEXT USING sector_number::text;
  END IF;
END $$;

-- v2.97: "Връзка с нас" (Contact Us) — messages submitted by users, always
-- both stored here and emailed to the fixed site-owner address (see
-- server/routes/contact.ts). Safe to re-run. Applied via the same "Приложи
-- обновление" admin button as the migrations above.
CREATE TABLE IF NOT EXISTS contact_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contact_messages_user_id ON contact_messages(user_id);

-- v2.98: mandatory Terms & Conditions acceptance — NULL means never accepted
-- (blocks the app behind TermsGate.jsx, see server/routes/auth.ts's
-- "accept-terms" action and middleware/auth.ts). Safe to re-run. Applied via
-- the same "Приложи обновление" admin button as the migrations above.
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;

-- v3.03: the user's own phone number — collected at registration
-- (Register.jsx, right after the terms checkbox) or filled in later from
-- Profile.jsx, so an organizer always has a direct-contact option for
-- whoever registers for their competitions. Safe to re-run. Applied via the
-- same "Приложи обновление" admin button as the migrations above.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;

-- v3.04: named sector GROUPS (each with its own individually-labeled boxes)
-- for the general reservation system, same {name, boxes} JSON model as
-- Competition.sectors_config — see src/lib/sectorLabels.js's fallback chain
-- and src/lib/competitionSectors.js. Safe to re-run. Applied via the same
-- "Приложи обновление" admin button as the migrations above.
ALTER TABLE sector_availabilities ADD COLUMN IF NOT EXISTS sectors_config TEXT;

-- v3.06: free-text working hours on water bodies and commercial venues
-- (e.g. "06:00 - 20:00" or "Денонощно"), a per-opening working-hours
-- override on sector_availabilities (pre-filled from the water body's own,
-- editable per period), and a remembered last-used {name, boxes} sector/box
-- layout per water body (default_sectors_config, same JSON model as
-- sector_availabilities.sectors_config) so opening a new period pre-fills
-- the sector editor instead of resetting to a blank default every time. See
-- WaterBodyEditDialog.jsx, TraderVenues.jsx, WaterBodyManagement.jsx. Safe
-- to re-run. Applied via the same "Приложи обновление" admin button as the
-- migrations above.
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS working_hours TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS working_hours TEXT;
ALTER TABLE sector_availabilities ADD COLUMN IF NOT EXISTS working_hours TEXT;
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS default_sectors_config TEXT;

-- v3.11: free-text approximate arrival time on a sector reservation (e.g.
-- "около 10:00") — the water body owner's own explicit ask, so a customer
-- who simply plans to arrive later in the day doesn't get mistaken for a
-- no-show/cancelled reservation. Shown to the owner alongside the rest of
-- the reservation (WaterBodyManagement.jsx) and to the customer in their
-- own booking form (SectorReservations.jsx), and included in both emails
-- notify-sector-reservation sends. Safe to re-run. Applied via the same
-- "Приложи обновление" admin button as the migrations above.
ALTER TABLE sector_reservations ADD COLUMN IF NOT EXISTS arrival_time TEXT;

-- v3.26: admin-assigned merchant banner rotation. (1) logo_size on venues —
-- same enum custom_ads.logo_size already offers, so a venue's own logo can
-- keep its chosen aspect when it's later snapshotted into an ad banner (see
-- below). (2)+(3) on custom_ads: merchants is a JSON array of denormalized
-- merchant snapshots ([{type, id, name, logo_url, logo_size}, ...], in
-- rotation order) an admin attaches to a banner from CustomAds.jsx's
-- "Търговци в банера" section — not a live join, so the ad-rendering hot
-- path (every page load) never needs an extra fetch; merchant_rotation_minutes
-- is the rotation interval in minutes regardless of which UI unit
-- (minute/hour/day) the admin picked, unused when merchants has 0 or 1
-- entries. See src/components/AdBannerItem.jsx for the rotation-resolution
-- logic. Safe to re-run. Applied via the same "Приложи обновление" admin
-- button as the migrations above.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS logo_size TEXT CHECK (logo_size IN ('16x16', '32x16', '48x16', 'auto'));
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS merchants TEXT;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS merchant_rotation_minutes INTEGER;

-- v3.28: enables Postgres Row-Level Security on every public table, with no
-- policies attached to any of them. This is purely a defense-in-depth
-- closure of Supabase's automated "Table is publicly accessible" security
-- scan (server/db.ts connects with the project's own DATABASE_URL, i.e. the
-- default Supabase-provisioned "postgres" role, which OWNS every table
-- here — and a table owner is exempt from RLS by default whether or not RLS
-- is enabled on it, unless FORCE ROW LEVEL SECURITY is also set, which this
-- deliberately does NOT do). So this has zero effect on the app's own
-- queries (all of them go through server/db.ts as that owning role); all it
-- does is stop Supabase's own PostgREST/GraphQL auto-API (a separate,
-- unrelated access path this app has never used — no @supabase/supabase-js
-- client or anon key is ever shipped to the browser, see src/api/
-- base44Client.js) from being able to read/write these tables for anyone
-- who might otherwise reach it with just the project's public anon key.
-- Safe to re-run. Applied via the same "Приложи обновление" admin button as
-- the migrations above.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ad_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE ad_slot_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_languages ENABLE ROW LEVEL SECURITY;
ALTER TABLE baits ENABLE ROW LEVEL SECURITY;
ALTER TABLE base_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE catches ENABLE ROW LEVEL SECURITY;
ALTER TABLE catch_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE competitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE competition_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_ads ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE sector_availabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE sector_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_syncs ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE translations ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE water_bodies ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_messages ENABLE ROW LEVEL SECURITY;

-- v3.29: role_key marks a menu_groups row as the auto-managed system group
-- for a given role ("water_owner" = "Търговец"/"собственик на водоем" in the
-- UI, or "advertiser") — see server/lib/roleGroups.ts. NULL (the default)
-- for every ordinary, admin-created group; at most one row per role value
-- (enforced by the partial unique index below, so INSERT ... ON CONFLICT
-- (role_key) in adminMigrations.ts always finds/creates exactly one). The
-- two rows themselves, and backfilling any already-approved user into
-- theirs, are created by the "v3.29-role-menu-groups" admin migration, not
-- here — this file only owns the schema, not seed data (see this file's own
-- header comment). Safe to re-run.
ALTER TABLE menu_groups ADD COLUMN IF NOT EXISTS role_key TEXT CHECK (role_key IN ('water_owner', 'advertiser'));
CREATE UNIQUE INDEX IF NOT EXISTS idx_menu_groups_role_key ON menu_groups(role_key) WHERE role_key IS NOT NULL;

-- v3.30: per-banner-slot ad SOURCE selection (Google AdSense / own ads /
-- partner-merchant ads — Admin → Рекламни слотове → per-zone "Източник"),
-- weighted merchant rotation by QR-code referral count, and rotation among
-- several own ads sharing one banner slot.
--
-- ad_slots.source_type: 'adsense' | 'custom' | 'merchant', default 'custom'
-- so every existing banner slot keeps today's exact behaviour (stack every
-- eligible custom_ads row) until an admin explicitly picks something else
-- for that exact placement+position in AdManagement.jsx. 'adsense' makes
-- that slot render a manual AdSense ad unit (adsense_ad_unit_id below)
-- instead of any custom_ads content; 'merchant' restricts that slot to only
-- custom_ads rows that have merchants attached (see v3.26), hiding plain
-- ads and the "advertise here" placeholder there.
--
-- ad_slots.adsense_ad_unit_id: the AdSense "Ad unit" ID (from the admin's
-- own AdSense account) to render in this slot when source_type='adsense' —
-- separate from the existing global ADSENSE_PUBLISHER_ID/ADSENSE_ENABLED
-- app_settings (server/lib/settings.ts), which still gate Google's
-- account-wide "Auto ads" script (src/components/AdSenseLoader.jsx); this
-- is what lets ONE specific slot show a manual AdSense unit instead of
-- relying on Auto ads' own free-form placement.
--
-- custom_ads.rotation_seconds: opt-in per-ad display duration, in seconds.
-- NULL/0 (default) = unchanged behaviour (this ad always shows, stacked
-- with any other ads sharing its placement+position). When 2+ active ads
-- sharing the exact same placement+position all have this set, they rotate
-- instead of stacking — each shown for its own configured number of
-- seconds in a repeating cycle (order = sort_order), switching
-- deterministically by wall-clock time so every visitor sees the same one
-- at a given moment, same "changes on next page load" rule as the existing
-- merchants-within-one-ad rotation (v3.26). See src/lib/adCache.js's
-- applyCustomAdRotation().
--
-- Safe to re-run.
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS source_type TEXT CHECK (source_type IN ('adsense', 'custom', 'merchant')) DEFAULT 'custom';
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS adsense_ad_unit_id TEXT;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS rotation_seconds INTEGER;

-- v3.31: adsense_ad_layout_key — Google's "Create ad unit" wizard hands out
-- two different code shapes depending on the unit type. A standard
-- "Display ad" unit's code is just `data-ad-format="auto"
-- data-full-width-responsive="true"` (what AdSenseSlot.jsx has always
-- rendered). An "In-feed ad" unit (styled to blend into a content feed —
-- which is arguably a closer match to a banner slot) instead carries
-- `data-ad-format="fluid"` plus a `data-ad-layout-key="..."` value that is
-- unique to that specific ad unit and has nothing to do with the
-- account-wide ADSENSE_PUBLISHER_ID. Without it, an in-feed unit's slot ID
-- alone renders nothing useful. NULL (default) = standard Display ad,
-- unchanged behaviour; set it only when the admin created an In-feed unit.
-- See src/components/AdSenseSlot.jsx and src/lib/adCache.js's resolveZone().
--
-- Safe to re-run.
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS adsense_ad_layout_key TEXT;

-- v3.44: merchant-banner live rotation — replaces v3.30's "weighted by
-- referral count, one winner picked every merchant_rotation_minutes"
-- mechanism for a 'merchant' source_type banner with: every attached
-- merchant that has had at least one QR-code referral in the last 3 days
-- gets an equal, flat MERCHANT_TURN_SECONDS-long turn (see
-- src/lib/adCache.js's MERCHANT_TURN_SECONDS = 10) in a REAL, live-ticking
-- client-side carousel (src/components/AdBannerItem.jsx) — no more winner
-- picked server-side by wall-clock bucket, and merchant_rotation_minutes is
-- retired (left in place, unused, for backward compatibility — see
-- server/routes/merchantReferrals.ts). A merchant with 0 referrals in the
-- rolling 3-day window is skipped entirely, not just shown less often (the
-- old MIN_SHARE guaranteed-minimum floor is gone). Deliberately a flat,
-- fixed duration for every eligible merchant (not proportional to referral
-- count) — a duration that scaled with count would let anyone watching the
-- banner back-calculate a merchant's exact referral count from how many
-- seconds it stays up, and that count has always been private (owner/admin
-- only, see the /stats endpoint) — see merchantReferrals.ts's own comment.
--
-- custom_ads.manual_items: a SECOND kind of item that can share the same
-- banner's live rotation alongside the merchant items above, entered
-- directly by the admin (not derived from an approved merchant) —
-- CustomAds.jsx's "Ръчно въведени реклами в банера" section. JSON array of
-- [{title, description, link, logo_url, logo_size, duration_value,
-- duration_unit}, ...], same JSON-in-TEXT pattern as `merchants` above; each
-- item's own admin-chosen duration (seconds/minutes/hours) is honored as-is
-- in the carousel, instead of the fixed 10s merchant items get. NULL/empty
-- = unchanged behaviour (no manual items on this banner).
--
-- venues.ad_description / venues.ad_link: optional ad-style content a
-- Commercial venue can supply at registration (MerchantRequest.jsx) or
-- later (TraderVenues.jsx) — the same kind of fields a manually-created
-- custom ad already has (title/description/link), so a venue attached to a
-- merchant banner (CustomAds.jsx) can show its own description and an
-- outbound link, not just its logo + name as before. Both optional; a venue
-- attached to a banner without these still falls back to logo + name only
-- and the standard /commercial-venues listing link, exactly as before this
-- migration. Only venues get these — water bodies keep their existing
-- logo-only banner content, unchanged, per the scope of this request.
--
-- Safe to re-run.
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS manual_items TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS ad_description TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS ad_link TEXT;

-- v3.45: own-content-in-carousel + plain language filters
--
-- custom_ads.own_content_duration_seconds: an attached merchant (v3.26) or
-- manual item (v3.44) no longer REPLACES this ad's own base content
-- (title/description/link/logo) — instead, whenever this ad has 1+
-- merchants and/or manual items, its own content becomes just one more item
-- in the SAME live carousel (src/components/AdBannerItem.jsx's
-- buildCarouselItems()), shown for this many seconds each time its turn
-- comes up. Deliberately a brand-new, separate field — NOT a reuse of
-- rotation_seconds above, which stays exactly what it always was (the
-- unrelated cross-ROW rotation between different custom_ads sharing one
-- placement+position, applyCustomAdRotation()). NULL/0 = falls back to the
-- app's default own-content turn length (10s, see AdBannerItem.jsx).
--
-- ad_slots.languages: "all" (default) or a comma-separated list of language
-- codes — same shape/semantics as the existing custom_ads.languages column
-- — deciding which menu languages this slot is even eligible to appear in.
-- Checked in AdManagement.jsx's slot form BEFORE placement, and enforced by
-- src/lib/adCache.js's findSlotForPosition()/resolveZone() (threaded lang
-- through from src/hooks/useEligibleAds.js). NULL/'all' = unchanged
-- behaviour (eligible for every language, as before this column existed).
--
-- Safe to re-run.
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS own_content_duration_seconds INTEGER;
ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS languages TEXT;

-- v3.50: water body owner's own website/Facebook link, plus switching the
-- water body logo field from a hand-typed URL to an actual upload — same
-- pair of changes TraderVenues.jsx already got for commercial venues (see
-- venues.website above, and TraderVenues.jsx's v3.23 comment for the logo
-- upload). water_bodies.logo_url itself already existed and was already
-- covered by photoGc.ts's REFERENCE_CHECKS as a safety net, so only the new
-- column is needed here. See WaterBodyEditDialog.jsx. Safe to re-run.
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS website TEXT;

-- v3.55: same logo_size enum venues.logo_size already got in v3.26 (see
-- that migration's own comment above) — water_bodies never had it, so a
-- water body's logo, once snapshotted into an ad banner (CustomAds.jsx's
-- snapshotMerchant(), keyed generically off whatever merchant object is
-- passed — no code change needed there for this to take effect), always
-- fell back to "auto" (AdBannerItem.jsx's LOGO_SIZE_CLASSES: unconstrained
-- up to max-h-24/max-w-full), which for a large source image forced the
-- WHOLE banner row to grow tall to fit it. See WaterBodyEditDialog.jsx for
-- the new size picker. Safe to re-run.
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS logo_size TEXT CHECK (logo_size IN ('16x16', '32x16', '48x16', 'auto'));

-- v3.61: venues.country — water_bodies already had a `country` column (set
-- via the required select in WaterBodyEditDialog.jsx), but venues never
-- had one at all, so "Търговски обекти" could never be filtered/shown by
-- country. Adds the same free-text ISO-3166 country code column to
-- `venues`, optional (unlike the water_bodies picker, this one is NOT
-- required — an existing venue with no country set simply won't match any
-- specific country filter, same as a water body with no logo just shows no
-- logo). Set at registration (MerchantRequest.jsx) and editable afterwards
-- (TraderVenues.jsx) via the same country <select> (src/lib/countries.js's
-- COUNTRY_GROUPS) WaterBodyEditDialog.jsx already uses. Powers the new
-- Country filter dropdown on CommercialVenues.jsx/WaterBodies.jsx. Safe to
-- re-run.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS country TEXT;

-- v3.67: custom_ads.final_notice_sent -- a THIRD renewal-cron notice, fired
-- ~24h before expires_at (see server/routes/adRenewals.ts), on top of the
-- existing 7-day-out and day-of notices from v2.38. Requested specifically
-- because a merchant's bonus-earned banner time (water_bodies/venues
-- .bonus_days_per_referral, extending THIS SAME expires_at by a few days
-- per QR referral -- see server/routes/merchantReferrals.ts's "redeem"
-- handler) can leave an ad with only a few days of runway total, so the
-- existing 7-day-out notice fires almost immediately and gives no genuine
-- day-before warning. Same idempotency-flag pattern as the other two --
-- reset to FALSE by CustomAds.jsx whenever the billing period changes.
-- Safe to re-run.
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS final_notice_sent BOOLEAN DEFAULT FALSE;

-- v3.69 — competition results split into two catch categories, plus a
-- manual-placement flag, for the new xlsx export/import of competition
-- results (src/lib/competitionExcel.js). catch_results_scale mirrors
-- catch_results exactly (same JSON-encoded per-round array of kg), but
-- tracks "Кантарни риби" (fish weighed on the scale immediately after
-- the catch and released right away) separately from catch_results
-- itself, which keeps its existing meaning of "Улов" (the keep-net
-- catch). src/lib/competitionResults.js's combinedResults() sums the
-- two for scoring -- see that module's own v3.69 comment. box_manual
-- marks assigned_sector/assigned_box as having come from the xlsx
-- import rather than the organizer's system draw (drawBoxes) -- shown
-- as a visible marker wherever a participant's box is displayed. Safe
-- to re-run.
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS catch_results_scale TEXT;
ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS box_manual BOOLEAN DEFAULT FALSE;

-- v3.91 — the brochure/poster logo CARD's own background color (the small
-- rounded card src/lib/brochure.js's drawLogoCard draws behind the logo on
-- a printed brochure/poster — unrelated to the ad-banner logo_size added in
-- v3.26/v3.55 above). A hex color string, or the literal string
-- "transparent" to skip the card entirely, for a logo that already has its
-- own transparent background (e.g. a vector/PNG logo). NULL/unset is
-- treated as white by drawLogoCard, so every existing water body/venue
-- keeps its exact prior look. See WaterBodyEditDialog.jsx/TraderVenues.jsx
-- and brochure.js's exported LOGO_BG_COLORS for the preset list. Safe to
-- re-run.
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS logo_bg_color TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS logo_bg_color TEXT;

-- v3.92 — the SAME logo card's own SIZE ("Увеличи размера на логото...
-- логото е много малко"), a separate axis from logo_bg_color's color above:
-- "normal" (the original, unchanged default), "large" or "xlarge". See
-- src/lib/brochure.js's exported LOGO_SCALES and A5_LOGO_SCALES/
-- POSTER_LOGO_SCALES for the exact pixel dimensions each step maps to.
-- NULL/unset behaves exactly like "normal", so every existing water
-- body/venue keeps its prior look. Safe to re-run.
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS brochure_logo_size TEXT CHECK (brochure_logo_size IN ('normal', 'large', 'xlarge'));
ALTER TABLE venues ADD COLUMN IF NOT EXISTS brochure_logo_size TEXT CHECK (brochure_logo_size IN ('normal', 'large', 'xlarge'));

-- v3.108 — one row per press of "Старт" (src/components/RodTimer.jsx's
-- handleStart), independent of whether that cast ever lands a fish or gets
-- cancelled -- see entities.generated.ts's RodCast and src/lib/sessions.js's
-- assignCastsToSessions() for how these get attributed back to a
-- (catch-based) session in the Sessions.jsx stats. A separate table rather
-- than a column on catches, since a cast very often never produces a catch
-- at all. Safe to re-run.
CREATE TABLE IF NOT EXISTS rod_casts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rod INTEGER CHECK (rod IN ('1', '2', '3', '4', '5', '6', '7', '8', '9', '10')) DEFAULT 1,
  date TEXT,
  created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rod_casts_created_by ON rod_casts(created_by_id);
CREATE INDEX IF NOT EXISTS idx_rod_casts_date ON rod_casts(date);
ALTER TABLE rod_casts ENABLE ROW LEVEL SECURITY;

-- v3.109 — fixes casts still piling onto an already-CLOSED session: the
-- live session's own start timestamp (sessionStore.js's
-- state.sessionStartTime) at the moment this cast was logged. Lets
-- assignCastsToSessions() (src/lib/sessions.js) refuse to attribute a cast
-- back to a catch from an earlier, already-closed live session even when
-- that catch is still within SESSION_GAP_MS of it. NULL on every cast
-- logged before this version, which keeps the old (unbounded) matching for
-- those specific rows rather than dropping them. Safe to re-run.
ALTER TABLE rod_casts ADD COLUMN IF NOT EXISTS session_start TEXT;

-- v3.120 — name of the water body (lake/reservoir/river/canal) a catch was
-- made at, looked up from OpenStreetMap by the client once online (see
-- src/lib/locationNames.js). Lets Statistics group catches by the water body
-- itself rather than by the nearest settlement, for state-owned water bodies
-- too (which are never registered/approved in water_bodies). Apply from
-- Admin → Настройка на интеграциите → "v3.120".
ALTER TABLE catches ADD COLUMN IF NOT EXISTS water_name TEXT;
-- v3.120 — second groundbait of the rod (catch.feeder2), for Statistics.
ALTER TABLE catches ADD COLUMN IF NOT EXISTS feeder2 TEXT;

-- v3.155 — feeder basket (хранилка) chosen in the rod timer (catch.feeder_basket).
ALTER TABLE catches ADD COLUMN IF NOT EXISTS feeder_basket TEXT;

-- v7.060 — the place where the bait landed, marked on the map (catch.cast_lat / cast_lng).
ALTER TABLE catches ADD COLUMN IF NOT EXISTS cast_lat DOUBLE PRECISION;
ALTER TABLE catches ADD COLUMN IF NOT EXISTS cast_lng DOUBLE PRECISION;

-- v7.062 — the place where the angler stood, marked by hand on the map (catch.stand_lat / stand_lng); the GPS stays in latitude / longitude.
ALTER TABLE catches ADD COLUMN IF NOT EXISTS stand_lat DOUBLE PRECISION;
ALTER TABLE catches ADD COLUMN IF NOT EXISTS stand_lng DOUBLE PRECISION;

-- v3.160 — the app language each user last used (updated by the app on login /
-- language change), shown in Admin → Управление на потребители and used to
-- pick the language of marketing / reminder e-mails. Apply from Admin →
-- Настройка на интеграциите → "v3.160".
ALTER TABLE users ADD COLUMN IF NOT EXISTS language TEXT;

-- v3.163 — when a user last signed in / last opened the app, shown in Admin →
-- Управление на потребители (planning of reminder e-mails). Added on demand by
-- the server too (server/lib/userActivity.ts); this is the same statement.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

-- v3.164 — visit statistics of the public pages (Admin → Посещаемост на сайта).
-- No personal data: path, language folder, referrer host, country, device class
-- and a per-day hash (see server/routes/analytics.ts). Also created on first use.
CREATE TABLE IF NOT EXISTS page_views (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  path TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'bg',
  ref_host TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT 'desktop',
  visitor_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_views_created_at ON page_views (created_at);
ALTER TABLE page_views ENABLE ROW LEVEL SECURITY;

-- v3.165 — users may switch the new-competition announcements off (Профил →
-- Известия за състезания or the unsubscribe link in the e-mail). Also added on demand
-- by the server (server/lib/competitionNotify.ts); this is the same statement.
ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_competitions BOOLEAN NOT NULL DEFAULT TRUE;

-- v3.166 — country (ISO code from the host geo header, never the IP) of the last
-- app start; used to send new-competition announcements only to the organizer's
-- country. Also added on demand by the server (server/lib/competitionNotify.ts).
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_country TEXT;

-- v3.173 — atmospheric pressure (hPa, sea level) of the catch. Also added on demand by
-- the server (server/routes/entities.ts); this is the same statement.
ALTER TABLE catches ADD COLUMN IF NOT EXISTS air_pressure DOUBLE PRECISION;

-- v3.174 — conditions saved with each catch: estimated/measured water temperature (C),
-- wind direction (degrees, where the wind comes from) and the pressure change over the
-- last 3 hours (hPa). Also added on demand by the server (server/routes/entities.ts).
ALTER TABLE catches ADD COLUMN IF NOT EXISTS water_temperature DOUBLE PRECISION;
ALTER TABLE catches ADD COLUMN IF NOT EXISTS wind_direction DOUBLE PRECISION;
ALTER TABLE catches ADD COLUMN IF NOT EXISTS pressure_trend DOUBLE PRECISION;

-- v4.025 -- "Собствени реклами" redesign: one title can show in SEVERAL menus
-- (placements = comma list, e.g. "session,statistics"; `placement` keeps the
-- first one for the legacy CHECK enum), ad_version = 2 marks ads created by the
-- new compact page (older ads are deactivated by the migration), and merchant
-- banner background / description / link live on the merchant itself.
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS placements TEXT;
ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS ad_version INTEGER;
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS ad_description TEXT;
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS ad_link TEXT;
ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS banner_bg TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS banner_bg TEXT;
