begin;

create table public.sales_pos_invoices (
  id uuid primary key,
  entered_by uuid not null references auth.users(id),
  sold_at timestamp not null,
  request jsonb not null,
  quote jsonb not null
);
alter table public.sales_pos_invoices enable row level security;
revoke all on public.sales_pos_invoices from public, anon, authenticated;

alter table public.sales_pos_lines add column invoice_id uuid references public.sales_pos_invoices(id);
create index sales_pos_lines_invoice_idx on public.sales_pos_lines (invoice_id) where invoice_id is not null;

-- Includes only offers that can be used in this channel and time window.
create function public.sales_invoice_offers(channel text, priced_at timestamp)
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
          and ((p."Type" = 'Bundle percent' and lower(btrim(i."Rule")) = 'required bundle component')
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
        coalesce(p."Redeemed_Orders",0)::numeric + (select count(distinct coalesce(l.invoice_id::text,l.id))
          from public.sales_pos_lines l where l.payload->>'status' = 'paid' and l.payload->>'promotionId' = p."Promotion_ID")
        < btrim(p."Usage_Limit")::numeric
      else false end
  order by p."Promotion_Name", p."Promotion_ID";
$$;

create function public.sales_list_pos_offers(channel text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return coalesce((select jsonb_agg(offer) from public.sales_invoice_offers(channel,
    statement_timestamp() at time zone 'Asia/Bangkok') offer
    where offer->>'kind' not in ('Item percent','Bundle percent') or jsonb_array_length(offer->'items') > 0), '[]'::jsonb);
end;
$$;

create function public.sales_price_invoice(items jsonb, channel text, promotion_id text, priced_at timestamp)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  store_day text := to_char(priced_at,'YYYY-MM-DD');
  requested_item jsonb;
  menu_id text;
  units numeric;
  unit_price numeric;
  priced_items jsonb := '[]';
  quote_items jsonb;
  offer jsonb;
  kind text;
  issue text;
  bundle_count integer;
  subtotal numeric;
  eligible_total numeric;
  discount numeric := 0;
begin
  if channel is null or channel not in ('Dine-in','Takeaway','Delivery')
    or jsonb_typeof(items) is distinct from 'array' then
    raise exception 'Choose a sales channel and add menu items.' using errcode = '22023';
  end if;
  if jsonb_array_length(items) not between 1 and 50 or exists (
    select 1 from jsonb_array_elements(items) value group by value->>'menuId' having count(*) > 1
  ) then
    raise exception 'Add between 1 and 50 different menu items.' using errcode = '22023';
  end if;

  for requested_item in select value from jsonb_array_elements(items)
  loop
    menu_id := requested_item->>'menuId';
    units := (requested_item->>'quantity')::numeric;
    if units is null or units not between 1 and 999999 or units <> trunc(units) then
      raise exception 'Enter a valid quantity for each item.' using errcode = '22023';
    end if;
    select round(m."Menu_Price ($)"::numeric,2) into unit_price from public."Menu" m
      where m."SKU_ID" = menu_id and lower(coalesce(m."Status",'')) <> 'discontinued'
        and (nullif(btrim(m."Available_From"),'') is null or m."Available_From" <= store_day)
        and (nullif(btrim(m."Available_Through"),'') is null or m."Available_Through" >= store_day)
        and m."Menu_Price ($)" between 0 and 9999999.99;
    if unit_price is null then
      raise exception 'This menu item is unavailable or has no price.' using errcode = '22023';
    end if;
    priced_items := priced_items || jsonb_build_array(jsonb_build_object(
      'menuId',menu_id,'quantity',units,'unitPrice',unit_price,'subtotal',units*unit_price));
  end loop;

  select coalesce(sum((value->>'subtotal')::numeric),0) into subtotal from jsonb_array_elements(priced_items);
  if nullif(promotion_id,'') is not null then
    select available into offer from public.sales_invoice_offers(channel,priced_at) available
      where available->>'id' = promotion_id;
    kind := offer->>'kind';
    if offer is null then
      issue := 'unavailable';
    elsif subtotal < (offer->>'minimum')::numeric then
      issue := 'minimum';
    elsif kind = 'Bundle percent' then
      select min(floor(coalesce((sold->>'quantity')::numeric,0) / nullif((required->>'quantity')::numeric,0))::integer)
      into bundle_count
      from jsonb_array_elements(offer->'items') required
      left join jsonb_array_elements(priced_items) sold on sold->>'menuId' = required->>'menuId';
      if coalesce(bundle_count,0) < 1 then issue := 'bundle'; end if;
    end if;
  end if;

  -- Allocate a basket discount in cents; telescoping rounded shares preserve the exact total.
  with basis as (
    select l.pos, l.item, case
      when offer is null or issue is not null then 0
      when kind = 'Bundle percent' then coalesce(bundle_count * (eligible->>'quantity')::numeric * (l.item->>'unitPrice')::numeric,0)
      when kind = 'Item percent' or (kind = 'Fixed off' and jsonb_array_length(offer->'items') > 0) then
        case when (l.item->>'quantity')::numeric >= (eligible->>'quantity')::numeric then (l.item->>'subtotal')::numeric else 0 end
      else (l.item->>'subtotal')::numeric end as amount
    from jsonb_array_elements(priced_items) with ordinality as l(item,pos)
    left join jsonb_array_elements(offer->'items') eligible on eligible->>'menuId' = l.item->>'menuId'
  ), running as (
    select *, sum(amount) over (order by pos) as through, sum(amount) over () as total from basis
  ), allocations as (
    select *, case when total > 0 then least(total,9999999.99,
      round(case when kind = 'Fixed off' then (offer->>'fixedAmount')::numeric
      else total * (offer->>'percent')::numeric / 100 end,2)) else 0 end as total_discount
    from running
  ), shares as (
    select item,pos,total,total_discount,case when total > 0
      then round(total_discount*through/total,2) - round(total_discount*(through-amount)/total,2)
      else 0 end as share from allocations
  )
  select jsonb_agg(s.item || jsonb_build_object(
    'discount',s.share,'net',(s.item->>'subtotal')::numeric-s.share) order by s.pos),
    coalesce(max(s.total),0),coalesce(max(s.total_discount),0)
  into quote_items,eligible_total,discount from shares s;

  if offer is not null and issue is null and (eligible_total = 0 or discount = 0) then issue := 'items'; end if;
  return jsonb_build_object('items',quote_items,'subtotal',subtotal,'discount',discount,
    'net',subtotal-discount,'promotion',offer,'issue',issue);
end;
$$;

create function public.sales_quote_invoice(items jsonb, channel text, promotion_id text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return public.sales_price_invoice(items,channel,promotion_id,statement_timestamp() at time zone 'Asia/Bangkok');
end;
$$;

create function public.sales_checkout_invoice(
  invoice_id uuid, items jsonb, channel text, promotion_id text, expected_quote jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  request jsonb := jsonb_build_object('items',items,'channel',channel,'promotionId',promotion_id);
  priced_at timestamp;
  current_quote jsonb;
  previous public.sales_pos_invoices%rowtype;
  sale_lines jsonb;
begin
  if invoice_id is null or jsonb_typeof(expected_quote) is distinct from 'object' then
    raise exception 'A confirmed sale price is required.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(190731,1);
  select * into previous from public.sales_pos_invoices b where b.id = invoice_id;
  if found then
    if previous.entered_by = actor and previous.request = request and previous.quote = expected_quote then
      return jsonb_build_object('status','saved');
    end if;
    raise exception 'This sale line is already recorded.' using errcode = '23505';
  end if;

  priced_at := clock_timestamp() at time zone 'Asia/Bangkok';
  current_quote := public.sales_price_invoice(items,channel,promotion_id,priced_at);
  if current_quote is distinct from expected_quote or current_quote->>'issue' is not null then
    return jsonb_build_object('status','quote_changed','quote',current_quote);
  end if;

  select jsonb_agg(jsonb_build_object('id','POS-' || invoice_id::text || '-' || seq,
    'soldAt',to_char(priced_at,'YYYY-MM-DD"T"HH24:MI:SS'),'menuId',q->>'menuId','channel',channel,
    'quantity',q->'quantity','unitPrice',q->'unitPrice','discount',q->'discount',
    'promotionId',case when (q->>'discount')::numeric > 0 then coalesce(promotion_id,'') else '' end,
    'status','paid') order by seq) into sale_lines
  from jsonb_array_elements(current_quote->'items') with ordinality as line(q,seq);

  insert into public.sales_pos_invoices(id,entered_by,sold_at,request,quote)
    values (invoice_id,actor,priced_at,request,current_quote);
  if public.sales_record_pos(sale_lines) <> jsonb_array_length(sale_lines) then
    raise exception 'This sale line is already recorded.' using errcode = '23505';
  end if;
  update public.sales_pos_lines l set invoice_id = sales_checkout_invoice.invoice_id
  where l.id in (select value->>'id' from jsonb_array_elements(sale_lines));
  return jsonb_build_object('status','saved');
end;
$$;

create or replace function public.sales_read_pos(history_date date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  if history_date is null then
    return coalesce((select jsonb_agg(l.payload || case when l.invoice_id is null then '{}'::jsonb
      else jsonb_build_object('invoiceId',l.invoice_id) end order by l.sold_at desc,l.id) from (
      select payload,sold_at,id,invoice_id from public.sales_pos_lines order by sold_at desc,id limit 1000) l), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',p."Invoice_Key" || ' / ' || p."Menu_SKU_ID",
    'soldAt',to_char(p."Order_DateTime" at time zone 'Asia/Bangkok','YYYY-MM-DD"T"HH24:MI:SS'),
    'menuId',p."Menu_SKU_ID",'channel',p."Order_Type",'quantity',p."Quantity",
    'unitPrice',p."Price_Per_Item_USD",'discount',coalesce(p."Discount_USD",0),
    'promotionId',coalesce(p."Promotion_ID",''),'status','paid')
    order by p."Order_DateTime" desc,p."Invoice_Key",p."Menu_SKU_ID") from public."POS" p
    where p."Order_DateTime" >= history_date::timestamp at time zone 'Asia/Bangkok'
      and p."Order_DateTime" < (history_date + 1)::timestamp at time zone 'Asia/Bangkok'), '[]'::jsonb);
end;
$$;

revoke all on function public.sales_invoice_offers(text,timestamp),
  public.sales_price_invoice(jsonb,text,text,timestamp), public.sales_list_pos_offers(text),
  public.sales_quote_invoice(jsonb,text,text), public.sales_checkout_invoice(uuid,jsonb,text,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.sales_list_pos_offers(text), public.sales_quote_invoice(jsonb,text,text),
  public.sales_checkout_invoice(uuid,jsonb,text,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
