begin;

create function public.sales_write_invoice_to_pos()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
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
    where l.invoice_id = new.id
  )
  insert into public."POS" ("Order_DateTime", "Invoice_Key", "Menu_SKU_ID", "Quantity",
    "Price_Per_Item_USD", "Discount_USD", "Revenue_USD", "Order_Type", "Promotion_ID", "Profit_USD")
  select new.sold_at at time zone 'Asia/Bangkok', 'POS-' || new.id::text, menu_id, sum(quantity)::bigint,
    round(sum(unit_price * quantity) / sum(quantity), 2), sum(discount), sum(unit_price * quantity - discount),
    case new.request->>'channel' when 'Dine-in' then 'Dine in' when 'Takeaway' then 'Take away' else new.request->>'channel' end,
    max(promotion_id),
    case when count(ingredient_cost) = count(*)
      then round(sum(unit_price * quantity - discount - ingredient_cost), 2) end
  from sale_rows
  group by menu_id;

  if not found then
    raise exception 'The POS bill has no recorded sale lines.' using errcode = '22023';
  end if;
  return null;
end;
$$;

revoke all on function public.sales_write_invoice_to_pos() from public, anon, authenticated;

-- The checkout links its lines and records stock use after inserting the invoice.
create constraint trigger sales_invoice_to_pos
after insert on public.sales_pos_invoices
deferrable initially deferred
for each row execute function public.sales_write_invoice_to_pos();

commit;
