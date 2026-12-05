-- Deploy only after reviewing the Supabase project and its exposed API settings.
create table public.bolsillo_shared_books (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  document jsonb not null check (jsonb_typeof(document) = 'object'
    and octet_length(document::text) <= 2000000),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create table public.bolsillo_shared_members (
  book_id uuid not null references public.bolsillo_shared_books(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'reader')),
  primary key (book_id, user_id)
);

create table public.bolsillo_shared_invitations (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.bolsillo_shared_books(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('editor', 'reader')),
  created_at timestamptz not null default now(),
  unique (book_id, user_id)
);

create table public.bolsillo_shared_events (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null,
  kind text not null check (kind in ('invited', 'accepted', 'role_changed', 'revoked', 'changed')),
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.bolsillo_shared_books enable row level security;
alter table public.bolsillo_shared_members enable row level security;
alter table public.bolsillo_shared_invitations enable row level security;
alter table public.bolsillo_shared_events enable row level security;
revoke all on public.bolsillo_shared_books, public.bolsillo_shared_members,
  public.bolsillo_shared_invitations, public.bolsillo_shared_events from public, anon, authenticated;
grant select on public.bolsillo_shared_books, public.bolsillo_shared_members,
  public.bolsillo_shared_invitations, public.bolsillo_shared_events to authenticated;

create function public.bolsillo_is_member(p_book uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public, auth as $$
  select auth.uid() is not null and exists (
    select 1 from public.bolsillo_shared_members m
    where m.book_id = p_book and m.user_id = auth.uid()
  )
$$;

create function public.bolsillo_is_owner(p_book uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public, auth as $$
  select auth.uid() is not null and exists (
    select 1 from public.bolsillo_shared_books b
    where b.id = p_book and b.owner_id = auth.uid()
  )
$$;

revoke all on function public.bolsillo_is_member(uuid), public.bolsillo_is_owner(uuid) from public, anon;
grant execute on function public.bolsillo_is_member(uuid), public.bolsillo_is_owner(uuid) to authenticated;

create policy bolsillo_books_read on public.bolsillo_shared_books for select to authenticated
  using (public.bolsillo_is_member(id));
create policy bolsillo_members_read on public.bolsillo_shared_members for select to authenticated
  using (user_id = auth.uid() or public.bolsillo_is_owner(book_id));
create policy bolsillo_invitations_read on public.bolsillo_shared_invitations for select to authenticated
  using (user_id = auth.uid() or public.bolsillo_is_owner(book_id));
create policy bolsillo_events_read on public.bolsillo_shared_events for select to authenticated
  using (recipient_id = auth.uid());

create function public.bolsillo_create_book(p_document jsonb)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
declare v_user uuid := auth.uid(); v_id uuid;
begin
  if v_user is null then raise exception 'Autenticación requerida'; end if;
  if p_document is null or jsonb_typeof(p_document) <> 'object' or octet_length(p_document::text) > 2000000 then
    raise exception 'Libro inválido o demasiado grande';
  end if;
  insert into public.bolsillo_shared_books(owner_id, document) values (v_user, p_document) returning id into v_id;
  insert into public.bolsillo_shared_members(book_id, user_id, role) values (v_id, v_user, 'owner');
  return v_id;
end
$$;

create function public.bolsillo_invite(p_book uuid, p_email text, p_role text)
returns void language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
declare v_target uuid; v_count integer;
begin
  if not public.bolsillo_is_owner(p_book) then raise exception 'Operación no permitida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_book::text, 0));
  if p_role not in ('editor', 'reader') or p_email is null then raise exception 'Invitación inválida'; end if;
  select count(*), min(id::text)::uuid into v_count, v_target from auth.users
    where lower(email) = lower(trim(p_email)) and email_confirmed_at is not null;
  if v_count <> 1 or v_target = auth.uid() then raise exception 'No se pudo invitar a esta cuenta'; end if;
  if exists (select 1 from public.bolsillo_shared_members where book_id = p_book and user_id = v_target) then
    raise exception 'Esta cuenta ya pertenece al libro';
  end if;
  insert into public.bolsillo_shared_invitations(book_id, user_id, role)
    values (p_book, v_target, p_role)
    on conflict (book_id, user_id) do update set role = excluded.role, created_at = now();
  insert into public.bolsillo_shared_events(recipient_id, book_id, kind) values (v_target, p_book, 'invited');
end
$$;

create function public.bolsillo_accept_invitation(p_invitation uuid)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
declare v_inv public.bolsillo_shared_invitations%rowtype;
begin
  if auth.uid() is null then raise exception 'Autenticación requerida'; end if;
  select * into v_inv from public.bolsillo_shared_invitations
    where id = p_invitation and user_id = auth.uid();
  if not found then raise exception 'Invitación no disponible'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_inv.book_id::text, 0));
  select * into v_inv from public.bolsillo_shared_invitations
    where id = p_invitation and user_id = auth.uid() for update;
  if not found then raise exception 'Invitación no disponible'; end if;
  insert into public.bolsillo_shared_members(book_id, user_id, role)
    values (v_inv.book_id, v_inv.user_id, v_inv.role)
    on conflict (book_id, user_id) do nothing;
  delete from public.bolsillo_shared_invitations where id = v_inv.id;
  insert into public.bolsillo_shared_events(recipient_id, book_id, kind)
    select owner_id, v_inv.book_id, 'accepted' from public.bolsillo_shared_books where id = v_inv.book_id;
  return v_inv.book_id;
end
$$;

create function public.bolsillo_set_member(p_book uuid, p_user uuid, p_role text)
returns void language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
begin
  if not public.bolsillo_is_owner(p_book) or p_user = auth.uid() then raise exception 'Operación no permitida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_book::text, 0));
  if p_role not in ('editor', 'reader') then raise exception 'Rol inválido'; end if;
  update public.bolsillo_shared_members set role = p_role
    where book_id = p_book and user_id = p_user and role <> 'owner';
  if not found then raise exception 'Miembro no disponible'; end if;
  insert into public.bolsillo_shared_events(recipient_id, book_id, kind) values (p_user, p_book, 'role_changed');
end
$$;

create function public.bolsillo_member_directory(p_book uuid)
returns table(user_id uuid, email text, role text, pending boolean)
language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
begin
  if not public.bolsillo_is_owner(p_book) then raise exception 'Operación no permitida'; end if;
  return query
    select m.user_id, u.email::text, m.role, false
    from public.bolsillo_shared_members m join auth.users u on u.id = m.user_id
    where m.book_id = p_book
    union all
    select i.user_id, u.email::text, i.role, true
    from public.bolsillo_shared_invitations i join auth.users u on u.id = i.user_id
    where i.book_id = p_book;
end
$$;

create function public.bolsillo_my_invitations()
returns table(id uuid, book_id uuid, role text, owner_email text, book_name text)
language sql stable security definer
set search_path = pg_catalog, public, auth as $$
  select i.id, i.book_id, i.role, u.email::text, b.document->>'name'
  from public.bolsillo_shared_invitations i
  join public.bolsillo_shared_books b on b.id = i.book_id
  join auth.users u on u.id = b.owner_id
  where auth.uid() is not null and i.user_id = auth.uid()
$$;

create function public.bolsillo_revoke(p_book uuid, p_user uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
declare v_invites integer; v_members integer;
begin
  if not public.bolsillo_is_owner(p_book) or p_user = auth.uid() then raise exception 'Operación no permitida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_book::text, 0));
  delete from public.bolsillo_shared_invitations where book_id = p_book and user_id = p_user;
  get diagnostics v_invites = row_count;
  delete from public.bolsillo_shared_members where book_id = p_book and user_id = p_user and role <> 'owner';
  get diagnostics v_members = row_count;
  if v_invites + v_members > 0 then
    insert into public.bolsillo_shared_events(recipient_id, book_id, kind) values (p_user, p_book, 'revoked');
  end if;
end
$$;

create function public.bolsillo_ack_event(p_event uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
begin
  if auth.uid() is null then raise exception 'Autenticación requerida'; end if;
  update public.bolsillo_shared_events set acknowledged = true where id = p_event and recipient_id = auth.uid();
end
$$;

create function public.bolsillo_save_book(p_book uuid, p_version bigint, p_document jsonb)
returns bigint language plpgsql security definer
set search_path = pg_catalog, public, auth as $$
declare v_version bigint;
begin
  if auth.uid() is null then raise exception 'Operación no permitida'; end if;
  perform 1 from public.bolsillo_shared_members
    where book_id = p_book and user_id = auth.uid() and role in ('owner', 'editor') for update;
  if not found then raise exception 'Operación no permitida'; end if;
  if p_document is null or jsonb_typeof(p_document) <> 'object' or octet_length(p_document::text) > 2000000 then
    raise exception 'Libro inválido o demasiado grande';
  end if;
  update public.bolsillo_shared_books set document = p_document, version = version + 1, updated_at = now()
    where id = p_book and version = p_version returning version into v_version;
  if not found then raise exception 'Conflicto de versión' using errcode = '40001'; end if;
  insert into public.bolsillo_shared_events(recipient_id, book_id, kind)
    select user_id, p_book, 'changed' from public.bolsillo_shared_members
    where book_id = p_book and user_id <> auth.uid();
  return v_version;
end
$$;

revoke all on function public.bolsillo_create_book(jsonb), public.bolsillo_invite(uuid, text, text),
  public.bolsillo_accept_invitation(uuid), public.bolsillo_set_member(uuid, uuid, text),
  public.bolsillo_revoke(uuid, uuid), public.bolsillo_save_book(uuid, bigint, jsonb),
  public.bolsillo_ack_event(uuid), public.bolsillo_member_directory(uuid), public.bolsillo_my_invitations() from public, anon;
grant execute on function public.bolsillo_create_book(jsonb), public.bolsillo_invite(uuid, text, text),
  public.bolsillo_accept_invitation(uuid), public.bolsillo_set_member(uuid, uuid, text),
  public.bolsillo_revoke(uuid, uuid), public.bolsillo_save_book(uuid, bigint, jsonb),
  public.bolsillo_ack_event(uuid), public.bolsillo_member_directory(uuid), public.bolsillo_my_invitations() to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.bolsillo_shared_events;
  end if;
end
$$;
