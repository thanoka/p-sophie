-- Run after waste-report-logging.sql. Uses the existing waste writer allowlist.
begin;

create or replace function stocksophie_waste.save_waste(
  p_waste_date date, p_sku_id text, p_batch_id text, p_quantity numeric, p_reason text,
  p_existing jsonb
) returns void
language plpgsql
security definer
set search_path = ''
as $save$
declare
  original public."WasteReport"%rowtype;
  stock_day text;
  stock_unit text;
  batch_quantity numeric;
  batch_cost numeric;
  loss numeric;
  batch_id text := btrim(p_batch_id);
  sku_id text := btrim(p_sku_id);
  waste_reason text := btrim(p_reason);
begin
  if not public.can_log_waste() then
    raise exception 'Your account cannot log waste.' using errcode = '42501';
  end if;

  if p_existing is not null then
    select waste.* into original
    from public."WasteReport" waste
    where waste."Date" = p_existing->>'Date'
      and waste."Batch_ID" = p_existing->>'Batch_ID'
      and waste."SKU_ID" = p_existing->>'SKU_ID'
    for update;
    if not found or to_jsonb(original) is distinct from p_existing then
      raise exception 'This waste entry has changed. Refresh the report and try again.' using errcode = 'P0002';
    end if;
  end if;

  stock_day := to_char(p_waste_date, 'YYYY-MM-DD');
  if p_waste_date is null or not isfinite(p_waste_date)
    or (p_waste_date > (now() at time zone 'Asia/Bangkok')::date and stock_day is distinct from original."Date") then
    raise exception 'Choose a waste date on or before today.' using errcode = '22023';
  end if;
  if waste_reason is null or (waste_reason not in ('Expired', 'Damaged in handling', 'Quality check', 'Spill or drop', 'Other')
    and waste_reason is distinct from original."Reason") then
    raise exception 'Choose a waste reason.' using errcode = '22023';
  end if;

  -- Reason-only corrections preserve imported quantities, units and loss values.
  if (stock_day, batch_id, sku_id) = (original."Date", original."Batch_ID", original."SKU_ID")
    and p_quantity = original."Quantity"::text::numeric then
    update public."WasteReport" set "Reason" = waste_reason
    where ("Date", "Batch_ID", "SKU_ID") = (original."Date", original."Batch_ID", original."SKU_ID");
    return;
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Enter a positive quantity.' using errcode = '22023';
  end if;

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

  -- Serialize quantity increases for the destination batch with Log Waste.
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
  if (stock_day, batch_id, sku_id) is distinct from (original."Date", original."Batch_ID", original."SKU_ID")
    and exists (
      select 1 from public."WasteReport" waste
      where (waste."Date", waste."Batch_ID", waste."SKU_ID") = (stock_day, batch_id, sku_id)
    ) then
    raise exception 'A waste entry already exists for this SKU, batch, and date.' using errcode = '23505';
  end if;
  if p_quantity + coalesce((
    select sum(waste."Quantity"::numeric) from public."WasteReport" waste
    where waste."Batch_ID" = batch_id
      and (waste."Date", waste."Batch_ID", waste."SKU_ID") is distinct from (original."Date", original."Batch_ID", original."SKU_ID")
  ), 0) > batch_quantity then
    raise exception 'Total logged waste cannot exceed the quantity received for this batch.' using errcode = '22023';
  end if;

  loss := round(p_quantity * batch_cost / batch_quantity, 6);
  if p_existing is null then
    insert into public."WasteReport" ("Date", "Batch_ID", "SKU_ID", "Quantity", "Base_Unit", "Value_Of_Loss_USD", "Reason")
    values (stock_day, batch_id, sku_id, p_quantity, stock_unit, loss, waste_reason);
  else
    update public."WasteReport"
    set "Date" = stock_day, "Batch_ID" = batch_id, "SKU_ID" = sku_id, "Quantity" = p_quantity,
      "Base_Unit" = stock_unit, "Value_Of_Loss_USD" = loss, "Reason" = waste_reason
    where ("Date", "Batch_ID", "SKU_ID") = (original."Date", original."Batch_ID", original."SKU_ID");
  end if;
end;
$save$;

create or replace function stocksophie_waste.record_waste(
  p_waste_date date, p_sku_id text, p_batch_id text, p_quantity numeric, p_reason text
) returns void
language sql
security invoker
set search_path = ''
as $record$
  select stocksophie_waste.save_waste(p_waste_date, p_sku_id, p_batch_id, p_quantity, p_reason, null);
$record$;

create or replace function public.update_waste(
  p_waste_date date, p_sku_id text, p_batch_id text, p_quantity numeric, p_reason text,
  p_existing jsonb
) returns void
language plpgsql
set search_path = ''
as $update$
begin
  if p_existing is null then
    raise exception 'This waste entry has changed. Refresh the report and try again.' using errcode = 'P0002';
  end if;
  perform stocksophie_waste.save_waste(p_waste_date, p_sku_id, p_batch_id, p_quantity, p_reason, p_existing);
end;
$update$;

create or replace function stocksophie_waste.delete_waste(p_existing jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $delete$
begin
  if not public.can_log_waste() then
    raise exception 'Your account cannot log waste.' using errcode = '42501';
  end if;
  delete from public."WasteReport" waste
  where waste."Date" = p_existing->>'Date'
    and waste."Batch_ID" = p_existing->>'Batch_ID'
    and waste."SKU_ID" = p_existing->>'SKU_ID'
    and to_jsonb(waste) = p_existing;
  if not found then
    raise exception 'This waste entry has changed. Refresh the report and try again.' using errcode = 'P0002';
  end if;
end;
$delete$;

create or replace function public.delete_waste(p_existing jsonb) returns void
language sql
set search_path = ''
as $api$
  select stocksophie_waste.delete_waste(p_existing);
$api$;

revoke all on function stocksophie_waste.save_waste(date,text,text,numeric,text,jsonb),
  public.update_waste(date,text,text,numeric,text,jsonb), stocksophie_waste.delete_waste(jsonb),
  public.delete_waste(jsonb) from public, anon, authenticated;
grant execute on function stocksophie_waste.save_waste(date,text,text,numeric,text,jsonb),
  public.update_waste(date,text,text,numeric,text,jsonb), stocksophie_waste.delete_waste(jsonb),
  public.delete_waste(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
