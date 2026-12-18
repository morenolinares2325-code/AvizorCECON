-- =============================================================
-- AvizorCECON — arregla la creacion de perfiles para usuarios
-- nuevos cuando "Confirm email" esta activado, y recupera al
-- usuario que se quedo sin fila en "profiles".
-- Ejecutar en: Supabase -> SQL Editor -> New query.
-- =============================================================

-- 1) Recupera la fila que falta para el companero ya registrado,
--    usando el nombre/DNI que el mismo escribio al registrarse
--    (guardado por Supabase Auth en auth.users, aunque el paso
--    siguiente de crear el perfil fallase).
insert into public.profiles (id, email, full_name, badge_number, role, status)
select
  u.id,
  u.email,
  coalesce(u.raw_user_meta_data->>'name', ''),
  coalesce(u.raw_user_meta_data->>'dni', ''),
  'operator',
  'pending'
from auth.users u
where u.id = '0118d68d-464a-43e6-8650-46c69db2a4a3'
on conflict (id) do nothing;

-- 2) A partir de ahora, cada vez que alguien se registre se le
--    crea automaticamente su fila en "profiles" (en estado
--    "pending"), sin depender de que el navegador tenga ya un
--    token de sesion (que es lo que fallaba con "Confirm email"
--    activado).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, badge_number, role, status)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', ''),
    coalesce(new.raw_user_meta_data->>'dni', ''),
    'operator',
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
