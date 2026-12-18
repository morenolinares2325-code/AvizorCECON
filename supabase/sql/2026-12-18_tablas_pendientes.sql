-- =============================================================
-- AvizorCECON — tablas que el código ya usa pero aún no existen
-- en la base de datos (map_events, instalaciones, ai_context_files).
-- Ejecutar una sola vez en: Supabase → SQL Editor → New query.
-- =============================================================

-- Eventos marcados a mano en el mapa (fuerza pública, avería, etc.)
create table if not exists public.map_events (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  nota text,
  lat double precision not null,
  lng double precision not null,
  created_at timestamptz not null default now()
);
alter table public.map_events enable row level security;
create policy "map_events: cualquier usuario logueado puede leer y escribir"
  on public.map_events for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- Instalaciones (talleres, naves, subestaciones) dadas de alta a mano
create table if not exists public.instalaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text not null,
  direccion text,
  notas text,
  lat double precision not null,
  lng double precision not null,
  created_at timestamptz not null default now()
);
alter table public.instalaciones enable row level security;
create policy "instalaciones: cualquier usuario logueado puede leer y escribir"
  on public.instalaciones for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- Documentos de contexto para el Asistente IA (panel admin)
create table if not exists public.ai_context_files (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  content text not null,
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.ai_context_files enable row level security;
create policy "ai_context_files: cualquier usuario logueado puede leer y escribir"
  on public.ai_context_files for all
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');
