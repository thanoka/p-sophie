begin;
set local lock_timeout = '5s';

-- Prevent new history rows from racing a deletion. Existing rows are covered by
-- the checks in sales_delete_ingredient and can be validated separately.
alter table public."Lot_Usage" add constraint lot_usage_ingredient_fk
  foreign key ("SKU_ID") references public."SKU_Master" ("SKU_ID") not valid;
alter table public."WasteReport" add constraint waste_report_ingredient_fk
  foreign key ("SKU_ID") references public."SKU_Master" ("SKU_ID") not valid;
alter table public.operations_supplier_items add constraint operations_supplier_items_ingredient_fk
  foreign key (sku_id) references public."SKU_Master" ("SKU_ID") not valid;
alter table public.operations_lots add constraint operations_lots_ingredient_fk
  foreign key (sku_id) references public."SKU_Master" ("SKU_ID") not valid;
alter table public.operations_sale_usage add constraint operations_sale_usage_ingredient_fk
  foreign key (sku_id) references public."SKU_Master" ("SKU_ID") not valid;

create function public.sales_create_ingredient(p_sku_id text, p_name text, p_unit text, p_zone text, p_cost numeric)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  sku text := btrim(p_sku_id);
  name text := btrim(p_name);
  storage_type text := case p_zone when 'Dry' then 'Normal Temperature' when 'Chilled' then 'Chilled' when 'Frozen' then 'Freeze' end;
begin
  perform public.sales_require_member();
  if sku is null or sku !~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$' then
    raise exception 'Enter a SKU ID using letters, numbers, dashes, dots, or underscores.' using errcode = '22023';
  end if;
  if coalesce(length(name), 0) not between 1 and 100 or p_unit is null or p_unit not in ('g', 'ml', 'pcs.') then
    raise exception 'Enter an ingredient name and choose a base unit.' using errcode = '22023';
  end if;
  if storage_type is null then
    raise exception 'Choose a storage zone.' using errcode = '22023';
  end if;
  if p_cost is null or p_cost not between 0 and 1000000 or p_cost <> round(p_cost, 6) then
    raise exception 'Enter a nonnegative unit price with up to six decimal places.' using errcode = '22023';
  end if;

  insert into public."SKU_Master" ("SKU_ID", "SKU_Name", "Base_Unit", "Storage_Type", "Cost_Per_Base_Unit")
  values (sku, name, p_unit, storage_type, p_cost)
  on conflict ("SKU_ID") do nothing;
  if not found then
    raise exception 'This SKU ID already exists in the catalog. Select the existing SKU.' using errcode = '23505';
  end if;
end;
$$;

create function public.sales_update_ingredient_cost(p_sku_id text, p_cost numeric)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  overhead numeric;
begin
  perform public.sales_require_member();
  if p_cost is null or p_cost not between 0 and 1000000 or p_cost <> round(p_cost, 6) then
    raise exception 'Enter a nonnegative unit price with up to six decimal places.' using errcode = '22023';
  end if;

  -- Use the same transaction lock as menu writes and overhead changes.
  perform pg_advisory_xact_lock(190731, 1);
  update public."SKU_Master" set "Cost_Per_Base_Unit" = p_cost where "SKU_ID" = p_sku_id;
  if not found then
    raise exception 'This ingredient no longer exists. Refresh and try again.' using errcode = 'P0002';
  end if;

  update public."BOM"
  set "Unit_Cost ($)" = p_cost, "Extended_Cost ($)" = "Quantity"::numeric * p_cost
  where "Ingredient_SKU_ID" = p_sku_id;

  overhead := public.sales_read_overhead();
  -- Keep the existing selling price; only reevaluate costs and margins.
  update public."Menu" menu set
    "Ingredient_Cost ($)\n" = totals.recipe_cost,
    "Total_Cost ($)\n" = totals.recipe_cost * overhead,
    "Profit ($)" = menu."Menu_Price ($)" - totals.recipe_cost * overhead,
    "Margin on Price (%)" = round((1 - totals.recipe_cost * overhead / nullif(menu."Menu_Price ($)"::numeric, 0)) * 100, 1)::text || '%'
  from (
    select b."Menu_SKU_ID", sum(b."Extended_Cost ($)"::numeric) as recipe_cost
    from public."BOM" b
    where exists (
      select 1 from public."BOM" changed
      where changed."Menu_SKU_ID" = b."Menu_SKU_ID" and changed."Ingredient_SKU_ID" = p_sku_id
    )
    group by b."Menu_SKU_ID"
    having bool_and(b."Extended_Cost ($)" is not null)
  ) totals
  where menu."SKU_ID" = totals."Menu_SKU_ID";
end;
$$;

create function public.sales_delete_ingredient(p_sku_id text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  perform pg_advisory_xact_lock(190731, 1);

  -- Serialize with catalog and recipe writes and preserve all stock history.
  perform 1 from public."SKU_Master" where "SKU_ID" = p_sku_id for update;
  if not found then return; end if;

  if exists (select 1 from public."BOM" where "Ingredient_SKU_ID" = p_sku_id) then
    raise exception 'This ingredient is used in recipes. Remove it from those recipes before deleting.' using errcode = '23503';
  end if;

  if exists (select 1 from public."SKU" where "SKU_ID" = p_sku_id)
    or exists (select 1 from public."Purchase_Orders" where "SKU_ID" = p_sku_id)
    or exists (select 1 from public."Lot_Usage" where "SKU_ID" = p_sku_id)
    or exists (select 1 from public."WasteReport" where "SKU_ID" = p_sku_id)
    or exists (select 1 from public.operations_supplier_items where sku_id = p_sku_id)
    or exists (select 1 from public.operations_orders where sku_id = p_sku_id)
    or exists (select 1 from public.operations_lots where sku_id = p_sku_id)
    or exists (select 1 from public.operations_sale_usage where sku_id = p_sku_id) then
    raise exception 'This ingredient is linked to stock, orders, suppliers, or waste records.' using errcode = '23503';
  end if;

  begin
    delete from public."SKU_Master" where "SKU_ID" = p_sku_id;
  exception when foreign_key_violation then
    raise exception 'This ingredient is linked to other records and cannot be deleted.' using errcode = '23503';
  end;
end;
$$;

revoke all on function public.sales_create_ingredient(text,text,text,text,numeric),
  public.sales_update_ingredient_cost(text,numeric), public.sales_delete_ingredient(text) from public, anon, authenticated;
grant execute on function public.sales_create_ingredient(text,text,text,text,numeric),
  public.sales_update_ingredient_cost(text,numeric), public.sales_delete_ingredient(text) to authenticated;

notify pgrst, 'reload schema';
commit;
