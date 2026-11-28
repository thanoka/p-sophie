begin;

create table public.sales_pos_qr_payments (
  invoice_id uuid primary key,
  created_by uuid not null references auth.users(id),
  scan_token uuid not null unique default gen_random_uuid(),
  draft jsonb not null,
  quote_fingerprint bytea not null check (octet_length(quote_fingerprint) = 32),
  expires_at timestamptz not null default now() + interval '10 minutes',
  scanned_at timestamptz,
  confirmed_at timestamptz,
  invoice_key text,
  quote_changed boolean not null default false,
  check ((confirmed_at is null) = (invoice_key is null)),
  check (confirmed_at is null or (scanned_at is not null and confirmed_at >= scanned_at))
);

alter table public.sales_pos_qr_payments enable row level security;
revoke all on public.sales_pos_qr_payments from public, anon, authenticated;

create function public.sales_pos_qr_status(bill_id uuid, confirm boolean default false)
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

create function public.sales_pos_qr_start(bill_id uuid, items jsonb, channel text,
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

-- The scan link only acknowledges the opaque token. Cashier membership and ownership are required to save the sale.
create function public.sales_pos_qr_scan(token uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.sales_pos_qr_payments p set scanned_at = coalesce(p.scanned_at, clock_timestamp())
  where p.scan_token = token and p.expires_at > clock_timestamp()
    and p.confirmed_at is null and not p.quote_changed;
  return found;
end;
$$;

revoke all on function public.sales_pos_qr_start(uuid, jsonb, text, text, integer, jsonb),
  public.sales_pos_qr_status(uuid, boolean), public.sales_pos_qr_scan(uuid) from public, anon, authenticated;
grant execute on function public.sales_pos_qr_start(uuid, jsonb, text, text, integer, jsonb),
  public.sales_pos_qr_status(uuid, boolean) to authenticated;
grant execute on function public.sales_pos_qr_scan(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
