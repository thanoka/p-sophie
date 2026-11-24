-- Run after waste-report-access.sql. Include every account that can log waste.
begin;

do $allowlist$
declare
  allowed_emails text[] := array['you@example.com'];
  allowed_ids uuid[];
begin
  if coalesce(cardinality(allowed_emails), 0) = 0 or exists (
    select 1 from unnest(allowed_emails) as requested(email)
    where not exists (
      select 1 from auth.users u
      where lower(u.email) = lower(btrim(requested.email)) and u.email_confirmed_at is not null
    )
  ) then
    raise exception 'Enter the email addresses of confirmed Supabase Auth users.';
  end if;

  select array_agg(u.id) into allowed_ids from auth.users u
  where u.email_confirmed_at is not null
    and lower(u.email) in (select lower(btrim(email)) from unnest(allowed_emails) as requested(email));

  execute format(
    'create or replace function public.can_log_waste() returns boolean
      language sql stable set search_path = %L as %L', '',
    format('select coalesce((select auth.uid()) = any (%L::uuid[]), false)', allowed_ids)
  );
end;
$allowlist$;

create schema if not exists stocksophie_waste;
revoke all on schema stocksophie_waste from public, anon;
grant usage on schema stocksophie_waste to authenticated;

-- The private writer checks the caller and computes the loss without exposing
-- purchase orders or granting direct write access to the browser.
create or replace function stocksophie_waste.record_waste(
  p_waste_date date, p_sku_id text, p_batch_id text, p_quantity numeric, p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $record$
declare
  stock_day text;
  stock_unit text;
  batch_quantity numeric;
  batch_cost numeric;
  batch_id text := btrim(p_batch_id);
  sku_id text := btrim(p_sku_id);
  waste_reason text := btrim(p_reason);
begin
  if not public.can_log_waste() then
    raise exception 'Your account cannot log waste.' using errcode = '42501';
  end if;

  if p_waste_date is null or not isfinite(p_waste_date) or p_waste_date > (now() at time zone 'Asia/Bangkok')::date then
    raise exception 'Choose a waste date on or before today.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Enter a positive quantity.' using errcode = '22023';
  end if;
  if waste_reason is null or waste_reason not in ('Expired', 'Damaged in handling', 'Quality check', 'Spill or drop', 'Other') then
    raise exception 'Choose a waste reason.' using errcode = '22023';
  end if;

  stock_day := to_char(p_waste_date, 'YYYY-MM-DD');
  select catalog."Base_Unit" into stock_unit
  from public."SKU" stock
  join public."SKU_Master" catalog on catalog."SKU_ID" = stock."SKU_ID"
  where stock."SKU_ID" = sku_id and stock."Date" = stock_day;
  if nullif(btrim(stock_unit), '') is null then
    raise exception 'There is no stock snapshot for that SKU and date.' using errcode = '22023';
  end if;
  if lower(btrim(stock_unit)) in ('each', 'piece', 'pieces', 'pcs', 'pcs.') and trunc(p_quantity) <> p_quantity then
    raise exception 'Enter a whole number for items counted by piece.' using errcode = '22023';
  end if;

  select purchase."Qty_Base"::numeric, purchase."Purchase_Cost_USD"::numeric into batch_quantity, batch_cost
  from public."Purchase_Orders" purchase
  where purchase."Batch_ID" = batch_id and purchase."SKU_ID" = sku_id
    and purchase."Status" = 'Received' and nullif(purchase."Receipt_Date", '') <= stock_day
  for update;
  if batch_quantity is null then
    raise exception 'Choose a batch received for this SKU on or before the waste date.' using errcode = '22023';
  end if;
  if batch_quantity <= 0 or batch_cost is null or batch_cost < 0 or batch_cost::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'This batch is missing a valid purchase quantity or cost.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public."WasteReport" waste
    where waste."Date" = stock_day and waste."Batch_ID" = batch_id and waste."SKU_ID" = sku_id
  ) then
    raise exception 'A waste entry already exists for this SKU, batch, and date.' using errcode = '23505';
  end if;
  if p_quantity + coalesce((
    select sum(waste."Quantity"::numeric) from public."WasteReport" waste
    where waste."Batch_ID" = batch_id
  ), 0) > batch_quantity then
    raise exception 'Total logged waste cannot exceed the quantity received for this batch.' using errcode = '22023';
  end if;

  insert into public."WasteReport" ("Date", "Batch_ID", "SKU_ID", "Quantity", "Base_Unit", "Value_Of_Loss_USD", "Reason")
  values (stock_day, batch_id, sku_id, p_quantity, stock_unit, round(p_quantity * batch_cost / batch_quantity, 6), waste_reason);
end;
$record$;

create or replace function public.record_waste(
  p_waste_date date, p_sku_id text, p_batch_id text, p_quantity numeric, p_reason text
) returns void
language sql
set search_path = ''
as $api$
  select stocksophie_waste.record_waste(p_waste_date, p_sku_id, p_batch_id, p_quantity, p_reason);
$api$;

revoke all on function public.can_log_waste(),
  public.record_waste(date, text, text, numeric, text),
  stocksophie_waste.record_waste(date, text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.can_log_waste(),
  public.record_waste(date, text, text, numeric, text),
  stocksophie_waste.record_waste(date, text, text, numeric, text) to authenticated;

notify pgrst, 'reload schema';
commit;
