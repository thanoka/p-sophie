-- Requires the workbook SKU tables and the existing operations_role() function.
begin;

create schema if not exists stocksophie_inventory;
revoke all on schema stocksophie_inventory from public, anon;
grant usage on schema stocksophie_inventory to authenticated;

create table if not exists public.stock_count_confirmations (
  stock_date text not null,
  sku_id text not null,
  system_quantity numeric not null,
  counted_quantity numeric not null check (counted_quantity >= 0),
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid not null,
  primary key (stock_date, sku_id),
  foreign key (sku_id, stock_date) references public."SKU" ("SKU_ID", "Date")
);
alter table public.stock_count_confirmations
  add column if not exists unconfirmed_at timestamptz,
  add column if not exists unconfirmed_by uuid;
alter table public.stock_count_confirmations enable row level security;
revoke all on table public.stock_count_confirmations from public, anon, authenticated;
grant select (stock_date, sku_id, system_quantity, counted_quantity, confirmed_at)
  on public.stock_count_confirmations to authenticated;
drop policy if exists stock_count_confirmations_read on public.stock_count_confirmations;
create policy stock_count_confirmations_read on public.stock_count_confirmations
  for select to authenticated using (
    unconfirmed_at is null and exists (
      select 1 from public."SKU" stock
      where stock."Date" = stock_count_confirmations.stock_date and stock."SKU_ID" = stock_count_confirmations.sku_id
    )
  );

create or replace function public.can_manage_daily_stock() returns boolean
language sql stable set search_path = ''
as $role$
  select auth.uid() is not null and coalesce(public.operations_role() = 'operator', false);
$role$;

create or replace function stocksophie_inventory.check_quantity(p_quantity numeric, p_unit text) returns void
language plpgsql set search_path = ''
as $check$
begin
  if p_quantity is null or p_quantity::text in ('NaN', 'Infinity', '-Infinity') or p_quantity < 0 then
    raise exception 'Enter a stock quantity of zero or more.' using errcode = '22023';
  end if;
  if lower(btrim(p_unit)) in ('each', 'piece', 'pieces', 'pcs', 'pcs.') and trunc(p_quantity) <> p_quantity then
    raise exception 'Enter a whole number for items counted by piece.' using errcode = '22023';
  end if;
end;
$check$;

create or replace function stocksophie_inventory.stock_day(p_date date) returns text
language plpgsql set search_path = ''
as $day$
declare
  day_key text;
begin
  if not public.can_manage_daily_stock() then
    raise exception 'Only operations operators can manage daily stock.' using errcode = '42501';
  end if;
  if p_date is null or not isfinite(p_date) or p_date > (now() at time zone 'Asia/Bangkok')::date then
    raise exception 'Choose a stock date on or before today.' using errcode = '22023';
  end if;
  day_key := to_char(p_date, 'YYYY-MM-DD');
  -- Serialize stock changes and count status changes for the same date.
  perform pg_advisory_xact_lock(hashtext('stocksophie_inventory'), hashtext(day_key));
  return day_key;
end;
$day$;

create or replace function stocksophie_inventory.confirm_stock_count(
  p_date date, p_sku_id text, p_expected numeric, p_counted numeric
) returns void
language plpgsql security definer set search_path = ''
as $confirm$
declare
  stock_date text := stocksophie_inventory.stock_day(p_date);
  original numeric;
  saved numeric;
  base_unit text;
begin
  select stock."Closing_Stock"::text::numeric, stock."Base_Unit" into original, base_unit
  from public."SKU" stock
  where stock."Date" = stock_date and stock."SKU_ID" = p_sku_id
  for update;
  if not found or original is distinct from p_expected then
    raise exception 'Stock changed since you opened this count. Refresh and check it again.' using errcode = 'P0002';
  end if;
  perform stocksophie_inventory.check_quantity(p_counted, base_unit);

  insert into public.stock_count_confirmations as confirmation
    (stock_date, sku_id, system_quantity, counted_quantity, confirmed_by)
  values (stock_date, p_sku_id, original, p_counted, auth.uid())
  on conflict on constraint stock_count_confirmations_pkey do update
  set system_quantity = excluded.system_quantity, counted_quantity = excluded.counted_quantity,
      confirmed_at = clock_timestamp(), confirmed_by = excluded.confirmed_by,
      unconfirmed_at = null, unconfirmed_by = null
  where confirmation.unconfirmed_at is not null or confirmation.counted_quantity is distinct from original;
  if not found then
    raise exception 'This closing stock is already confirmed.' using errcode = 'P0002';
  end if;

  if p_counted is distinct from original then
    update public."SKU" stock set "Closing_Stock" = p_counted
    where stock."Date" = stock_date and stock."SKU_ID" = p_sku_id
    returning stock."Closing_Stock"::text::numeric into saved;
    if saved is distinct from p_counted then
      raise exception 'This quantity is more precise than the stock column supports.' using errcode = '22023';
    end if;
  end if;
