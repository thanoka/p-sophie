begin;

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
        coalesce(p."Redeemed_Orders",0)::numeric + (select count(distinct coalesce(l.invoice_id::text,l.id))
          from public.sales_pos_lines l where l.payload->>'status' = 'paid' and l.payload->>'promotionId' = p."Promotion_ID")
        < btrim(p."Usage_Limit")::numeric
      else false end
  order by p."Promotion_Name", p."Promotion_ID";
$$;

-- A POS offer is a preset only when every configured menu item can be sold today.
create function public.sales_invoice_presets(channel text, priced_at timestamp)
returns setof jsonb language sql stable set search_path = ''
as $$
  select o from public.sales_invoice_offers(channel,priced_at) offer(o)
  where jsonb_array_length(o->'items') between 1 and 50
    and not exists (
      select 1 from jsonb_array_elements(o->'items') required
      left join public."Menu" m on m."SKU_ID" = required->>'menuId'
      where (required->>'quantity')::numeric not between 1 and 999999
        or m."SKU_ID" is null or lower(coalesce(m."Status",'')) = 'discontinued'
        or m."Menu_Price ($)" is null or m."Menu_Price ($)" not between 0 and 9999999.99
        or nullif(btrim(m."Available_From"),'') > to_char(priced_at,'YYYY-MM-DD')
        or nullif(btrim(m."Available_Through"),'') < to_char(priced_at,'YYYY-MM-DD')
    )
  order by o->>'name',o->>'id';
$$;

create or replace function public.sales_list_pos_offers(channel text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return coalesce((select jsonb_agg(preset) from public.sales_invoice_presets(channel,
    statement_timestamp() at time zone 'Asia/Bangkok') presets(preset)), '[]'::jsonb);
end;
$$;

create function public.sales_price_preset_invoice(items jsonb, channel text, promotion_id text, priced_at timestamp)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  preset jsonb;
  min_sets numeric;
  max_sets numeric;
  matched integer;
  quote jsonb;
  reason text;
begin
  if nullif(promotion_id,'') is null then
    return public.sales_price_invoice(items,channel,null,priced_at);
  end if;
  select p.offer into preset from public.sales_invoice_presets(channel,priced_at) p(offer)
    where p.offer->>'id' = promotion_id;

  if preset is null then
    reason := 'unavailable';
  elsif jsonb_typeof(items) = 'array' then
    select count(sold), min((sold->>'quantity')::numeric / (required->>'quantity')::numeric),
      max((sold->>'quantity')::numeric / (required->>'quantity')::numeric)
    into matched,min_sets,max_sets
    from jsonb_array_elements(preset->'items') required
    left join jsonb_array_elements(items) sold on sold->>'menuId' = required->>'menuId';
    if matched <> jsonb_array_length(preset->'items') or matched <> jsonb_array_length(items)
      or min_sets is null or min_sets <> max_sets or min_sets <> trunc(min_sets) or min_sets < 1 then
      reason := 'preset';
    end if;
  end if;

  if reason is not null then
    quote := public.sales_price_invoice(items,channel,null,priced_at);
    return quote || jsonb_build_object('promotion',preset,'issue',reason);
  end if;
  return public.sales_price_invoice(items,channel,promotion_id,priced_at);
end;
$$;

create or replace function public.sales_quote_invoice(items jsonb, channel text, promotion_id text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return public.sales_price_preset_invoice(items,channel,promotion_id,statement_timestamp() at time zone 'Asia/Bangkok');
end;
$$;

create or replace function public.sales_checkout_invoice(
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
  current_quote := public.sales_price_preset_invoice(items,channel,promotion_id,priced_at);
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

revoke all on function public.sales_invoice_presets(text,timestamp),
  public.sales_price_preset_invoice(jsonb,text,text,timestamp) from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
