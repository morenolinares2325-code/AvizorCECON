-- =============================================================
-- AvizorCECON — arregla la tabla ai_usage para que funcione con el
-- token del propio usuario (sin depender de la clave de servicio).
-- Ejecutar en: Supabase → SQL Editor → New query.
-- =============================================================

create policy "ai_usage: el usuario puede leer/escribir su propia fila"
  on public.ai_usage for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
