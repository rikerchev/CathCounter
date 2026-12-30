import { sql } from "../db.js";
import type { AuthUser } from "../middleware/auth.js";
import { isAdmin } from "../middleware/auth.js";
import { ROLE_GROUP_DEFAULTS, ROLE_GROUP_KEYS } from "../lib/roleGroups.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Small, self-serve alternative to `cd server && npm run migrate` for the
// non-technical, GitHub-Desktop-only workflow this app is normally deployed
// with: a code push (git) already ships automatically via Vercel, but a
// schema change historically needed someone to run server/scripts/migrate.mjs
// by hand against DATABASE_URL — a terminal step outside that workflow.
//
// Deliberately NOT "replay the whole of schema.sql": most of schema.sql's
// original CREATE TABLE statements have no IF NOT EXISTS, so re-running the
// full file against an already-set-up database fails immediately (and, since
// a multi-statement simple-query call is one implicit transaction, rolls
// back everything in that call — including any later, actually-new
// statements). Each entry below is instead its own tiny, hand-picked,
// 100% idempotent (IF NOT EXISTS / IF NOT EXISTS-only) statement set, safe
// to click more than once — see schema.sql's matching versioned comment for
// the documented, reference copy of the same SQL.
const MIGRATIONS: Record<string, { label: string; run: () => Promise<void> }> = {
  "v2.68-referrals": {
    label: "v2.68 — QR покани и premium без реклами",
    run: async () => {
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_until TIMESTAMPTZ`);
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS referrals (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          referred_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT referrals_no_self_referral CHECK (referrer_id <> referred_id)
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_referrals_referrer_id ON referrals(referrer_id)`);
    },
  },
  "v2.69-venues": {
    label: "v2.69 — Търговци: брошури и бонус реклами",
    run: async () => {
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS bonus_days_per_referral INTEGER NOT NULL DEFAULT 0`);
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS linked_custom_ad_id UUID REFERENCES custom_ads(id) ON DELETE SET NULL`);
      await sql.unsafe(`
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
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_venues_created_by ON venues(created_by_id)`);
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS merchant_referrals (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          merchant_type TEXT NOT NULL CHECK (merchant_type IN ('water_body', 'venue')),
          merchant_id UUID NOT NULL,
          referred_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_merchant_referrals_merchant ON merchant_referrals(merchant_type, merchant_id)`);
    },
  },
  "v2.71-venue-contact": {
    label: "v2.71 — Търговски обекти: контакти и лого",
    run: async () => {
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS contact_phone TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS contact_email TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS website TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS logo_url TEXT`);
    },
  },
  "v2.77-venue-status": {
    label: "v2.77 — Търговски обекти: одобрение от админ",
    run: async () => {
      // DEFAULT 'approved' (not 'pending', unlike water_bodies) — venues had
      // no approval step before this; defaulting existing rows to 'approved'
      // keeps every already-live venue visible on /commercial-venues without
      // needing manual re-approval. New venues are created with an explicit
      // status: "pending" by the client (MerchantRequest.jsx) regardless of
      // this column default.
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS status TEXT CHECK (status IN ('pending','approved','rejected')) NOT NULL DEFAULT 'approved'`);
    },
  },
  "v2.80-competition-registered-by": {
    label: "v2.80 — Записвания за състезания: акаунт на регистриралия",
    run: async () => {
      await sql.unsafe(`ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS registered_by_email TEXT`);
    },
  },
  "v2.83-competition-sectors-boxes": {
    label: "v2.83/2.84 — Състезания: свободен вид риболов, сектори/боксове, жребий",
    run: async () => {
      // Drop the old fixed-list CHECK on fishing_type so it accepts free
      // text. Auto-named by Postgres (inline CHECK, no explicit name).
      await sql.unsafe(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_schema = 'public' AND table_name = 'competitions' AND constraint_name = 'competitions_fishing_type_check'
          ) THEN
            ALTER TABLE competitions DROP CONSTRAINT competitions_fishing_type_check;
          END IF;
        END $$;
      `);
      await sql.unsafe(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS sectors_config TEXT`);
      await sql.unsafe(`ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS assigned_sector TEXT`);
      // v2.84 — assigned_box is TEXT, not INTEGER: boxes now carry
      // organizer-chosen labels, not just an auto-numbered sequence. The
      // ALTER COLUMN TYPE below defensively converts it if an earlier
      // partial run of this same migration id already created it as
      // INTEGER — safe/idempotent either way.
      await sql.unsafe(`ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS assigned_box TEXT`);
      await sql.unsafe(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'competition_registrations' AND column_name = 'assigned_box' AND data_type <> 'text'
          ) THEN
            ALTER TABLE competition_registrations ALTER COLUMN assigned_box TYPE TEXT USING assigned_box::TEXT;
          END IF;
        END $$;
      `);
    },
  },
  "v2.87-competition-results": {
    label: "v2.87 — Състезания: манши и тегло на улова",
    run: async () => {
      await sql.unsafe(`ALTER TABLE competitions ADD COLUMN IF NOT EXISTS rounds_count INTEGER`);
      await sql.unsafe(`ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS catch_results TEXT`);
    },
  },
  "v2.90-competition-registration-order": {
    label: "v2.90 — Записвания за състезания: пореден номер и назначаване на потребител",
    run: async () => {
      // v2.90 — list_order_at: see the matching column comment in
      // entities.generated.ts (drives the participant list's display
      // order). assigned_user_email: set only by the dedicated reassign
      // endpoint (server/routes/competitionRegistrations.ts), never
      // generically writable — a snapshot of which system account a
      // registration was manually assigned to, kept separate from
      // registered_by_email (who originally submitted it).
      await sql.unsafe(`ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS list_order_at TEXT`);
      await sql.unsafe(`ALTER TABLE competition_registrations ADD COLUMN IF NOT EXISTS assigned_user_email TEXT`);
    },
  },
  "v2.96-sector-box-labels-scheme-image": {
    label: "v2.96 — Именувани сектори/боксове за резервация + снимка на схема на водоема",
    run: async () => {
      // v2.96 — mirrors the v2.83/2.84 competition boxes model (named
      // labels, not just an auto-numbered range), applied here to the
      // GENERAL date-based reservation system (SectorAvailability/
      // SectorReservation, "Резервации" menu) instead of competitions.
      // box_labels: optional JSON string[] on SectorAvailability — when
      // absent (any row created before this version), the app falls back
      // to the legacy 1..total_sectors numbering, so nothing existing
      // breaks. sector_number moves from INTEGER to TEXT on
      // SectorReservation so a reservation can hold a custom label
      // ("VIP-1"), not just a number — existing integer values are cast to
      // their text form automatically. scheme_image_url: a photo of the
      // water body's own layout/map, uploaded once per water body (not per
      // date) from the same "Одобрени водоеми" screen the sectors/boxes are
      // declared from, shown to anyone reserving as a purely visual
      // reference — no coordinates/parsing, see src/lib/brochure.js's
      // UploadFile pattern (same underlying Postgres-backed photo storage
      // as catch photos and ad logos, not the optional S3 integration).
      await sql.unsafe(`ALTER TABLE sector_availabilities ADD COLUMN IF NOT EXISTS box_labels TEXT`);
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS scheme_image_url TEXT`);
      await sql.unsafe(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'sector_reservations' AND column_name = 'sector_number' AND data_type <> 'text'
          ) THEN
            ALTER TABLE sector_reservations ALTER COLUMN sector_number TYPE TEXT USING sector_number::text;
          END IF;
        END $$;
      `);
    },
  },
  "v2.97-contact-messages": {
    label: "v2.97 — Връзка с нас: съобщения от потребители",
    run: async () => {
      // See server/routes/contact.ts — every submission is both stored here
      // (so nothing is lost if the notification email fails/is delayed) and
      // emailed to the fixed site-owner address.
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS contact_messages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID REFERENCES users(id) ON DELETE SET NULL,
          email TEXT NOT NULL,
          phone TEXT NOT NULL,
          message TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_contact_messages_user_id ON contact_messages(user_id)`);
    },
  },
  "v2.98-terms-acceptance": {
    label: "v2.98 — Задължително приемане на общите условия",
    run: async () => {
      // NULL = never accepted yet — every account that existed before this
      // migration (and every Google sign-in, which has no registration-form
      // checkbox of its own) starts out NULL and is blocked behind
      // TermsGate.jsx (src/App.jsx) until they click through it once. See
      // middleware/auth.ts and routes/auth.ts's "accept-terms" action.
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ`);
    },
  },
  "v3.03-user-phone": {
    label: "v3.03 — Телефон на потребителя",
    run: async () => {
      // NULL on every account created before this — see Register.jsx (Name+
      // Phone shown right after the terms checkbox) and Profile.jsx (lets a
      // Google-OAuth account, or anyone who skipped it, fill it in later).
      // Used to auto-fill the phone field on a registrant's first
      // competition registration (Competitions.jsx) and gives the site
      // owner/organizers a direct-contact option per the mandatory phone-at-
      // registration request.
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT`);
    },
  },
  "v3.04-reservation-sectors-config": {
    label: "v3.04 — Резервации: именувани сектори и боксове",
    run: async () => {
      // Same {name, boxes} model as Competition.sectors_config (v2.83/2.84,
      // see src/lib/competitionSectors.js) — reused here so the general
      // (non-competition) reservation system can also have named sector
      // GROUPS, not just one flat list of boxes. See src/lib/sectorLabels.js
      // for the full fallback chain (sectors_config -> box_labels ->
      // sequential 1..total_sectors) that keeps every existing availability
      // working unchanged.
      await sql.unsafe(`ALTER TABLE sector_availabilities ADD COLUMN IF NOT EXISTS sectors_config TEXT`);
    },
  },
  "v3.06-venue-hours-and-sector-defaults": {
    label: "v3.06 — Работно време на обекти + запомнени сектори/боксове",
    run: async () => {
      // Free-text working hours (e.g. "06:00 - 20:00" or "Денонощно"),
      // shown publicly on water bodies (Competitions.jsx/
      // SectorReservations.jsx/WaterBodies.jsx) and commercial venues
      // (CommercialVenues.jsx). See WaterBodyEditDialog.jsx / TraderVenues.jsx.
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS working_hours TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS working_hours TEXT`);
      // Per-opening override for the water body's own working_hours above —
      // pre-filled from it when a new SectorAvailability is opened
      // (WaterBodyManagement.jsx), editable per period since a specific
      // opening (e.g. a holiday, a competition weekend) can run different
      // hours than usual. Shown to whoever reserves that period
      // (SectorReservations.jsx).
      await sql.unsafe(`ALTER TABLE sector_availabilities ADD COLUMN IF NOT EXISTS working_hours TEXT`);
      // Remembers the last-used {name, boxes} sector/box layout for a water
      // body (see src/lib/sectorLabels.js's stringifySectorsConfig), so
      // opening a NEW SectorAvailability pre-fills the sector editor
      // instead of resetting to a blank 10-box default every time — see
      // WaterBodyManagement.jsx's openSectorForm/createSectorAvailability.
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS default_sectors_config TEXT`);
    },
  },
  "v3.11-reservation-arrival-time": {
    label: "v3.11 — Резервации: ориентировъчен час на пристигане",
    run: async () => {
      // See the matching column comment in entities.generated.ts — a
      // no-show in the early morning shouldn't read as a cancelled
      // reservation to the water body owner when the customer simply
      // plans to arrive later that day.
      await sql.unsafe(`ALTER TABLE sector_reservations ADD COLUMN IF NOT EXISTS arrival_time TEXT`);
    },
  },
  "v3.26-merchant-banner-rotation": {
    label: "v3.26 — Размер на лого на обекти + завъртане на търговци в банер",
    run: async () => {
      // logo_size on venues — same enum custom_ads.logo_size already offers
      // (TraderVenues.jsx), so a venue's own logo keeps its chosen aspect
      // when later snapshotted into an ad banner below.
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS logo_size TEXT CHECK (logo_size IN ('16x16', '32x16', '48x16', 'auto'))`);
      // merchants: JSON array of denormalized merchant snapshots
      // ([{type, id, name, logo_url, logo_size}, ...], in rotation order)
      // an admin attaches to a banner from CustomAds.jsx's "Търговци в
      // банера" section — not a live join, so the ad-rendering hot path
      // (every page load) never needs an extra fetch. See
      // src/components/AdBannerItem.jsx for the rotation-resolution logic.
      await sql.unsafe(`ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS merchants TEXT`);
      // Rotation interval in MINUTES regardless of the UI unit picked
      // (minute/hour/day); unused when merchants has 0 or 1 entries.
      await sql.unsafe(`ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS merchant_rotation_minutes INTEGER`);
    },
  },
  "v3.28-enable-rls": {
    label: "v3.28 — Row-Level Security на всички таблици (заявка от Supabase)",
    run: async () => {
      // See the matching, fuller comment in schema.sql. Plain ENABLE (no
      // FORCE) — the DATABASE_URL role that server/db.ts always connects as
      // owns every one of these tables, and a table owner is exempt from
      // RLS regardless of this setting unless FORCE ROW LEVEL SECURITY is
      // also applied, which this intentionally never does. So this only
      // closes off Supabase's own PostgREST/GraphQL auto-API to these
      // tables; it changes nothing for the app itself.
      for (const table of RLS_TABLES) {
        await sql.unsafe(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      }
    },
  },
  "v3.29-role-menu-groups": {
    label: "v3.29 — Автоматични групи по роля (Рекламодатели / Търговци)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE menu_groups ADD COLUMN IF NOT EXISTS role_key TEXT CHECK (role_key IN ('water_owner', 'advertiser'))`);
      await sql.unsafe(`CREATE UNIQUE INDEX IF NOT EXISTS idx_menu_groups_role_key ON menu_groups(role_key) WHERE role_key IS NOT NULL`);
      // Seed the two system groups (see server/lib/roleGroups.ts for what
      // they start out with, and why). ON CONFLICT DO NOTHING: safe to
      // click again, never overwrites an admin's own edits to either group.
      //
      // v3.117 — deliberately loops over ROLE_GROUP_KEYS here, NOT
      // Object.entries(ROLE_GROUP_DEFAULTS): that object now also has a
      // third "user" entry (see roleGroups.ts), but THIS migration's own
      // ADD COLUMN above still only widens the CHECK constraint to
      // ('water_owner', 'advertiser') — inserting role_key='user' here
      // would violate it. The "user" group is seeded by its own
      // "v3.117-default-user-group" migration below instead, which widens
      // the constraint first.
      for (const roleKey of ROLE_GROUP_KEYS) {
        const def = ROLE_GROUP_DEFAULTS[roleKey];
        // role_key's unique index is PARTIAL (WHERE role_key IS NOT NULL,
        // since every ordinary admin-created group has role_key = NULL and
        // those must never conflict with each other). Postgres only infers
        // a partial index as the ON CONFLICT arbiter when the same WHERE
        // clause is repeated here — omitting it is what caused "there is no
        // unique or exclusion constraint matching the ON CONFLICT
        // specification" on the first click of this button.
        await sql`
          INSERT INTO menu_groups (name, description, menu_items, status, role_key)
          VALUES (${def.name}, ${def.description}, ${def.menuItems}, 'active', ${roleKey})
          ON CONFLICT (role_key) WHERE role_key IS NOT NULL DO NOTHING
        `;
      }
      // Backfill: anyone who ALREADY holds one of these roles from before
      // this migration existed, and has no menu group of their own picked
      // yet, is assigned to the matching role group now too — its starting
      // menu_items list is the exact same set of screens they already had
      // unrestricted access to (see roleGroups.ts's BASELINE_PATHS), so this
      // changes nothing about what they can actually see; it only brings
      // them under the same admin-editable group as everyone approved from
      // now on. Safe to re-run — only ever touches rows with menu_group_id
      // still NULL.
      await sql`
        UPDATE users SET menu_group_id = (SELECT id FROM menu_groups WHERE role_key = 'water_owner')
        WHERE menu_group_id IS NULL AND ('water_owner' = ANY(roles) OR role = 'water_owner')
      `;
      await sql`
        UPDATE users SET menu_group_id = (SELECT id FROM menu_groups WHERE role_key = 'advertiser')
        WHERE menu_group_id IS NULL AND ('advertiser' = ANY(roles) OR role = 'advertiser')
      `;
    },
  },
  "v3.30-ad-source-and-rotation": {
    label: "v3.30 — Източник на банер (AdSense/собствени/партньори) + ротация",
    run: async () => {
      await sql.unsafe(`ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS source_type TEXT CHECK (source_type IN ('adsense', 'custom', 'merchant')) DEFAULT 'custom'`);
      await sql.unsafe(`ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS adsense_ad_unit_id TEXT`);
      await sql.unsafe(`ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS rotation_seconds INTEGER`);
    },
  },
  "v3.31-adsense-infeed-layout-key": {
    label: "v3.31 — AdSense In-feed реклами (Ad layout key)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS adsense_ad_layout_key TEXT`);
    },
  },
  "v3.44-merchant-banner-live-rotation": {
    label: "v3.44 — Живо въртене на банер с търговци + ръчни реклами",
    run: async () => {
      await sql.unsafe(`ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS manual_items TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS ad_description TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS ad_link TEXT`);
    },
  },
  "v3.45-own-content-duration-and-language-filters": {
    label: "v3.45 — Собствено съдържание в ротацията + езикови филтри",
    run: async () => {
      await sql.unsafe(`ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS own_content_duration_seconds INTEGER`);
      await sql.unsafe(`ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS languages TEXT`);
    },
  },
  "v3.50-water-body-website": {
    label: "v3.50 — Водоеми: уебсайт/линк за връзка",
    run: async () => {
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS website TEXT`);
    },
  },
  "v3.55-water-body-logo-size": {
    label: "v3.55 — Водоеми: размер на логото",
    run: async () => {
      await sql.unsafe(
        `ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS logo_size TEXT CHECK (logo_size IN ('16x16', '32x16', '48x16', 'auto'))`
      );
    },
  },
  "v3.61-venue-country": {
    label: "v3.61 — Търговски обекти: държава",
    run: async () => {
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS country TEXT`);
    },
  },
  "v3.91-logo-bg-color": {
    label: "v3.91 — Водоеми/обекти: цвят на фона на логото в брошурата",
    run: async () => {
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS logo_bg_color TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS logo_bg_color TEXT`);
    },
  },
  "v3.92-brochure-logo-size": {
    label: "v3.92 — Водоеми/обекти: размер на логото в брошурата",
    run: async () => {
      await sql.unsafe(
        `ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS brochure_logo_size TEXT CHECK (brochure_logo_size IN ('normal', 'large', 'xlarge'))`
      );
      await sql.unsafe(
        `ALTER TABLE venues ADD COLUMN IF NOT EXISTS brochure_logo_size TEXT CHECK (brochure_logo_size IN ('normal', 'large', 'xlarge'))`
      );
    },
  },
  "v3.108-rod-casts": {
    label: "v3.108 — Отброяване на замятанията",
    run: async () => {
      // One row per press of "Старт" (src/components/RodTimer.jsx's
      // handleStart) — see the matching RodCast entity comment in
      // entities.generated.ts and schema.sql's own v3.108 reference copy.
      // A separate table, not a column on catches, since a cast very often
      // never produces a catch at all.
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS rod_casts (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          rod INTEGER CHECK (rod IN ('1', '2', '3', '4', '5', '6', '7', '8', '9', '10')) DEFAULT 1,
          date TEXT,
          created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_rod_casts_created_by ON rod_casts(created_by_id)`);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_rod_casts_date ON rod_casts(date)`);
      // Same RLS posture as every other table (v3.28) — a harmless no-op
      // for the app itself (see that migration's own comment), just keeps
      // this brand-new table from being the one exception Supabase's
      // auto-API can still see.
      await sql.unsafe(`ALTER TABLE rod_casts ENABLE ROW LEVEL SECURITY`);
    },
  },
  "v3.109-rod-cast-session-start": {
    label: "v3.109 — Отброяване на замятанията: нулиране след затваряне на сесия",
    run: async () => {
      // Fixes: closing a session and starting a new one at the same spot
      // kept piling new casts onto the OLD (closed) session as long as its
      // last catch was still within SESSION_GAP_MS — because
      // assignCastsToSessions() (src/lib/sessions.js) only ever looked for
      // the nearest catch in time, with no idea a session had been
      // explicitly closed in between. session_start — the LIVE session's
      // own start timestamp at the moment the cast was logged (see the
      // matching RodCast column comment in entities.generated.ts) — gives
      // it a hard lower bound: a cast can never attach to a catch that
      // predates the live session it was actually cast in.
      await sql.unsafe(`ALTER TABLE rod_casts ADD COLUMN IF NOT EXISTS session_start TEXT`);
    },
  },
  "v3.117-default-user-group": {
    label: "v3.117 — Автоматична група „Потребители\" за нови регистрации",
    run: async () => {
      // v3.29's role_key column only allowed 'water_owner'/'advertiser' in
      // its CHECK constraint — widen it to also allow 'user' before the
      // INSERT below. The constraint's exact name is looked up dynamically
      // (Postgres auto-names an inline-ADD-COLUMN CHECK, so hardcoding a
      // guessed name here would be fragile) rather than assumed — safe to
      // re-run, it just drops and recreates the same constraint each time.
      await sql.unsafe(`
        DO $$
        DECLARE
          con text;
        BEGIN
          SELECT conname INTO con
          FROM pg_constraint
          WHERE conrelid = 'menu_groups'::regclass
            AND contype = 'c'
            AND pg_get_constraintdef(oid) ILIKE '%role_key%';
          IF con IS NOT NULL THEN
            EXECUTE format('ALTER TABLE menu_groups DROP CONSTRAINT %I', con);
          END IF;
          EXECUTE 'ALTER TABLE menu_groups ADD CONSTRAINT menu_groups_role_key_check CHECK (role_key IN (''water_owner'', ''advertiser'', ''user''))';
        END $$;
      `);
      // Seed the system "Потребители" group (see server/lib/roleGroups.ts's
      // ROLE_GROUP_DEFAULTS.user for its starting name/description/menu
      // list) — same ON CONFLICT DO NOTHING pattern as v3.29's own seeding
      // above it, so clicking this again never overwrites an admin's own
      // edits to the group once it exists.
      //
      // Deliberately NO backfill of existing accounts here (unlike v3.29's
      // water_owner/advertiser backfill): the user's own request was to
      // group every NEW registration going forward, not to retroactively
      // move every already-existing plain account into a group it never
      // had — that's a separate decision the admin can make later by hand
      // if ever wanted (Admin → Потребители → Групи already lets a group
      // be assigned to any existing account manually).
      const def = ROLE_GROUP_DEFAULTS.user;
      await sql`
        INSERT INTO menu_groups (name, description, menu_items, status, role_key)
        VALUES (${def.name}, ${def.description}, ${def.menuItems}, 'active', 'user')
        ON CONFLICT (role_key) WHERE role_key IS NOT NULL DO NOTHING
      `;
    },
  },
  "v3.120-catch-water-name": {
    label: "v3.120 — Име на водоем и втора захранка към уловите",
    run: async () => {
      // Water body name (from OpenStreetMap) so Statistics can group catches
      // by the water body itself, including state-owned ones that are never
      // registered in water_bodies. See locationNames.js / catchPlaces.js.
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS water_name TEXT`);
      // The rod's second groundbait ("Захранка 2") — until now it was only
      // kept on the device (the server dropped the unknown field).
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS feeder2 TEXT`);
    },
  },
  "v3.166-user-last-country": {
    label: "v3.166 — Държава на потребителя по IP (users.last_country)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_country TEXT`);
    },
  },
  "v3.165-notify-competitions": {
    label: "v3.165 — Известия за състезания (users.notify_competitions)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_competitions BOOLEAN NOT NULL DEFAULT TRUE`);
    },
  },
  "v3.164-page-views": {
    label: "v3.164 — Посещаемост на публичните страници (page_views)",
    run: async () => {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS page_views (
          id BIGSERIAL PRIMARY KEY,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          path TEXT NOT NULL,
          lang TEXT NOT NULL DEFAULT 'bg',
          ref_host TEXT NOT NULL DEFAULT '',
          country TEXT NOT NULL DEFAULT '',
          device TEXT NOT NULL DEFAULT 'desktop',
          visitor_hash TEXT NOT NULL
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_page_views_created_at ON page_views (created_at)`);
      await sql.unsafe(`ALTER TABLE page_views ENABLE ROW LEVEL SECURITY`);
    },
  },
  "v3.163-user-last-login": {
    label: "v3.163 — Последен вход на потребителя (users.last_login_at / last_seen_at)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`);
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ`);
    },
  },
  "v3.160-user-language": {
    label: "v3.160 — Език на потребителя (users.language)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS language TEXT`);
    },
  },
  "v3.174-catch-conditions": {
    label: "v3.174 — Условия при улова: температура на водата, посока на вятъра, промяна на налягането",
    run: async () => {
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS water_temperature DOUBLE PRECISION`);
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS wind_direction DOUBLE PRECISION`);
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS pressure_trend DOUBLE PRECISION`);
    },
  },
  "v4.025-own-ads-redesign": {
    label: "v4.025 — Собствени реклами: много менюта, банер на търговеца (деактивира старите реклами)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS placements TEXT`);
      await sql.unsafe(`ALTER TABLE custom_ads ADD COLUMN IF NOT EXISTS ad_version INTEGER`);
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS ad_description TEXT`);
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS ad_link TEXT`);
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS banner_bg TEXT`);
      await sql.unsafe(`ALTER TABLE venues ADD COLUMN IF NOT EXISTS banner_bg TEXT`);
      // Старите реклами (ad_version IS NULL) се деактивират, за да се въведат
      // наново по новите правила. Безопасно при повторно изпълнение: новите
      // реклами имат ad_version = 2 и не се пипат.
      await sql.unsafe(
        `UPDATE custom_ads SET is_active = false, updated_at = now() WHERE ad_version IS NULL AND is_active = true`
      );
    },
  },
  "v3.173-catch-air-pressure": {
    label: "v3.173 — Атмосферно налягане на улова (catches.air_pressure)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS air_pressure DOUBLE PRECISION`);
    },
  },
  "v7.060-catch-cast-point": {
    label: "v7.060 — Място на хвърляне на улова (catches.cast_lat, cast_lng)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS cast_lat DOUBLE PRECISION`);
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS cast_lng DOUBLE PRECISION`);
    },
  },
  "v7.062-catch-stand-point": {
    label: "v7.062 — Къде стои ловецът, отбелязано на картата (catches.stand_lat, stand_lng)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS stand_lat DOUBLE PRECISION`);
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS stand_lng DOUBLE PRECISION`);
    },
  },
  "v3.155-catch-feeder-basket": {
    label: "v3.155 — Хранилка в таймера на въдицата (catches.feeder_basket)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE catches ADD COLUMN IF NOT EXISTS feeder_basket TEXT`);
    },
  },
  "v3.154-bait-feeder-category": {
    label: "v3.154 — Категория „Хранилка“ в Инвентар",
    run: async () => {
      // baits.category only allowed rod/groundbait/bait/hook/line/other — widen
      // the CHECK constraint to also allow 'feeder'. The constraint's name is
      // looked up (it was auto-named), safe to re-run.
      await sql.unsafe(`
        DO $$
        DECLARE
          con text;
        BEGIN
          SELECT conname INTO con
          FROM pg_constraint
          WHERE conrelid = 'baits'::regclass
            AND contype = 'c'
            AND pg_get_constraintdef(oid) ILIKE '%category%';
          IF con IS NOT NULL THEN
            EXECUTE format('ALTER TABLE baits DROP CONSTRAINT %I', con);
          END IF;
          EXECUTE 'ALTER TABLE baits ADD CONSTRAINT baits_category_check CHECK (category IN (''rod'', ''groundbait'', ''bait'', ''hook'', ''line'', ''feeder'', ''other''))';
        END $$;
      `);
    },
  },
  // v6.124 — prepayment of the reservations of a period (by days / always), set by the owner; the system cancels a reservation that is not marked
  // "paid" in time. Nothing is changed for the existing periods and reservations.
  "v6.124-reservation-prepay": {
    label: "v6.124 — Резервации: предплащане по график (срок за плащане, автоматично освобождаване)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE sector_availabilities ADD COLUMN IF NOT EXISTS prepay_config TEXT`);
      await sql.unsafe(`ALTER TABLE water_bodies ADD COLUMN IF NOT EXISTS default_prepay_config TEXT`);
      await sql.unsafe(`ALTER TABLE sector_reservations ADD COLUMN IF NOT EXISTS pay_required BOOLEAN`);
      await sql.unsafe(`ALTER TABLE sector_reservations ADD COLUMN IF NOT EXISTS pay_due_at TIMESTAMPTZ`);
      await sql.unsafe(`ALTER TABLE sector_reservations ADD COLUMN IF NOT EXISTS cancel_reason TEXT`);
    },
  },
  // v6.125 — subscription cards of a water (working days Monday to Friday): the kinds of cards the owner defines, the cards of the users and the
  // card a reservation was made with. New tables and one new column; nothing existing is changed.
  "v6.125-reservation-cards": {
    label: "v6.125 — Резервации: абонаментни карти (делнични, пон–пет)",
    run: async () => {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS reservation_card_types (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          water_body_id TEXT,
          name TEXT,
          description TEXT,
          price DOUBLE PRECISION DEFAULT 0,
          valid_days INTEGER DEFAULT 30,
          status TEXT DEFAULT 'active',
          created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS reservation_cards (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          water_body_id TEXT,
          card_type_id TEXT,
          card_type_name TEXT,
          holder_name TEXT,
          price DOUBLE PRECISION DEFAULT 0,
          valid_from TEXT,
          valid_to TEXT,
          status TEXT DEFAULT 'requested',
          payment_status TEXT DEFAULT 'pending',
          note TEXT,
          created_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_reservation_card_types_wb ON reservation_card_types(water_body_id)`);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_reservation_cards_wb ON reservation_cards(water_body_id)`);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_reservation_cards_user ON reservation_cards(created_by_id)`);
      await sql.unsafe(`ALTER TABLE reservation_card_types ENABLE ROW LEVEL SECURITY`);
      await sql.unsafe(`ALTER TABLE reservation_cards ENABLE ROW LEVEL SECURITY`);
      await sql.unsafe(`ALTER TABLE sector_reservations ADD COLUMN IF NOT EXISTS card_id TEXT`);
      await sql.unsafe(`CREATE INDEX IF NOT EXISTS idx_sector_reservations_card ON sector_reservations(card_id) WHERE card_id IS NOT NULL`);
    },
  },
  // v6.126 — subscription cards: a season card (the calendar year). Two new columns; nothing existing is changed.
  "v6.126-card-seasons": {
    label: "v6.126 — Абонаментни карти: сезонна карта (календарна година)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE reservation_card_types ADD COLUMN IF NOT EXISTS season BOOLEAN`);
      await sql.unsafe(`ALTER TABLE reservation_cards ADD COLUMN IF NOT EXISTS season_year INTEGER`);
    },
  },
  // v6.130 — one device for an ordinary user: the id of the current sign-in session of the account (the token carries it; a newer sign-in replaces it)
  "v6.130-single-device": {
    label: "v6.130 — Едно устройство за обикновените потребители (идентификатор на сесията)",
    run: async () => {
      await sql.unsafe(`ALTER TABLE users ADD COLUMN IF NOT EXISTS session_sid TEXT`);
    },
  },
  // v6.132 - the data of the owner of a water body (VAT status and rate), the frozen monthly reports of the commission, the events of Paypercut.
  // Separate tables on purpose: water_bodies is readable by every user, these are read only through the admin routes.
  "v6.132-billing": {
    label: "v6.132 - Комисиони и Paypercut: данни на собствениците, месечни отчети, събития",
    run: async () => {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS water_body_billing (
          water_body_id TEXT PRIMARY KEY,
          legal_name TEXT,
          eik TEXT,
          address TEXT,
          country TEXT,
          contact_name TEXT,
          billing_email TEXT,
          phone TEXT,
          vat_registered BOOLEAN,
          vat_no TEXT,
          vat_rate DOUBLE PRECISION,
          contract_no TEXT,
          contract_signed_at TEXT,
          online_pay_allowed BOOLEAN NOT NULL DEFAULT false,
          paypercut_account_id TEXT,
          notes TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS commission_reports (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          water_body_id TEXT NOT NULL,
          month TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'closed',
          invoice_no TEXT,
          vat_registered BOOLEAN,
          vat_rate DOUBLE PRECISION,
          reservations INTEGER NOT NULL DEFAULT 0,
          fee_cents BIGINT NOT NULL DEFAULT 0,
          commission_cents BIGINT NOT NULL DEFAULT 0,
          lines JSONB NOT NULL DEFAULT '[]'::jsonb,
          closed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (water_body_id, month)
        )
      `);
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS paypercut_events (
          id BIGSERIAL PRIMARY KEY,
          event_id TEXT,
          delivery_id TEXT,
          type TEXT,
          account TEXT,
          livemode BOOLEAN,
          verified BOOLEAN NOT NULL DEFAULT false,
          payload JSONB,
          received_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await sql.unsafe(`CREATE UNIQUE INDEX IF NOT EXISTS ux_paypercut_events_event ON paypercut_events (event_id) WHERE event_id IS NOT NULL`);
      await sql.unsafe(`ALTER TABLE water_body_billing ENABLE ROW LEVEL SECURITY`);
      await sql.unsafe(`ALTER TABLE commission_reports ENABLE ROW LEVEL SECURITY`);
      await sql.unsafe(`ALTER TABLE paypercut_events ENABLE ROW LEVEL SECURITY`);
    },
  },
  // v6.133 — the percent of the commission of CatchCount is set per water body (empty = 6%); a closed month keeps the percent it was closed with.
  "v6.133-commission-percent": {
    label: "v6.133 - Комисиона по водоем (процент за всеки водоем, по подразбиране 6%)",
    run: async () => {
      const t = await sql<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('water_body_billing', 'commission_reports')`;
      if ((t[0]?.n ?? 0) < 2) throw new Error("Първо приложете обновлението „v6.132 — Комисиони и Paypercut“.");
      await sql.unsafe(`ALTER TABLE water_body_billing ADD COLUMN IF NOT EXISTS commission_percent DOUBLE PRECISION`);
      await sql.unsafe(`ALTER TABLE commission_reports ADD COLUMN IF NOT EXISTS commission_percent DOUBLE PRECISION`);
    },
  },
  // v6.082 — a box can be reserved only once for a day (an active reservation): the database itself refuses a second one, so two requests
  // that arrive at the same moment cannot both pass the check of the code. Nothing is cancelled by this step: when there are already
  // double reservations it stops and says so (cancel the extra ones, then click again).
  "v6.082-unique-active-box": {
    label: "v6.082 — Един бокс не може да бъде резервиран два пъти за един ден (защита в базата)",
    run: async () => {
      const dup = await sql<{ water_body_id: string | null; d: string | null; b: string | null; n: number }[]>`
        SELECT water_body_id, left(date::text, 10) AS d, btrim(sector_number::text) AS b, count(*)::int AS n
        FROM sector_reservations WHERE status = 'active'
        GROUP BY 1, 2, 3 HAVING count(*) > 1 LIMIT 5
      `;
      if (dup.length > 0) {
        throw new Error(`Има двойно резервирани кутии (например ${dup.map((x) => `${x.d} бокс ${x.b}`).join(", ")}). Отменете излишните резервации и опитайте пак.`);
      }
      await sql.unsafe(`CREATE UNIQUE INDEX IF NOT EXISTS ux_sector_reservations_active_box ON sector_reservations (water_body_id, left(date::text, 10), btrim(sector_number::text)) WHERE status = 'active'`);
    },
  },
};

