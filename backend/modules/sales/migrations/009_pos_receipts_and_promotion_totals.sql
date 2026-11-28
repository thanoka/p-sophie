begin;

select pg_advisory_xact_lock(190731, 1);

alter table public.sales_pos_invoices add column invoice_key text unique;

alter table public."Promotion"
  alter column "Channel" set default 'All',
  alter column "Weekdays" set default 'All';

create function public.sales_format_promotion_values()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new."Discount_Rate" := trim_scale(new."Discount_Rate");
  new."Fixed_Discount_USD" := round(new."Fixed_Discount_USD", 2);
  new."Minimum_Basket_USD" := round(new."Minimum_Basket_USD", 2);
  new."Discount_USD" := round(new."Discount_USD", 2);
  new."Discounted_Order_Revenue_USD" := round(new."Discounted_Order_Revenue_USD", 2);
  return new;
end;
$$;

revoke all on function public.sales_format_promotion_values() from public, anon, authenticated;

create trigger sales_format_promotion_values
before insert or update of "Discount_Rate", "Fixed_Discount_USD", "Minimum_Basket_USD"
on public."Promotion"
for each row execute function public.sales_format_promotion_values();

update public."Promotion" p
set "Channel" = coalesce(nullif(btrim(p."Channel"), ''), 'All'),
    "Weekdays" = coalesce(nullif(btrim(p."Weekdays"), ''), 'All'),
    "Discount_Rate" = p."Discount_Rate"
where exists (select 1 from public.sales_promotion_details d where d.id = p."Promotion_ID");

create function public.sales_finalize_pos_invoice(target_id uuid)
returns void language plpgsql set search_path = ''
as $$
declare
  bill public.sales_pos_invoices%rowtype;
  receipt_prefix text;
  receipt_sequence text;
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

  -- sold_at uses Bangkok wall time. The receipt should use the same business date as the sale.
  receipt_prefix := 'INV-' || to_char(bill.sold_at, 'YYYYMMDD') || '-';
  select (coalesce(max(substring(p."Invoice_Key" from '-([0-9]{1,15})$')::bigint), 0) + 1)::text
    into receipt_sequence
    from public."POS" p
    where p."Invoice_Key" like receipt_prefix || '%';
  receipt_key := receipt_prefix || lpad(receipt_sequence, greatest(3, length(receipt_sequence)), '0');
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

revoke all on function public.sales_finalize_pos_invoice(uuid) from public, anon, authenticated;

create or replace function public.sales_write_invoice_to_pos()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform public.sales_finalize_pos_invoice(new.id);
  return null;
end;
$$;

-- Include unmirrored standalone sales without counting issued receipts twice.
create or replace function public.sales_invoice_offers(channel text, priced_at timestamp)
returns setof jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('id',p."Promotion_ID", 'name',p."Promotion_Name", 'kind',p."Type",
    'percent', case when p."Type" <> 'Fixed off' then p."Discount_Rate" * 100 end,
    'fixedAmount', case when p."Type" = 'Fixed off' then p."Fixed_Discount_USD" end,
    'minimum', coalesce(p."Minimum_Basket_USD",0), 'items', coalesce((
      select jsonb_agg(jsonb_build_object('menuId', items.sku, 'quantity', items.quantity) order by items.sku)
      from (
        select i."Menu_SKU_ID" as sku, max(coalesce(i."Qty_Required",1)) as quantity
        from public."Promotion_Items" i where i."Promotion_ID" = p."Promotion_ID"
          and ((p."Type" = 'Bundle percent' and lower(btrim(i."Rule")) in ('required bundle component','item'))
            or (p."Type" <> 'Bundle percent' and lower(btrim(i."Rule")) in ('item','eligible discounted item')))
        group by i."Menu_SKU_ID"
      ) items
    ), '[]'::jsonb))
  from public."Promotion" p
  left join public.sales_promotion_details d on d.id = p."Promotion_ID"
  where channel in ('Dine-in','Takeaway','Delivery')
    and (p."Type" in ('Item percent','Bundle percent','Order percent') and p."Discount_Rate" > 0 and p."Discount_Rate" <= 1
      or p."Type" = 'Fixed off' and p."Fixed_Discount_USD" > 0 and p."Fixed_Discount_USD" <= 9999999.99)
    and case when d.id is not null then d.status = 'Approved'
      else lower(coalesce(p."Status_at_2027_12_31",'')) in ('active','expired','planned','approved') end
    and to_char(priced_at,'YYYY-MM-DD') between p."Start_Date" and p."End_Date"
    and regexp_replace(lower(coalesce(p."Channel",'')), '[^a-z]', '', 'g') in (
      '', 'all', regexp_replace(lower(channel), '[^a-z]', '', 'g'))
    and (lower(btrim(coalesce(p."Weekdays",''))) in ('','all','daily','every day')
      or exists (select 1 from regexp_split_to_table(lower(p."Weekdays"), ',') day
        where left(btrim(day),3) = (array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from priced_at)::integer]))
    and priced_at::time >= public.sales_promotion_hour(p."Hours_Start_Inclusive", time '00:00')
    and priced_at::time < public.sales_promotion_hour(p."Hours_End_Exclusive", time '24:00')
    and case when lower(btrim(coalesce(p."Usage_Limit",''))) in ('','unlimited') then true
      when btrim(p."Usage_Limit") ~ '^[0-9]{1,12}$' then
        coalesce(p."Redeemed_Orders",0)::numeric + (select count(*)
          from public.sales_pos_lines l where l.invoice_id is null and l.payload->>'status' = 'paid' and l.payload->>'promotionId' = p."Promotion_ID")
        < btrim(p."Usage_Limit")::numeric
      else false end
  order by p."Promotion_Name", p."Promotion_ID";
