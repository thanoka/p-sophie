begin;

-- Promotion hours occur as both bare hours (13) and clock times (13:00).
create function public.sales_promotion_hour(value text, fallback time)
returns time language sql immutable set search_path = ''
as $$
  select case
    when nullif(btrim(value),'') is null then fallback
    when btrim(value) ~ '^([0-9]|[01][0-9]|2[0-4])$' then (btrim(value) || ':00')::time
    when btrim(value) ~ '^([0-9]|[01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
      or btrim(value) in ('24:00','24:00:00') then btrim(value)::time
  end;
$$;

create function public.sales_price_pos(menu_id text, quantity integer, channel text, priced_at timestamp)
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
            where line.payload->>'status' = 'paid' and line.payload->>'promotionId' = p."Promotion_ID")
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

create function public.sales_quote_pos(menu_id text, quantity integer, channel text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return public.sales_price_pos(menu_id,quantity,channel,statement_timestamp() at time zone 'Asia/Bangkok');
end;
$$;

create function public.sales_checkout_pos(
  line_id text, menu_id text, quantity integer, channel text, expected_quote jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  priced_at timestamp;
  current_quote jsonb;
  previous public.sales_pos_lines%rowtype;
begin
  if line_id is null or line_id !~ '^POS-[0-9a-f-]{36}$' or jsonb_typeof(expected_quote) is distinct from 'object' then
    raise exception 'A confirmed sale price is required.' using errcode = '22023';
  end if;

  -- The existing Sales write lock keeps checkout, price changes, and concurrent promo uses ordered.
  perform pg_advisory_xact_lock(190731,1);
  select * into previous from public.sales_pos_lines l where l.id = line_id;
  if found then
    if previous.entered_by = actor and previous.payload->>'status' = 'paid'
      and previous.payload->>'menuId' = menu_id and previous.payload->>'channel' = channel
      and previous.payload->'quantity' = to_jsonb(quantity)
      and previous.payload->'unitPrice' = expected_quote->'unitPrice'
      and previous.payload->'discount' = expected_quote->'discount'
      and previous.payload->>'promotionId' = coalesce(expected_quote->'promotion'->>'id','') then
      return jsonb_build_object('status','saved');
    end if;
    raise exception 'This sale line is already recorded.' using errcode = '23505';
  end if;
  priced_at := clock_timestamp() at time zone 'Asia/Bangkok';
  current_quote := public.sales_price_pos(menu_id,quantity,channel,priced_at);
  if expected_quote is distinct from current_quote then
    return jsonb_build_object('status','quote_changed','quote',current_quote);
  end if;

  perform public.sales_record_pos(jsonb_build_array(jsonb_build_object(
    'id',line_id, 'soldAt',to_char(priced_at,'YYYY-MM-DD"T"HH24:MI:SS'), 'menuId',menu_id,
    'channel',channel, 'quantity',quantity, 'unitPrice',current_quote->'unitPrice',
    'discount',current_quote->'discount', 'promotionId',coalesce(current_quote->'promotion'->>'id',''), 'status','paid'
  )));
  return jsonb_build_object('status','saved');
end;
$$;

revoke all on function public.sales_promotion_hour(text,time), public.sales_price_pos(text,integer,text,timestamp),
  public.sales_quote_pos(text,integer,text), public.sales_checkout_pos(text,text,integer,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.sales_quote_pos(text,integer,text),
  public.sales_checkout_pos(text,text,integer,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
