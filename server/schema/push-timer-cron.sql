-- v7.031 - Supabase Cron за сигналите при заключен екран (PWA).
-- Пуска се ВЕДНЪЖ в Supabase -> SQL Editor. Може да се пусне и повторно (сменя таймерите, не създава дубликати).
--
-- ПРЕДИ ДА ГО ПУСНЕТЕ:
--   1. Във Vercel -> Settings -> Environment Variables добавете PUSH_CRON_SECRET (дълъг случаен низ, поне 32 знака) и
--      направете нов Deploy (Redeploy), за да го вземе приложението.
--   2. По-долу, на реда със "ТАЙНАТА", заменете PASTE_SECRET_HERE със СЪЩАТА стойност (само в редактора на Supabase;
--      никога не я пращайте в чат или в GitHub).
--
-- Как работи: на всеки 5 секунди базата проверява дали в scheduled_pushes има сигнал, който наближава (в следващите 6 секунди).
-- Само ако има, вика https://catchcount.app/api/push/due, който изчаква точния момент и праща Web Push. Когато няма
-- насрочени сигнали, към Vercel не се праща нищо.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- таблицата (същата като в server/lib/pushSchedule.ts; приложението също я създава при първо ползване)
create table if not exists public.scheduled_pushes (
  id bigserial primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null,
  grp text not null,
  key text not null,
  due_at timestamptz not null,
  title text not null,
  body text not null default '',
  tag text,
  sent_at timestamptz,
  result text,
  created_at timestamptz not null default now(),
  unique (endpoint, grp, key)
);
alter table public.scheduled_pushes add column if not exists result text; -- какво е станало със сигнала (показва се от "Проверка" в Настройки)
create index if not exists idx_scheduled_pushes_due on public.scheduled_pushes (due_at) where sent_at is null;
alter table public.scheduled_pushes enable row level security; -- без политики: достъп има само сървърът

do $$
declare
  secret text := 'PASTE_SECRET_HERE';            -- <== ТАЙНАТА (същата като PUSH_CRON_SECRET във Vercel)
  site   text := 'https://catchcount.app';
  cmd    text;
begin
  if secret = 'PASTE_SECRET_HERE' or length(secret) < 16 then
    raise exception 'Сложете тайната (PUSH_CRON_SECRET) на реда със "ТАЙНАТА" преди да пуснете SQL-а.';
  end if;

  -- 1. на всеки 5 секунди: вика сървъра само когато има сигнал на път (не по-стар от 5 минути, за да не удря безкрайно при авария)
  cmd := format($c$
    select net.http_post(
      url := %L,
      headers := jsonb_build_object('Authorization', %L, 'Content-Type', 'application/json'),
      body := '{}'::jsonb,
      timeout_milliseconds := 12000
    )
    where exists (
      select 1 from public.scheduled_pushes
      where sent_at is null
        and due_at <= now() + interval '6 seconds'
        and due_at > now() - interval '5 minutes'
    )
  $c$, site || '/api/push/due', 'Bearer ' || secret);

  if exists (select 1 from cron.job where jobname = 'catchcount-push-due') then perform cron.unschedule('catchcount-push-due'); end if;
  perform cron.schedule('catchcount-push-due', '5 seconds', cmd);

  -- 2. всеки ден в 03:20: чисти старите записи (иначе дневникът на cron и таблицата растат)
  if exists (select 1 from cron.job where jobname = 'catchcount-push-prune') then perform cron.unschedule('catchcount-push-prune'); end if;
  perform cron.schedule('catchcount-push-prune', '20 3 * * *', $p$
    delete from public.scheduled_pushes where due_at < now() - interval '1 day';
    delete from cron.job_run_details where end_time < now() - interval '1 day';
  $p$);
end $$;

-- проверка (по желание): трябва да виждате двете задачи
-- select jobname, schedule, active from cron.job where jobname like 'catchcount-push-%';
--
-- СПИРАНЕ (ако е нужно): select cron.unschedule('catchcount-push-due');
