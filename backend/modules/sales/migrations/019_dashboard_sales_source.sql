begin;

create function public.sales_dashboard_source(period_days integer, through_date date, checkout_only boolean)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  last_day date := coalesce(through_date, (statement_timestamp() at time zone 'Asia/Bangkok')::date);
  first_day date;
  result jsonb;
begin
  perform public.sales_require_member();
  if period_days is null or period_days not in (7, 30, 90) then
    raise exception 'Choose a 7, 30, or 90 day sales period.' using errcode = '22023';
  end if;

  if checkout_only is null then
    raise exception 'Choose a dashboard sales source.' using errcode = '22023';
  end if;

  first_day := last_day - (period_days * 2 - 1);
  with sales as materialized (
    select (p."Order_DateTime" at time zone 'Asia/Bangkok')::date as sale_day,
      p."Menu_SKU_ID" as menu_id,
      coalesce(p."Quantity", 0) as units,
      coalesce(round(p."Revenue_USD"::numeric, 2),
        round(p."Quantity"::numeric * p."Price_Per_Item_USD"::numeric - coalesce(p."Discount_USD", 0)::numeric, 2), 0) as net
    from public."POS" p
    where p."Order_DateTime" >= first_day::timestamp at time zone 'Asia/Bangkok'
      and p."Order_DateTime" < (last_day + 1)::timestamp at time zone 'Asia/Bangkok'
      and (not checkout_only or exists (
        select 1 from public.sales_pos_invoices i where i.invoice_key = p."Invoice_Key"
      ))
  ),
  daily as (
    select s.sale_day, sum(s.units) as units, sum(s.net) as net from sales s group by s.sale_day
  ),
  calendar as (
    select first_day + d.offset_days as sale_day from generate_series(0, period_days * 2 - 1) d(offset_days)
  ),
  menu_totals as (
    select s.menu_id, sum(s.units) as units
    from sales s where s.sale_day >= last_day - (period_days - 1)
    group by s.menu_id
  )
  select jsonb_build_object(
    'history', (select jsonb_agg(jsonb_build_object('date', c.sale_day,
      'sales', coalesce(d.net, 0), 'units', coalesce(d.units, 0)) order by c.sale_day)
      from calendar c left join daily d on d.sale_day = c.sale_day),
    'menuUnits', coalesce((select jsonb_agg(jsonb_build_object('menuId', m.menu_id, 'units', m.units)
      order by m.units desc, m.menu_id) from menu_totals m), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.sales_dashboard_source(integer, date, boolean) from public, anon, authenticated;
grant execute on function public.sales_dashboard_source(integer, date, boolean) to authenticated;

create or replace function public.sales_dashboard(period_days integer, through_date date default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select public.sales_dashboard_source(period_days, through_date, false);
$$;
notify pgrst, 'reload schema';
commit;
