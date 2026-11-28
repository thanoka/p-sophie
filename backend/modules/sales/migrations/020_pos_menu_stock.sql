begin;

create function public.sales_pos_available_menu()
returns text[] language plpgsql stable security definer set search_path = ''
as $$
declare
  sale_date date := (statement_timestamp() at time zone 'Asia/Bangkok')::date;
  menu_ids text[];
begin
  perform public.sales_require_member();

  with stock as (
    select l.sku_id, sum(l.available) as available
    from public.operations_lots l
    where l.received_on <= sale_date and l.expires_on >= sale_date and l.available > 0
    group by l.sku_id
  ), recipe as (
    select b."Menu_SKU_ID" as menu_id, b."Ingredient_SKU_ID" as sku,
      sum(b."Quantity"::numeric) as quantity,
      bool_and(coalesce(b."UOM" = s."Base_Unit" and b."Quantity" > 0 and b."Quantity" < 1000000000, false)) as valid
    from public."BOM" b
    left join public."SKU_Master" s on s."SKU_ID" = b."Ingredient_SKU_ID"
    group by b."Menu_SKU_ID", b."Ingredient_SKU_ID"
  ), in_stock as (
    select r.menu_id
    from recipe r
    left join stock st on st.sku_id = r.sku
    where r.menu_id is not null
    group by r.menu_id
    having bool_and(coalesce(r.valid and r.quantity between 0.001 and 999999999999999.999
      and r.quantity = round(r.quantity, 3) and st.available >= r.quantity, false))
  )
  select coalesce(array_agg(menu_id order by menu_id), '{}'::text[]) into menu_ids from in_stock;

  return menu_ids;
end;
$$;

revoke all on function public.sales_pos_available_menu() from public, anon, authenticated;
grant execute on function public.sales_pos_available_menu() to authenticated;

notify pgrst, 'reload schema';
commit;
