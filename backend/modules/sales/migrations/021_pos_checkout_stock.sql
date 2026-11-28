begin;

-- Match the receipt, expiry, unit, and precision rules used when posting a sale.
create function public.sales_pos_recipe_stock(sale_date date)
returns table(menu_id text, sku text, quantity numeric, valid boolean, available numeric)
language sql stable set search_path = ''
as $$
  with stock as (
    select l.sku_id, sum(l.available) as available
    from public.operations_lots l
    where l.received_on <= sale_date and l.expires_on >= sale_date and l.available > 0
    group by l.sku_id
  )
  select b."Menu_SKU_ID", b."Ingredient_SKU_ID", sum(b."Quantity"::numeric),
    bool_and(coalesce(b."UOM" = s."Base_Unit" and b."Quantity" > 0 and b."Quantity" < 1000000000, false)),
    coalesce(st.available, 0)
  from public."BOM" b
  left join public."SKU_Master" s on s."SKU_ID" = b."Ingredient_SKU_ID"
  left join stock st on st.sku_id = b."Ingredient_SKU_ID"
  group by b."Menu_SKU_ID", b."Ingredient_SKU_ID", st.available;
$$;

create or replace function public.sales_pos_available_menu()
returns text[] language plpgsql stable security definer set search_path = ''
as $$
declare
  sale_date date := (statement_timestamp() at time zone 'Asia/Bangkok')::date;
  menu_ids text[];
begin
  perform public.sales_require_member();
  select coalesce(array_agg(r.menu_id order by r.menu_id), '{}'::text[]) into menu_ids
  from (
    select s.menu_id
    from public.sales_pos_recipe_stock(sale_date) s
    where s.menu_id is not null
    group by s.menu_id
    having bool_and(s.valid and s.quantity between 0.001 and 999999999999999.999
      and s.quantity = round(s.quantity, 3) and s.available >= s.quantity)
  ) r;
  return menu_ids;
end;
$$;

create function public.sales_pos_has_stock(items jsonb, sale_date date)
returns boolean language sql stable set search_path = ''
as $$
  with requirements as (
    select i.quantity as units, r.sku, r.valid, r.quantity * i.quantity as required, r.available
    from jsonb_to_recordset(items) i("menuId" text, quantity numeric)
    left join public.sales_pos_recipe_stock(sale_date) r on r.menu_id = i."menuId"
  )
  select exists (select 1 from requirements)
    and not exists (
      select 1 from requirements r
      where not coalesce(r.valid and r.units between 1 and 999999 and r.units = trunc(r.units)
        and r.required between 0.001 and 999999999999999.999 and r.required = round(r.required, 3), false)
    )
    and not exists (
      select 1 from requirements r group by r.sku having sum(r.required) > max(r.available)
    );
$$;

create function public.sales_pos_check_bill_stock(items jsonb)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100 then
    raise exception 'Check the items and quantities in this bill.' using errcode = '22023';
  end if;
  return public.sales_pos_has_stock(items, (statement_timestamp() at time zone 'Asia/Bangkok')::date);
end;
$$;

revoke all on function public.sales_pos_recipe_stock(date), public.sales_pos_has_stock(jsonb,date),
  public.sales_pos_check_bill_stock(jsonb) from public, anon, authenticated;
grant execute on function public.sales_pos_check_bill_stock(jsonb) to authenticated;

