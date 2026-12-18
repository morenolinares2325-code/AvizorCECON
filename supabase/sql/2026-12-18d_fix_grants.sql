-- =============================================================
-- AvizorCECON — arregla el error 403 en map_events, instalaciones,
-- ai_context_files y ai_usage.
--
-- Motivo: al crear estas tablas a mano con SQL (en vez de con el
-- editor visual de Supabase), no se les puso el permiso básico de
-- Postgres para que las cuentas normales (rol "authenticated") las
-- puedan usar. Sin este permiso, da igual lo que diga la política
-- RLS: Postgres corta el paso antes incluso de mirarla, y da 403.
--
-- Ejecutar en: Supabase → SQL Editor → New query.
-- =============================================================

grant select, insert, update, delete on public.map_events to authenticated;
grant select, insert, update, delete on public.instalaciones to authenticated;
grant select, insert, update, delete on public.ai_context_files to authenticated;
grant select, insert, update, delete on public.ai_usage to authenticated;
