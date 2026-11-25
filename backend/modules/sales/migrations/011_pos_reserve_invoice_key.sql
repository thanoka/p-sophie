begin;

create table public.sales_pos_reservations (
  id uuid primary key,
  entered_by uuid not null references auth.users(id),
  invoice_key text not null unique,
  reserved_at timestamptz not null default now()
);

alter table public.sales_pos_reservations enable row level security;
revoke all on table public.sales_pos_reservations from public, anon, authenticated;

-- Both callers hold the same transaction lock as checkout before allocating a key.
create function public.sales_next_receipt_key(store_date date)
returns text language plpgsql set search_path = ''
as $$
declare
  receipt_prefix text := 'INV-' || to_char(store_date, 'YYYYMMDD') || '-';
  receipt_sequence text;
begin
  select (coalesce(max(suffix::bigint),0) + 1)::text into receipt_sequence
  from (
    select substring(keys.invoice_key from length(receipt_prefix) + 1) as suffix
    from (
      select p."Invoice_Key" as invoice_key from public."POS" p where p."Invoice_Key" like receipt_prefix || '%'
      union all
      select r.invoice_key from public.sales_pos_reservations r where r.invoice_key like receipt_prefix || '%'
      union all
      select i.invoice_key from public.sales_pos_invoices i where i.invoice_key like receipt_prefix || '%'
    ) keys
  ) suffixes
  where suffix ~ '^[0-9]{1,15}$';
  return receipt_prefix || lpad(receipt_sequence, greatest(3, length(receipt_sequence)), '0');
end;
$$;

create function public.sales_reserve_pos_invoice(invoice_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  existing_key text;
  existing_owner uuid;
begin
  if invoice_id is null then
    raise exception 'A draft invoice is required.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(190731, 1);
  select i.invoice_key, i.entered_by into existing_key, existing_owner
    from public.sales_pos_invoices i where i.id = invoice_id
  union all
  select r.invoice_key, r.entered_by from public.sales_pos_reservations r where r.id = invoice_id
  limit 1;
  if found then
    if actor <> existing_owner then
      raise exception 'This bill number belongs to another cashier.' using errcode = '42501';
    end if;
    return existing_key;
  end if;

  existing_key := public.sales_next_receipt_key((clock_timestamp() at time zone 'Asia/Bangkok')::date);
  insert into public.sales_pos_reservations (id,entered_by,invoice_key) values (invoice_id,actor,existing_key);
  return existing_key;
end;
$$;

revoke all on function public.sales_next_receipt_key(date), public.sales_reserve_pos_invoice(uuid) from public, anon, authenticated;
grant execute on function public.sales_reserve_pos_invoice(uuid) to authenticated;

create or replace function public.sales_finalize_pos_invoice(target_id uuid)
returns void language plpgsql set search_path = ''
as $$
declare
  bill public.sales_pos_invoices%rowtype;
  reservation public.sales_pos_reservations%rowtype;
  receipt_key text;
  sold_at_instant timestamptz;
  applied_promotion text;
  applied_discount numeric;
begin
  perform pg_advisory_xact_lock(190731, 1);
  select * into strict bill from public.sales_pos_invoices i where i.id = target_id for update;
  if bill.invoice_key is not null then
    return;
  end if;

  select * into reservation from public.sales_pos_reservations r where r.id = bill.id;
  if found then
    if reservation.entered_by <> bill.entered_by then
      raise exception 'This bill number belongs to another cashier.' using errcode = '42501';
    end if;
    receipt_key := reservation.invoice_key;
    if exists (select 1 from public."POS" p where p."Invoice_Key" = receipt_key) then
      raise exception 'The reserved bill number is already in the POS table.' using errcode = '23505';
    end if;
  else
    receipt_key := public.sales_next_receipt_key(bill.sold_at::date);
  end if;
  sold_at_instant := date_trunc('second', bill.sold_at) at time zone 'Asia/Bangkok';

  -- Keep the already recorded monetary and stock-related values when migrating legacy keys.
  update public."POS" p
    set "Invoice_Key" = receipt_key, "Order_DateTime" = sold_at_instant
    where p."Invoice_Key" = 'POS-' || bill.id::text;

  if not found then
    with sale_rows as (
      select l.payload->>'menuId' as menu_id,
        (l.payload->>'quantity')::numeric as quantity,
        (l.payload->>'unitPrice')::numeric as unit_price,
        (l.payload->>'discount')::numeric as discount,
        nullif(l.payload->>'promotionId', '') as promotion_id,
        cost.ingredient_cost
      from public.sales_pos_lines l
      cross join lateral (
        select case when count(*) = count(lot.unit_cost)
          then sum(u.quantity * lot.unit_cost) end as ingredient_cost
        from public.operations_sale_usage u
        join public.operations_lots lot on lot.id = u.lot_id
        where u.sale_line = 'sales:' || l.id
      ) cost
      where l.invoice_id = bill.id
    )
    insert into public."POS" ("Order_DateTime", "Invoice_Key", "Menu_SKU_ID", "Quantity",
      "Price_Per_Item_USD", "Discount_USD", "Revenue_USD", "Order_Type", "Promotion_ID", "Profit_USD")
    select sold_at_instant, receipt_key, menu_id, sum(quantity)::bigint,
      round(sum(unit_price * quantity) / sum(quantity), 2), sum(discount), sum(unit_price * quantity - discount),
      case bill.request->>'channel' when 'Dine-in' then 'Dine in' when 'Takeaway' then 'Take away' else bill.request->>'channel' end,
      max(promotion_id),
      case when count(ingredient_cost) = count(*)
        then round(sum(unit_price * quantity - discount - ingredient_cost), 2) end
    from sale_rows
    group by menu_id;

    if not found then
      raise exception 'The POS bill has no recorded sale lines.' using errcode = '22023';
    end if;
  end if;

  applied_promotion := bill.quote->'promotion'->>'id';
  applied_discount := (bill.quote->>'discount')::numeric;
  if applied_promotion is not null and applied_discount > 0 then
    update public."Promotion" p
      set "Redeemed_Orders" = coalesce(p."Redeemed_Orders", 0) + 1,
          "Discount_USD" = round(coalesce(p."Discount_USD", 0) + applied_discount, 2),
          "Discounted_Order_Revenue_USD" = round(coalesce(p."Discounted_Order_Revenue_USD", 0) + (bill.quote->>'net')::numeric, 2)
      where p."Promotion_ID" = applied_promotion;
  end if;
  update public.sales_pos_invoices set invoice_key = receipt_key where id = target_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