create or replace function public.sales_pos_qr_status(bill_id uuid, confirm boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  payment public.sales_pos_qr_payments%rowtype;
  checkout jsonb;
  current_quote jsonb;
begin
  select p.* into payment from public.sales_pos_qr_payments p
  where p.invoice_id = bill_id and p.created_by = actor
  for no key update;

  if not found then
    raise exception 'QR checkout not found.' using errcode = 'P0002';
  end if;

  if payment.confirmed_at is not null then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', payment.invoice_key);
  end if;

  if payment.quote_changed or (confirm and payment.scanned_at is not null and payment.expires_at > clock_timestamp()) then
    current_quote := public.sales_quote_mixed_invoice(
      payment.draft->'items', payment.draft->>'channel', payment.draft->>'promotionId',
      (payment.draft->>'presetCount')::integer
    );

    if payment.quote_changed then
      return jsonb_build_object('status', 'quote_changed', 'quote', current_quote);
    end if;

    -- The fingerprint detects a changed price without retaining a second copy of the quote.
    if payment.quote_fingerprint is distinct from sha256(convert_to(current_quote::text, 'UTF8')) then
      checkout := jsonb_build_object('status', 'quote_changed', 'quote', current_quote);
    elsif not public.sales_pos_has_stock(current_quote->'items', (statement_timestamp() at time zone 'Asia/Bangkok')::date) then
      return jsonb_build_object('status', 'out_of_stock');
    else
      checkout := public.sales_checkout_mixed_invoice(
        bill_id, payment.draft->'items', payment.draft->>'channel', payment.draft->>'promotionId',
        (payment.draft->>'presetCount')::integer, current_quote
      );
    end if;

    if checkout->>'status' = 'quote_changed' then
      update public.sales_pos_qr_payments p set quote_changed = true where p.invoice_id = bill_id;
      return checkout;
    elsif checkout->>'status' = 'saved' and nullif(checkout->>'invoiceKey', '') is not null then
      update public.sales_pos_qr_payments p
      set confirmed_at = clock_timestamp(), invoice_key = checkout->>'invoiceKey'
      where p.invoice_id = bill_id returning p.* into payment;
    else
      raise exception 'The POS checkout could not be completed.';
    end if;
  end if;

  if payment.confirmed_at is not null then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', payment.invoice_key);
  elsif payment.expires_at <= clock_timestamp() then
    return jsonb_build_object('status', 'expired');
  elsif payment.scanned_at is not null then
    return jsonb_build_object('status', 'scanned');
  end if;
  return jsonb_build_object('status', 'waiting', 'scanToken', payment.scan_token);
end;
$$;

create or replace function public.sales_pos_qr_start(bill_id uuid, items jsonb, channel text,
  promotion_id text, preset_count integer, expected_quote jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  draft jsonb;
  current_quote jsonb;
  completed_key text;
begin
  -- Check the existing reservation and ownership without allocating a new number.
  if not exists (select 1 from public.sales_pos_reservations r
    where r.id = bill_id and r.entered_by = actor) then
    raise exception 'A reserved bill number is required.' using errcode = '42501';
  end if;

  select p.invoice_key into completed_key from public.sales_pos_qr_payments p
  where p.invoice_id = bill_id and p.created_by = actor and p.confirmed_at is not null;
  if found then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', completed_key);
  end if;

  current_quote := public.sales_quote_mixed_invoice(items, channel, promotion_id, preset_count);
  if current_quote is distinct from expected_quote or current_quote->>'issue' is not null
    or coalesce(jsonb_array_length(current_quote->'items'), 0) = 0 then
    return jsonb_build_object('status', 'quote_changed', 'quote', current_quote);
  end if;

  if not public.sales_pos_has_stock(current_quote->'items', (statement_timestamp() at time zone 'Asia/Bangkok')::date) then
    return jsonb_build_object('status', 'out_of_stock');
  end if;

  -- Keep only the cart inputs needed to reprice this bill at confirmation.
  select jsonb_build_object(
    'items', coalesce(jsonb_agg(jsonb_build_object('menuId', item->>'menuId', 'quantity', item->'quantity') order by seq), '[]'::jsonb),
    'channel', channel, 'promotionId', promotion_id, 'presetCount', preset_count
  ) into draft
  from jsonb_array_elements(items) with ordinality as lines(item, seq);

  insert into public.sales_pos_qr_payments as p (invoice_id, created_by, draft, quote_fingerprint)
  values (bill_id, actor, draft, sha256(convert_to(current_quote::text, 'UTF8')))
  on conflict (invoice_id) do update set
    draft = excluded.draft, quote_fingerprint = excluded.quote_fingerprint, scan_token = gen_random_uuid(),
    expires_at = clock_timestamp() + interval '10 minutes', scanned_at = null, quote_changed = false
  where p.created_by = actor and p.confirmed_at is null
    and (p.draft is distinct from excluded.draft or p.quote_fingerprint is distinct from excluded.quote_fingerprint
      or p.expires_at <= clock_timestamp() or p.quote_changed);
  return public.sales_pos_qr_status(bill_id);
end;
$$;

create or replace function public.sales_pos_qr_customer(token uuid, confirm boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  payment public.sales_pos_qr_payments%rowtype;
  receipt_key text;
  current_quote jsonb;
begin
  select p.* into payment
  from public.sales_pos_qr_payments p
  where p.scan_token = token;
  if not found then
    return jsonb_build_object('status', 'unavailable');
  end if;

  if payment.confirmed_at is not null then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', payment.invoice_key);
  end if;

  if payment.expires_at <= clock_timestamp() or payment.quote_changed then
    return jsonb_build_object('status', 'unavailable');
  end if;

  select r.invoice_key into receipt_key from public.sales_pos_reservations r
  where r.id = payment.invoice_id and r.entered_by = payment.created_by;
  if not found then
    return jsonb_build_object('status', 'unavailable');
  end if;

  current_quote := public.sales_price_mixed_invoice(
    payment.draft->'items', payment.draft->>'channel', payment.draft->>'promotionId',
    (payment.draft->>'presetCount')::integer, statement_timestamp() at time zone 'Asia/Bangkok'
  );
  if current_quote->>'issue' is not null or (current_quote->>'net') is null
    or payment.quote_fingerprint is distinct from sha256(convert_to(current_quote::text, 'UTF8')) then
    return jsonb_build_object('status', 'quote_changed');
  end if;

  if not public.sales_pos_has_stock(current_quote->'items', (statement_timestamp() at time zone 'Asia/Bangkok')::date) then
    return jsonb_build_object('status', 'quote_changed', 'reason', 'out_of_stock');
  end if;

  if confirm then
    -- The token condition prevents an old page from confirming a replacement QR.
    update public.sales_pos_qr_payments p set scanned_at = coalesce(p.scanned_at, clock_timestamp())
    where p.invoice_id = payment.invoice_id and p.scan_token = token
      and p.expires_at > clock_timestamp() and p.confirmed_at is null and not p.quote_changed;
    if not found then
      return jsonb_build_object('status', 'unavailable');
    end if;
  end if;

  return jsonb_build_object(
    'status', case when confirm or payment.scanned_at is not null then 'confirmed' else 'ready' end,
    'invoiceKey', receipt_key,
    'total', current_quote->'net'
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