end;
$confirm$;

create or replace function stocksophie_inventory.confirm_all_stock_counts(p_date date, p_counts jsonb)
returns void
language plpgsql security definer set search_path = ''
as $confirm_all$
declare
  day_key text := stocksophie_inventory.stock_day(p_date);
  submitted text[];
  unconfirmed text[];
  item record;
begin
  if jsonb_typeof(p_counts) is distinct from 'array' then
    raise exception 'Review the unconfirmed counts first.' using errcode = '22023';
  end if;
  select array_agg(input.sku_id order by input.sku_id) into submitted
  from jsonb_to_recordset(p_counts) as input(sku_id text);
  select array_agg(stock."SKU_ID" order by stock."SKU_ID") into unconfirmed
  from public."SKU" stock
  left join public.stock_count_confirmations confirmation
    on confirmation.stock_date = stock."Date" and confirmation.sku_id = stock."SKU_ID"
  where stock."Date" = day_key and (
    confirmation.sku_id is null or confirmation.unconfirmed_at is not null
      or confirmation.counted_quantity is distinct from stock."Closing_Stock"::text::numeric
  );
  if submitted is null or submitted is distinct from unconfirmed then
    raise exception 'Daily stock changed. Refresh and review all counts again.' using errcode = 'P0002';
  end if;

  for item in
    select * from jsonb_to_recordset(p_counts) as input(sku_id text, expected numeric, counted numeric)
    order by input.sku_id
  loop
    perform stocksophie_inventory.confirm_stock_count(p_date, item.sku_id, item.expected, item.counted);
  end loop;
end;
$confirm_all$;

create or replace function stocksophie_inventory.unconfirm_stock_count(
  p_date date, p_sku_id text, p_confirmed_at timestamptz
) returns void
language plpgsql security definer set search_path = ''
as $unconfirm$
declare
  day_key text := stocksophie_inventory.stock_day(p_date);
begin
  update public.stock_count_confirmations confirmation
  set unconfirmed_at = clock_timestamp(), unconfirmed_by = auth.uid()
  where confirmation.stock_date = day_key and confirmation.sku_id = p_sku_id
    and confirmation.unconfirmed_at is null and confirmation.confirmed_at = p_confirmed_at;
  if not found then
    raise exception 'This confirmation has changed. Refresh and try again.' using errcode = 'P0002';
  end if;
end;
$unconfirm$;

create or replace function stocksophie_inventory.add_daily_stock_sku(
  p_date date, p_sku_id text, p_opening numeric, p_name text, p_unit text, p_zone text
) returns void
language plpgsql security definer set search_path = ''
as $add$
declare
  stock_date text := stocksophie_inventory.stock_day(p_date);
  sku_code text := btrim(p_sku_id);
  sku_name text;
  base_unit text;
  storage_type text;
  saved_opening numeric;
  saved_closing numeric;
