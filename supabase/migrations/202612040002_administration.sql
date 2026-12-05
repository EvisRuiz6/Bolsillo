-- REVIEW ONLY. This creates no administrator and does not change book permissions.
create table public.bolsillo_administrator (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table public.bolsillo_administrator enable row level security;
revoke all on public.bolsillo_administrator from public, anon, authenticated;

create function public.bolsillo_is_administrator()
returns boolean language sql stable security definer
set search_path = pg_catalog, public, auth as $$
  select auth.uid() is not null and exists (
    select 1 from public.bolsillo_administrator a where a.user_id = auth.uid()
  )
$$;

create function public.bolsillo_administrator_users(p_offset integer default 0)
returns table(user_id uuid, email text, confirmed boolean, created_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, public, auth as $$
begin
  if not public.bolsillo_is_administrator() then raise exception 'Operación no permitida'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 1000000 then raise exception 'Página inválida'; end if;
  return query
    select u.id, u.email::text, u.email_confirmed_at is not null, u.created_at
    from auth.users u order by u.created_at, u.id limit 100 offset p_offset;
end
$$;

revoke all on function public.bolsillo_is_administrator(),
  public.bolsillo_administrator_users(integer) from public, anon;
grant execute on function public.bolsillo_is_administrator(),
  public.bolsillo_administrator_users(integer) to authenticated;
