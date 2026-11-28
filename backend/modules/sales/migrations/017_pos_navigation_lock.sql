begin;

create extension if not exists pgcrypto with schema extensions;

create table public.sales_pos_lock_managers (
  user_id uuid primary key references public.sales_members(user_id) on delete cascade
);

create table public.sales_pos_lock_settings (
  singleton boolean primary key default true check (singleton),
  pin_hash text
);
insert into public.sales_pos_lock_settings default values;

create table public.sales_pos_lock_attempts (
  user_id uuid primary key references public.sales_members(user_id) on delete cascade,
  failures integer not null default 0,
  locked_until timestamptz
);

alter table public.sales_pos_lock_managers enable row level security;
alter table public.sales_pos_lock_settings enable row level security;
alter table public.sales_pos_lock_attempts enable row level security;
revoke all on public.sales_pos_lock_managers, public.sales_pos_lock_settings, public.sales_pos_lock_attempts
  from public, anon, authenticated;

create function public.sales_pos_lock_status()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := public.sales_require_member();
begin
  return jsonb_build_object(
    'configured', (select pin_hash is not null from public.sales_pos_lock_settings where singleton),
    'canManage', exists(select 1 from public.sales_pos_lock_managers where user_id = actor)
  );
end;
$$;

create function public.sales_verify_pos_manager_pin(pin text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  saved_hash text;
  attempts public.sales_pos_lock_attempts%rowtype;
begin
  select pin_hash into saved_hash from public.sales_pos_lock_settings where singleton for share;
  if saved_hash is null then return 'not_configured'; end if;
  if pin is null or pin !~ '^[0-9]{6}$' then return 'incorrect'; end if;

  insert into public.sales_pos_lock_attempts (user_id) values (actor)
  on conflict (user_id) do update set user_id = excluded.user_id
  returning * into attempts;
  if attempts.locked_until > clock_timestamp() then return 'locked'; end if;

  if extensions.crypt(pin, saved_hash) = saved_hash then
    delete from public.sales_pos_lock_attempts where user_id = actor;
    return 'ok';
  end if;

  if attempts.failures >= 4 then
    update public.sales_pos_lock_attempts
    set failures = 0, locked_until = clock_timestamp() + interval '5 minutes'
    where user_id = actor;
    return 'locked';
  end if;
  update public.sales_pos_lock_attempts set failures = failures + 1, locked_until = null
  where user_id = actor;
  return 'incorrect';
end;
$$;

create function public.sales_set_pos_manager_pin(new_pin text, current_pin text default null)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  saved_hash text;
  verification text;
begin
  if not exists(select 1 from public.sales_pos_lock_managers where user_id = actor) then
    raise exception 'POS manager access is required.' using errcode = '42501';
  end if;
  if new_pin is null or new_pin !~ '^[0-9]{6}$' then return 'invalid_new'; end if;

  select pin_hash into saved_hash from public.sales_pos_lock_settings where singleton for update;
  if saved_hash is not null then
    verification := public.sales_verify_pos_manager_pin(current_pin);
    if verification <> 'ok' then return verification; end if;
  end if;

  update public.sales_pos_lock_settings
  set pin_hash = extensions.crypt(new_pin, extensions.gen_salt('bf', 10))
  where singleton;
  return 'ok';
end;
$$;

revoke all on function public.sales_pos_lock_status(), public.sales_verify_pos_manager_pin(text),
  public.sales_set_pos_manager_pin(text,text) from public, anon, authenticated;
grant execute on function public.sales_pos_lock_status(), public.sales_verify_pos_manager_pin(text),
  public.sales_set_pos_manager_pin(text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
