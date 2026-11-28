begin;

-- Presets and order-wide offers can both be selected in the POS.
create function public.sales_mixed_pos_offers(channel text, priced_at timestamp)
returns setof jsonb language sql stable set search_path = ''
as $$
  select p.offer from public.sales_invoice_presets(channel,priced_at) p(offer)
  union all
  select o.offer from public.sales_invoice_offers(channel,priced_at) o(offer)
  where o.offer->>'kind' in ('Order percent','Fixed off') and jsonb_array_length(o.offer->'items') = 0
    and not exists (select 1 from public."Promotion_Items" i
      where i."Promotion_ID" = o.offer->>'id' and i."Menu_SKU_ID" is not null);
$$;

create function public.sales_list_mixed_pos_offers(channel text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return coalesce((select jsonb_agg(o.offer order by o.offer->>'name',o.offer->>'id')
    from public.sales_mixed_pos_offers(channel,statement_timestamp() at time zone 'Asia/Bangkok') o(offer)), '[]'::jsonb);
end;
$$;

create function public.sales_mark_quote_lines(quote jsonb, source text)
returns jsonb language sql immutable set search_path = ''
as $$
  select quote || jsonb_build_object('items', coalesce(jsonb_agg(item || jsonb_build_object('source',source) order by seq),'[]'::jsonb))
  from jsonb_array_elements(quote->'items') with ordinality lines(item,seq);
$$;

create function public.sales_price_mixed_invoice(items jsonb, channel text, promotion_id text,
  preset_count integer, priced_at timestamp)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  offer jsonb;
  extra_quote jsonb := '{"items":[],"subtotal":0,"discount":0,"net":0,"promotion":null,"issue":null}';
  preset jsonb;
  promo_quote jsonb;
begin
  if jsonb_typeof(items) is distinct from 'array' or channel is null or channel not in ('Dine-in','Takeaway','Delivery')
    or preset_count is null or preset_count not between 1 and 999999 then
    raise exception 'Choose a sales channel and enter valid quantities.' using errcode = '22023';
  end if;
  if nullif(promotion_id,'') is null then
    return public.sales_mark_quote_lines(public.sales_price_invoice(items,channel,null,priced_at),'menu');
  end if;
  select o.available into offer from public.sales_mixed_pos_offers(channel,priced_at) o(available)
    where o.available->>'id' = promotion_id;

  if offer is not null and jsonb_array_length(offer->'items') = 0 then
    if jsonb_array_length(items) = 0 then
      return extra_quote || jsonb_build_object('promotion',offer,'issue','items');
    end if;
    return public.sales_mark_quote_lines(public.sales_price_invoice(items,channel,promotion_id,priced_at),'menu');
  end if;

  if jsonb_array_length(items) > 0 then
    extra_quote := public.sales_mark_quote_lines(public.sales_price_invoice(items,channel,null,priced_at),'menu');
  end if;
  if offer is null then
    return extra_quote || jsonb_build_object('issue','unavailable');
  end if;

  select jsonb_agg(jsonb_build_object('menuId',i->>'menuId','quantity',
    (i->>'quantity')::numeric * preset_count) order by seq) into preset
    from jsonb_array_elements(offer->'items') with ordinality p(i,seq);
  promo_quote := public.sales_mark_quote_lines(public.sales_price_preset_invoice(preset,channel,promotion_id,priced_at),'promotion');
  return promo_quote || jsonb_build_object('items',(promo_quote->'items') || (extra_quote->'items'),
    'subtotal',(promo_quote->>'subtotal')::numeric + (extra_quote->>'subtotal')::numeric,
    'net',(promo_quote->>'net')::numeric + (extra_quote->>'net')::numeric);
end;
$$;

create function public.sales_quote_mixed_invoice(items jsonb, channel text, promotion_id text, preset_count integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return public.sales_price_mixed_invoice(items,channel,promotion_id,preset_count,statement_timestamp() at time zone 'Asia/Bangkok');
end;
$$;

create function public.sales_checkout_mixed_invoice(
  invoice_id uuid, items jsonb, channel text, promotion_id text, preset_count integer, expected_quote jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  request jsonb := jsonb_build_object('items',items,'channel',channel,'promotionId',promotion_id,'presetCount',preset_count);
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
  current_quote := public.sales_price_mixed_invoice(items,channel,promotion_id,preset_count,priced_at);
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
  update public.sales_pos_lines l set invoice_id = sales_checkout_mixed_invoice.invoice_id
  where l.id in (select value->>'id' from jsonb_array_elements(sale_lines));
  return jsonb_build_object('status','saved');
end;
$$;

revoke all on function public.sales_mixed_pos_offers(text,timestamp),
  public.sales_mark_quote_lines(jsonb,text), public.sales_price_mixed_invoice(jsonb,text,text,integer,timestamp),
  public.sales_list_mixed_pos_offers(text), public.sales_quote_mixed_invoice(jsonb,text,text,integer),
  public.sales_checkout_mixed_invoice(uuid,jsonb,text,text,integer,jsonb) from public, anon, authenticated;
grant execute on function public.sales_list_mixed_pos_offers(text), public.sales_quote_mixed_invoice(jsonb,text,text,integer),
  public.sales_checkout_mixed_invoice(uuid,jsonb,text,text,integer,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