$$;

create or replace function public.sales_price_pos(menu_id text, quantity integer, channel text, priced_at timestamp)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  store_day text := to_char(priced_at, 'YYYY-MM-DD');
  store_weekday text := (array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from priced_at)::integer];
  unit_price numeric;
  gross numeric;
  offer record;
begin
  if quantity is null or quantity not between 1 and 999999 or channel is null
    or channel not in ('Dine-in','Takeaway','Delivery') then
    raise exception 'Choose a menu item, quantity, and sales channel.' using errcode = '22023';
  end if;
  select round(m."Menu_Price ($)"::numeric,2) into unit_price from public."Menu" m
    where m."SKU_ID" = menu_id and lower(coalesce(m."Status",'')) <> 'discontinued'
      and (nullif(btrim(m."Available_From"),'') is null or m."Available_From" <= store_day)
      and (nullif(btrim(m."Available_Through"),'') is null or m."Available_Through" >= store_day)
      and m."Menu_Price ($)" between 0 and 9999999.99;
  if unit_price is null then
    raise exception 'This menu item is unavailable or has no price.' using errcode = '22023';
  end if;
  gross := unit_price * quantity;

  -- Order-level discounts and bundles need the complete basket.
  -- The selected dish must have an explicit eligible item rule, including for fixed discounts.
  select candidate.* into offer from (
    select p."Promotion_ID" as id, p."Promotion_Name" as name, p."Type" as kind,
      case when p."Type" = 'Item percent' then p."Discount_Rate" * 100 end as percent,
      case when p."Type" = 'Fixed off' then p."Fixed_Discount_USD" end as fixed_amount,
      least(gross, 9999999.99, round(case
        when p."Type" = 'Item percent' then gross * p."Discount_Rate"
        else p."Fixed_Discount_USD" end, 2)) as discount
    from public."Promotion" p
    left join public.sales_promotion_details d on d.id = p."Promotion_ID"
    where (p."Type" = 'Item percent' and p."Discount_Rate" > 0 and p."Discount_Rate" <= 1
      or p."Type" = 'Fixed off' and p."Fixed_Discount_USD" > 0 and p."Fixed_Discount_USD" <= 9999999.99
        and not exists (select 1 from public."Promotion_Items" other
          where other."Promotion_ID" = p."Promotion_ID" and other."Menu_SKU_ID" is distinct from menu_id))
      and coalesce(p."Minimum_Basket_USD",0) = 0
      and case when d.id is not null then d.status = 'Approved'
        else lower(coalesce(p."Status_at_2027_12_31",'')) in ('active','expired','planned','approved') end
      and store_day between p."Start_Date" and p."End_Date"
      and regexp_replace(lower(coalesce(p."Channel",'')), '[^a-z]', '', 'g') in (
        '', 'all', regexp_replace(lower(channel), '[^a-z]', '', 'g'))
      and (lower(btrim(coalesce(p."Weekdays",''))) in ('','all','daily','every day')
        or exists (select 1 from regexp_split_to_table(lower(p."Weekdays"), ',') day
          where left(btrim(day),3) = store_weekday))
      and priced_at::time >= public.sales_promotion_hour(p."Hours_Start_Inclusive", time '00:00')
      and priced_at::time < public.sales_promotion_hour(p."Hours_End_Exclusive", time '24:00')
      and exists (
        select 1 from public."Promotion_Items" i
        where i."Promotion_ID" = p."Promotion_ID" and i."Menu_SKU_ID" = menu_id
          and lower(btrim(i."Rule")) in ('item','eligible discounted item')
          and coalesce(i."Qty_Required",1) between 1 and quantity
      )
      and case when lower(btrim(coalesce(p."Usage_Limit",''))) in ('','unlimited') then true
        when btrim(p."Usage_Limit") ~ '^[0-9]{1,12}$' then
          coalesce(p."Redeemed_Orders",0)::numeric + (select count(*) from public.sales_pos_lines line
            where line.invoice_id is null and line.payload->>'status' = 'paid' and line.payload->>'promotionId' = p."Promotion_ID")
          < btrim(p."Usage_Limit")::numeric
        else false end
  ) candidate
  where candidate.discount > 0
  order by candidate.discount desc, candidate.id limit 1;

  return jsonb_build_object(
    'unitPrice',unit_price, 'subtotal',gross, 'discount',coalesce(offer.discount,0),
    'net',gross-coalesce(offer.discount,0),
    'promotion', case when offer.id is not null then jsonb_build_object(
      'id',offer.id,'name',offer.name,'percent',offer.percent,'fixedAmount',offer.fixed_amount) end
  );
end;
$$;

do $$
declare
  bill_id uuid;
begin
  for bill_id in select i.id from public.sales_pos_invoices i where i.invoice_key is null order by i.sold_at, i.id loop
    perform public.sales_finalize_pos_invoice(bill_id);
  end loop;
end;
$$;

commit;