// Every public-schema table, kept as one list so the v3.28 migration's
// run() and its "applied" probe below can never drift out of sync with
// each other (see schema.sql for where each one was originally created).
const RLS_TABLES = [
  "users", "otp_codes", "app_settings", "ad_slots", "ad_slot_requests",
  "app_languages", "baits", "base_items", "catches", "catch_photos",
  "competitions", "competition_registrations", "custom_ads", "menu_groups",
  "notifications", "role_requests", "sector_availabilities",
  "sector_reservations", "session_syncs", "subscriptions", "translations",
  "user_inventories", "water_bodies", "referrals", "venues",
  "merchant_referrals", "contact_messages",
];

/**
 * GET  /api/admin/migrations         -> { [id]: { label, applied } } (admin only)
 * POST /api/admin/migrations/:id     -> applies it, { success: true } (admin only)
 *
 * "applied" is detected by probing for the thing the migration creates,
 * not by a separate ledger table — one less thing that can drift out of
 * sync with reality.
 */
export async function handleAdminMigrationsRoute(
  req: Request,
  path: string[],
  user: AuthUser | null,
): Promise<Response> {
  if (!isAdmin(user)) return json({ error: "Forbidden" }, 403);

  if (path.length === 0 && req.method === "GET") {
    const out: Record<string, { label: string; applied: boolean }> = {};
    for (const [id, m] of Object.entries(MIGRATIONS)) {
      let applied = false;
      if (id === "v2.68-referrals") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'premium_until'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.69-venues") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'water_bodies' AND column_name = 'bonus_days_per_referral'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.71-venue-contact") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'venues' AND column_name = 'website'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.77-venue-status") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'venues' AND column_name = 'status'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.80-competition-registered-by") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'competition_registrations' AND column_name = 'registered_by_email'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.83-competition-sectors-boxes") {
        // Checks assigned_box is TEXT specifically (not just present) so
        // this still shows "not applied" — safe to click again — if an
        // earlier partial run left it as the old INTEGER type (v2.84 fix).
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'competition_registrations' AND column_name = 'assigned_box' AND data_type = 'text'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.87-competition-results") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'competition_registrations' AND column_name = 'catch_results'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.90-competition-registration-order") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'competition_registrations' AND column_name = 'list_order_at'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.96-sector-box-labels-scheme-image") {
        // Checks sector_number is TEXT specifically (not just box_labels'
        // presence) so this stays "not applied" — safe to click again — if
        // an earlier partial run added box_labels/scheme_image_url but the
        // ALTER COLUMN TYPE step didn't complete.
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sector_reservations' AND column_name = 'sector_number' AND data_type = 'text'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.97-contact-messages") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'contact_messages'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v2.98-terms-acceptance") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'terms_accepted_at'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.03-user-phone") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'phone'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.04-reservation-sectors-config") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sector_availabilities' AND column_name = 'sectors_config'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.06-venue-hours-and-sector-defaults") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND (
            (table_name = 'water_bodies' AND column_name IN ('working_hours', 'default_sectors_config'))
             OR (table_name = 'venues' AND column_name = 'working_hours')
             OR (table_name = 'sector_availabilities' AND column_name = 'working_hours')
          )
        `;
        applied = (rows[0]?.n ?? 0) >= 4;
      }
      if (id === "v3.11-reservation-arrival-time") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sector_reservations' AND column_name = 'arrival_time'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.26-merchant-banner-rotation") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND (
            (table_name = 'venues' AND column_name = 'logo_size')
             OR (table_name = 'custom_ads' AND column_name IN ('merchants', 'merchant_rotation_minutes'))
          )
        `;
        applied = (rows[0]?.n ?? 0) >= 3;
      }
      if (id === "v3.28-enable-rls") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM pg_tables
          WHERE schemaname = 'public' AND rowsecurity = true
        `;
        applied = (rows[0]?.n ?? 0) >= RLS_TABLES.length;
      }
      if (id === "v3.29-role-menu-groups") {
        try {
          const rows = await sql<{ n: number }[]>`
            SELECT COUNT(*)::int AS n FROM menu_groups WHERE role_key IN ('water_owner', 'advertiser')
          `;
          applied = (rows[0]?.n ?? 0) >= 2;
        } catch {
          applied = false; // role_key column doesn't exist yet
        }
      }
      if (id === "v3.30-ad-source-and-rotation") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND (
            (table_name = 'ad_slots' AND column_name IN ('source_type', 'adsense_ad_unit_id'))
             OR (table_name = 'custom_ads' AND column_name = 'rotation_seconds')
          )
        `;
        applied = (rows[0]?.n ?? 0) >= 3;
      }
      if (id === "v3.31-adsense-infeed-layout-key") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'ad_slots' AND column_name = 'adsense_ad_layout_key'
        `;
        applied = (rows[0]?.n ?? 0) >= 1;
      }
      if (id === "v3.44-merchant-banner-live-rotation") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND (
            (table_name = 'custom_ads' AND column_name = 'manual_items')
             OR (table_name = 'venues' AND column_name IN ('ad_description', 'ad_link'))
          )
        `;
        applied = (rows[0]?.n ?? 0) >= 3;
      }
      if (id === "v3.45-own-content-duration-and-language-filters") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND (
            (table_name = 'custom_ads' AND column_name = 'own_content_duration_seconds')
             OR (table_name = 'ad_slots' AND column_name = 'languages')
          )
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v3.50-water-body-website") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'water_bodies' AND column_name = 'website'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.55-water-body-logo-size") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'water_bodies' AND column_name = 'logo_size'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.61-venue-country") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'venues' AND column_name = 'country'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.91-logo-bg-color") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND column_name = 'logo_bg_color'
            AND table_name IN ('water_bodies', 'venues')
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v3.92-brochure-logo-size") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND column_name = 'brochure_logo_size'
            AND table_name IN ('water_bodies', 'venues')
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v3.108-rod-casts") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'rod_casts'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.109-rod-cast-session-start") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'rod_casts' AND column_name = 'session_start'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.120-catch-water-name") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'catches'
            AND column_name IN ('water_name', 'feeder2')
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v3.166-user-last-country") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'last_country'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.165-notify-competitions") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'notify_competitions'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.164-page-views") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'page_views'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.163-user-last-login") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users'
            AND column_name IN ('last_login_at', 'last_seen_at')
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v3.160-user-language") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'language'
        `;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      if (id === "v3.174-catch-conditions") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'catches'
            AND column_name IN ('water_temperature', 'wind_direction', 'pressure_trend')
        `;
        applied = (rows[0]?.n ?? 0) >= 3;
      }
      if (id === "v4.025-own-ads-redesign") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public'
            AND ((table_name = 'custom_ads' AND column_name IN ('placements', 'ad_version'))
              OR (table_name = 'water_bodies' AND column_name IN ('ad_description', 'ad_link', 'banner_bg'))
              OR (table_name = 'venues' AND column_name = 'banner_bg'))
        `;
        applied = (rows[0]?.n ?? 0) >= 6;
      }
      if (id === "v3.173-catch-air-pressure") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'catches'
            AND column_name = 'air_pressure'
        `;
        applied = (rows[0]?.n ?? 0) >= 1;
      }
      if (id === "v7.060-catch-cast-point") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'catches'
            AND column_name IN ('cast_lat', 'cast_lng')
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v7.062-catch-stand-point") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'catches'
            AND column_name IN ('stand_lat', 'stand_lng')
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v3.155-catch-feeder-basket") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'catches'
            AND column_name = 'feeder_basket'
        `;
        applied = (rows[0]?.n ?? 0) >= 1;
      }
      if (id === "v3.154-bait-feeder-category") {
        try {
          const rows = await sql<{ n: number }[]>`
            SELECT COUNT(*)::int AS n FROM pg_constraint
            WHERE conrelid = 'baits'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) ILIKE '%feeder%'
          `;
          applied = (rows[0]?.n ?? 0) >= 1;
        } catch {
          applied = false;
        }
      }
      if (id === "v3.117-default-user-group") {
        try {
          const rows = await sql<{ n: number }[]>`
            SELECT COUNT(*)::int AS n FROM menu_groups WHERE role_key = 'user'
          `;
          applied = (rows[0]?.n ?? 0) >= 1;
        } catch {
          applied = false; // role_key column doesn't exist yet
        }
      }
      if (id === "v6.124-reservation-prepay") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND (
            (table_name = 'sector_availabilities' AND column_name = 'prepay_config')
            OR (table_name = 'water_bodies' AND column_name = 'default_prepay_config')
            OR (table_name = 'sector_reservations' AND column_name IN ('pay_required', 'pay_due_at', 'cancel_reason'))
          )
        `;
        applied = (rows[0]?.n ?? 0) >= 5;
      }
      if (id === "v6.125-reservation-cards") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND (table_name IN ('reservation_card_types', 'reservation_cards') OR (table_name = 'sector_reservations' AND column_name = 'card_id'))
            AND column_name IN ('valid_days', 'holder_name', 'card_id')
        `;
        applied = (rows[0]?.n ?? 0) >= 3;
      }
      if (id === "v6.126-card-seasons") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND ((table_name = 'reservation_card_types' AND column_name = 'season') OR (table_name = 'reservation_cards' AND column_name = 'season_year'))
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v6.130-single-device") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'session_sid'
        `;
        applied = (rows[0]?.n ?? 0) >= 1;
      }
      if (id === "v6.132-billing") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name IN ('water_body_billing', 'commission_reports', 'paypercut_events')
        `;
        applied = (rows[0]?.n ?? 0) >= 3;
      }
      if (id === "v6.133-commission-percent") {
        const rows = await sql<{ n: number }[]>`
          SELECT COUNT(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' AND column_name = 'commission_percent' AND table_name IN ('water_body_billing', 'commission_reports')
        `;
        applied = (rows[0]?.n ?? 0) >= 2;
      }
      if (id === "v6.082-unique-active-box") {
        const rows = await sql<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'ux_sector_reservations_active_box'`;
        applied = (rows[0]?.n ?? 0) > 0;
      }
      out[id] = { label: m.label, applied };
    }
    return json(out);
  }

  if (path[0] && req.method === "POST") {
    const migration = MIGRATIONS[path[0]];
    if (!migration) return json({ error: "Unknown migration" }, 404);
    try {
      await migration.run();
      return json({ success: true });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : "Migration failed" }, 500);
    }
  }

  return json({ error: "Not found" }, 404);
}
