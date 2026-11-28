begin;

create function public.sales_pos_qr_customer(token uuid, confirm boolean default false)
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

-- Only the customer confirmation endpoint can acknowledge a QR opened by a guest.
revoke all on function public.sales_pos_qr_scan(uuid), public.sales_pos_qr_customer(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.sales_pos_qr_customer(uuid, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
