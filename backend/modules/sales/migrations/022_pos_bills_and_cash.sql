begin;

create table public.sales_pos_open_bills (
  invoice_id uuid primary key references public.sales_pos_reservations(id),
  request jsonb not null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
alter table public.sales_pos_open_bills enable row level security;
revoke all on public.sales_pos_open_bills from public, anon, authenticated;

alter table public.sales_pos_invoices add column payment_method text check (payment_method in ('cash', 'qr'));

create function public.sales_pos_lock_bill(bill_id uuid)
returns void language sql set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('pos-bill:' || bill_id::text, 0));
$$;

create function public.sales_pos_save_bill(bill_id uuid, items jsonb, channel text,
  promotion_id text, preset_count integer, expected_revision integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  bill_request jsonb := jsonb_build_object('items',items,'channel',channel,'promotionId',promotion_id,'presetCount',preset_count);
  receipt_key text;
  stored public.sales_pos_open_bills%rowtype;
begin
  if bill_id is null or expected_revision is null or expected_revision < 0 or jsonb_typeof(items) is distinct from 'array'
    or channel is null or channel not in ('Dine-in','Takeaway','Delivery')
    or preset_count is null or preset_count not between 1 and 999999 then
    raise exception 'Check the items and quantities in this bill.' using errcode = '22023';
  end if;
  if jsonb_array_length(items) > 50 or exists (
    select 1 from jsonb_to_recordset(items) i("menuId" text, quantity numeric)
    where i.quantity is null or i.quantity not between 1 and 999999 or i.quantity <> trunc(i.quantity)
      or not exists (select 1 from public."Menu" m where m."SKU_ID" = i."menuId")
  ) or exists (
    select 1 from jsonb_to_recordset(items) i("menuId" text) group by i."menuId" having count(*) > 1
  ) then
    raise exception 'Check the items and quantities in this bill.' using errcode = '22023';
  end if;

  perform public.sales_pos_lock_bill(bill_id);
  receipt_key := public.sales_reserve_pos_invoice(bill_id);
  if exists (select 1 from public.sales_pos_invoices i where i.id = bill_id) then
    raise exception 'This bill is already paid.' using errcode = '23505';
  end if;

  select * into stored from public.sales_pos_open_bills b where b.invoice_id = bill_id;
  if stored.revision is null and expected_revision = 0 then
    if jsonb_array_length(items) = 0 and promotion_id is null then
      raise exception 'Add an item before opening a bill.' using errcode = '22023';
    end if;
    insert into public.sales_pos_open_bills(invoice_id,request) values (bill_id,bill_request)
      returning * into stored;
  elsif stored.request is distinct from bill_request then
    if stored.revision is distinct from expected_revision then
      raise exception 'This bill changed in another window. Reopen it from Bills.' using errcode = '40001';
    end if;
    update public.sales_pos_open_bills b set request = bill_request, revision = b.revision + 1, updated_at = clock_timestamp()
    where b.invoice_id = bill_id returning * into stored;
    update public.sales_pos_qr_payments p set expires_at = least(p.expires_at,clock_timestamp())
    where p.invoice_id = bill_id and p.created_by = actor and p.confirmed_at is null;
  end if;

  return jsonb_build_object('id',bill_id,'invoiceKey',receipt_key,'draft',stored.request,
    'revision',stored.revision,'updatedAt',stored.updated_at);
end;
$$;

create function public.sales_pos_read_bills(paid_date date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  report_date date := coalesce(paid_date,(statement_timestamp() at time zone 'Asia/Bangkok')::date);
begin
  return jsonb_build_object(
    'open', coalesce((
      select jsonb_agg(jsonb_build_object('id',r.id,'invoiceKey',r.invoice_key,'draft',b.request,
        'revision',b.revision,'updatedAt',b.updated_at) order by b.updated_at desc,r.invoice_key desc)
      from public.sales_pos_open_bills b join public.sales_pos_reservations r on r.id = b.invoice_id
      where r.entered_by = actor and not exists (select 1 from public.sales_pos_invoices i where i.id = r.id)
    ), '[]'::jsonb),
    'paid', coalesce((
      select jsonb_agg(jsonb_build_object('id',i.id,'invoiceKey',i.invoice_key,'soldAt',i.sold_at,'quote',i.quote,
        'paymentMethod',coalesce(i.payment_method,case when p.confirmed_at is not null then 'qr' end)) order by i.sold_at desc,i.invoice_key desc)
      from public.sales_pos_invoices i left join public.sales_pos_qr_payments p on p.invoice_id = i.id
      where i.entered_by = actor and i.invoice_key is not null and i.sold_at >= report_date::timestamp
        and i.sold_at < (report_date + 1)::timestamp
    ), '[]'::jsonb)
  );
end;
$$;

create function public.sales_pos_take_cash(bill_id uuid, expected_revision integer, expected_quote jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  b public.sales_pos_open_bills%rowtype;
  draft jsonb;
  previous public.sales_pos_invoices%rowtype;
  quote jsonb;
  checkout jsonb;
begin
  perform public.sales_pos_lock_bill(bill_id);
  if not exists (select 1 from public.sales_pos_reservations r where r.id = bill_id and r.entered_by = actor) then
    raise exception 'This bill number belongs to another cashier.' using errcode = '42501';
  end if;

  select * into previous from public.sales_pos_invoices i where i.id = bill_id and i.entered_by = actor;
  if found then
    return jsonb_build_object('status','saved','invoiceKey',previous.invoice_key);
  end if;
  select * into b from public.sales_pos_open_bills d where d.invoice_id = bill_id;
  if not found or b.revision is distinct from expected_revision then
    raise exception 'This bill changed in another window. Reopen it from Bills.' using errcode = '40001';
  end if;

  if exists (select 1 from public.sales_pos_qr_payments p where p.invoice_id = bill_id
    and p.scanned_at is not null and p.expires_at > clock_timestamp() and not p.quote_changed) then
    raise exception 'The customer has already confirmed the QR. Open QR checkout to finish this bill.' using errcode = '22023';
  end if;

  draft := b.request;
  quote := public.sales_quote_mixed_invoice(draft->'items', draft->>'channel', draft->>'promotionId', (draft->>'presetCount')::integer);
  if quote is distinct from expected_quote or quote->>'issue' is not null or coalesce(jsonb_array_length(quote->'items'),0) = 0 then
    return jsonb_build_object('status','quote_changed','quote',quote);
  end if;
  if not public.sales_pos_has_stock(quote->'items', (statement_timestamp() at time zone 'Asia/Bangkok')::date) then
    return jsonb_build_object('status','out_of_stock');
  end if;

  checkout := public.sales_checkout_mixed_invoice(bill_id, draft->'items', draft->>'channel', draft->>'promotionId',
    (draft->>'presetCount')::integer, quote);
  if checkout->>'status' = 'saved' then
    update public.sales_pos_invoices i set payment_method = coalesce(i.payment_method,'cash') where i.id = bill_id;
    update public.sales_pos_qr_payments p set expires_at = least(p.expires_at,clock_timestamp())
    where p.invoice_id = bill_id and p.confirmed_at is null;
  end if;
  return checkout;
end;
$$;

revoke all on function public.sales_pos_lock_bill(uuid), public.sales_pos_save_bill(uuid,jsonb,text,text,integer,integer),
  public.sales_pos_read_bills(date), public.sales_pos_take_cash(uuid,integer,jsonb) from public, anon, authenticated;
grant execute on function public.sales_pos_save_bill(uuid,jsonb,text,text,integer,integer),
  public.sales_pos_read_bills(date), public.sales_pos_take_cash(uuid,integer,jsonb) to authenticated;

create or replace function public.sales_pos_qr_status(bill_id uuid, confirm boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  payment public.sales_pos_qr_payments%rowtype;
  checkout jsonb;
  current_quote jsonb;
  completed_key text;
begin
  perform public.sales_pos_lock_bill(bill_id);
  select i.invoice_key into completed_key from public.sales_pos_invoices i
  where i.id = bill_id and i.entered_by = actor and i.invoice_key is not null;
  if found then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', completed_key);
  end if;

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
      update public.sales_pos_invoices i set payment_method = coalesce(i.payment_method,'qr') where i.id = bill_id;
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
  perform public.sales_pos_lock_bill(bill_id);
  -- Check the existing reservation and ownership without allocating a new number.
  if not exists (select 1 from public.sales_pos_reservations r
    where r.id = bill_id and r.entered_by = actor) then
    raise exception 'A reserved bill number is required.' using errcode = '42501';
  end if;

  select i.invoice_key into completed_key from public.sales_pos_invoices i
  where i.id = bill_id and i.entered_by = actor and i.invoice_key is not null;
  if found then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', completed_key);
  end if;

  select p.invoice_key into completed_key from public.sales_pos_qr_payments p
  where p.invoice_id = bill_id and p.created_by = actor and p.confirmed_at is not null;
  if found then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', completed_key);
  end if;

  if exists (select 1 from public.sales_pos_open_bills b where b.invoice_id = bill_id
    and b.request is distinct from jsonb_build_object('items',items,'channel',channel,'promotionId',promotion_id,'presetCount',preset_count)) then
    raise exception 'This bill changed in another window. Reopen it from Bills.' using errcode = '40001';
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
  target_bill uuid;
  current_quote jsonb;
begin
  select p.invoice_id into target_bill from public.sales_pos_qr_payments p where p.scan_token = token;
  if not found then
    return jsonb_build_object('status', 'unavailable');
  end if;
  perform public.sales_pos_lock_bill(target_bill);
  select p.* into payment
  from public.sales_pos_qr_payments p
  where p.scan_token = token;
  if not found then
    return jsonb_build_object('status', 'unavailable');
  end if;

  if payment.confirmed_at is not null then
    return jsonb_build_object('status', 'confirmed', 'invoiceKey', payment.invoice_key);
  end if;

  if payment.expires_at <= clock_timestamp() or payment.quote_changed
    or exists (select 1 from public.sales_pos_invoices i where i.id = target_bill) then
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