begin
  if p_name is not null then
    sku_name := btrim(p_name);
    if sku_code is null or sku_code !~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$' then
      raise exception 'Enter a SKU ID using letters, numbers, dashes, dots, or underscores.' using errcode = '22023';
    end if;
    if char_length(sku_name) not between 1 and 100 or p_unit is null or p_unit not in ('g', 'ml', 'pcs.') then
      raise exception 'Enter an ingredient name and choose a base unit.' using errcode = '22023';
    end if;
    storage_type := case p_zone when 'Dry' then 'Normal Temperature' when 'Chilled' then 'Chilled' when 'Frozen' then 'Freeze' end;
    if storage_type is null then
      raise exception 'Choose a storage zone.' using errcode = '22023';
    end if;
    if exists (select 1 from public."SKU_Master" sku where sku."SKU_ID" = sku_code) then
      raise exception 'This SKU ID already exists in the catalog. Select the existing SKU.' using errcode = '23505';
    end if;
    base_unit := p_unit;
    insert into public."SKU_Master" ("SKU_ID", "SKU_Name", "Base_Unit", "Storage_Type")
    values (sku_code, sku_name, base_unit, storage_type);
  else
    select sku."SKU_Name", sku."Base_Unit" into sku_name, base_unit
    from public."SKU_Master" sku where sku."SKU_ID" = sku_code for share;
    if not found or nullif(btrim(sku_name), '') is null or nullif(btrim(base_unit), '') is null then
      raise exception 'Choose an existing SKU with a name and base unit.' using errcode = '22023';
    end if;
  end if;

  perform stocksophie_inventory.check_quantity(p_opening, base_unit);
  insert into public."SKU" ("Date", "SKU_ID", "SKU_Name", "Base_Unit",
    "Opening_Stock", "Stock_In", "Usage", "Waste_Usage", "Closing_Stock", "Stockout_Lost_Base_Units")
  values (stock_date, sku_code, sku_name, base_unit, p_opening, 0, 0, 0, p_opening, 0)
  on conflict ("SKU_ID", "Date") do nothing
  returning "Opening_Stock"::text::numeric, "Closing_Stock"::text::numeric into saved_opening, saved_closing;
  if not found then
    raise exception 'This SKU already has a stock row for this date.' using errcode = '23505';
  end if;
  if saved_opening is distinct from p_opening or saved_closing is distinct from p_opening then
    raise exception 'This quantity is more precise than the stock column supports.' using errcode = '22023';
  end if;
end;
$add$;

create or replace function public.confirm_stock_count(p_date date, p_sku_id text, p_expected numeric, p_counted numeric)
returns void language sql set search_path = ''
as $api$ select stocksophie_inventory.confirm_stock_count(p_date, p_sku_id, p_expected, p_counted); $api$;

create or replace function public.confirm_all_stock_counts(p_date date, p_counts jsonb)
returns void language sql set search_path = ''
as $api$ select stocksophie_inventory.confirm_all_stock_counts(p_date, p_counts); $api$;

create or replace function public.unconfirm_stock_count(p_date date, p_sku_id text, p_confirmed_at timestamptz)
returns void language sql set search_path = ''
as $api$ select stocksophie_inventory.unconfirm_stock_count(p_date, p_sku_id, p_confirmed_at); $api$;

create or replace function public.add_daily_stock_sku(
  p_date date, p_sku_id text, p_opening numeric, p_name text, p_unit text, p_zone text
) returns void language sql set search_path = ''
as $api$ select stocksophie_inventory.add_daily_stock_sku(p_date, p_sku_id, p_opening, p_name, p_unit, p_zone); $api$;

revoke all on function stocksophie_inventory.check_quantity(numeric,text), stocksophie_inventory.stock_day(date),
  public.can_manage_daily_stock(), public.confirm_stock_count(date,text,numeric,numeric),
  stocksophie_inventory.confirm_stock_count(date,text,numeric,numeric),
  public.confirm_all_stock_counts(date,jsonb), stocksophie_inventory.confirm_all_stock_counts(date,jsonb),
  public.unconfirm_stock_count(date,text,timestamptz), stocksophie_inventory.unconfirm_stock_count(date,text,timestamptz),
  public.add_daily_stock_sku(date,text,numeric,text,text,text),
  stocksophie_inventory.add_daily_stock_sku(date,text,numeric,text,text,text) from public, anon, authenticated;
grant execute on function public.can_manage_daily_stock(), public.confirm_stock_count(date,text,numeric,numeric),
  stocksophie_inventory.confirm_stock_count(date,text,numeric,numeric),
  public.confirm_all_stock_counts(date,jsonb), stocksophie_inventory.confirm_all_stock_counts(date,jsonb),
  public.unconfirm_stock_count(date,text,timestamptz), stocksophie_inventory.unconfirm_stock_count(date,text,timestamptz),
  public.add_daily_stock_sku(date,text,numeric,text,text,text),
  stocksophie_inventory.add_daily_stock_sku(date,text,numeric,text,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
