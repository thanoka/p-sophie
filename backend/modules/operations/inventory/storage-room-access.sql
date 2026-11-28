-- Replace the example email with the Supabase Auth accounts allowed to view stock.
-- Include every allowed email on each run. This policy grants read access to stock.
do $storage_room$
declare
  allowed_emails text[] := array['you@example.com'];
  unknown_emails text[];
  allowed_ids uuid[];
  stock_table text;
begin
  select array_agg(requested.email) into unknown_emails
  from unnest(allowed_emails) as requested(email)
  where not exists (
    select 1 from auth.users u where lower(u.email) = lower(btrim(requested.email))
  );

  if coalesce(cardinality(allowed_emails), 0) = 0 or unknown_emails is not null then
    raise exception 'Enter the email addresses of existing Supabase Auth users. Unknown: %', unknown_emails;
  end if;

  select array_agg(u.id) into allowed_ids
  from auth.users u
  where lower(u.email) in (select lower(btrim(email)) from unnest(allowed_emails) as requested(email));

  foreach stock_table in array array['SKU', 'SKU_Master'] loop
    execute format('alter table public.%I enable row level security', stock_table);
    execute format('grant select on public.%I to authenticated', stock_table);
    execute format('drop policy if exists storage_room_read on public.%I', stock_table);
    execute format(
      'create policy storage_room_read on public.%I for select to authenticated using ((select auth.uid()) = any (%L::uuid[]))',
      stock_table, allowed_ids
    );
  end loop;
end;
$storage_room$;
