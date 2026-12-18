-- =============================================================
-- AvizorCECON — asegura que map_events tiene todas las columnas
-- que necesita, sea cual sea su estado actual (por si ya existía
-- de antes con otra estructura, o faltaba alguna columna).
-- Ejecutar en: Supabase → SQL Editor → New query.
-- =============================================================

alter table public.map_events add column if not exists tipo text;
alter table public.map_events add column if not exists nota text;
alter table public.map_events add column if not exists lat double precision;
alter table public.map_events add column if not exists lng double precision;
alter table public.map_events add column if not exists created_at timestamptz default now();

notify pgrst, 'reload schema';
