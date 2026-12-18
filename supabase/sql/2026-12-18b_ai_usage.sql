-- =============================================================
-- AvizorCECON — tabla para el límite diario del Asistente IA.
-- Ejecutar una sola vez en: Supabase → SQL Editor → New query.
-- =============================================================

create table if not exists public.ai_usage (
  user_id uuid not null references public.profiles(id),
  day date not null,
  count int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- Esta tabla solo la toca la propia función "chat" (con la clave de
-- servicio, que salta la RLS), así que no hace falta una política que
-- deje leer/escribir a los usuarios directamente.
alter table public.ai_usage enable row level security;
