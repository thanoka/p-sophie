begin;

select pg_advisory_xact_lock(190731, 1);

-- Restore the display suffix while preserving the precise numeric values already saved.
update public."Menu" set "Markup on Cost (%)" = btrim("Markup on Cost (%)") || '%'
where btrim("Markup on Cost (%)") ~ '^[+-]?[0-9]+([.][0-9]+)?$';

update public."Menu" set "Margin on Price (%)" = btrim("Margin on Price (%)") || '%'
where btrim("Margin on Price (%)") ~ '^[+-]?[0-9]+([.][0-9]+)?$';

-- Previously created app menus have a UUID SKU and the legacy New/New placeholder.
update public."Menu" set "Status" = 'Active', "Status_at_2027_12_31" = 'Active'
where "SKU_ID" ~* '^SKU-M-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and "Status" = 'New' and "Status_at_2027_12_31" = 'New'
  and nullif(btrim("Available_From"), '') is null and nullif(btrim("Available_Through"), '') is null;

-- Both callers acquire the Sales transaction lock before updating a menu.
create function public.sales_apply_menu_availability(menu_id text, selling_status text, planned_from date)
returns void language plpgsql set search_path = ''
as $$
declare
  store_day text := to_char(clock_timestamp() at time zone 'Asia/Bangkok', 'YYYY-MM-DD');
  starts text := to_char(planned_from, 'YYYY-MM-DD');
begin
  if selling_status is null or selling_status not in ('Active','Planned','Retired') then
    raise exception 'Choose a menu selling status.' using errcode = '22023';
  end if;
  if selling_status = 'Planned' and (starts is null or starts <= store_day) then
    raise exception 'Choose a future start date for a planned menu.' using errcode = '22023';
  end if;

  update public."Menu" m
    set "Status" = case when selling_status = 'Retired' then 'Discontinued' else selling_status end,
        "Status_at_2027_12_31" = selling_status,
        "Available_From" = case selling_status
          when 'Planned' then starts
          when 'Active' then least(coalesce(nullif(btrim(m."Available_From"),''),store_day),store_day)
          else m."Available_From" end,
        "Available_Through" = case selling_status
          when 'Planned' then case when nullif(btrim(m."Available_Through"),'') >= starts then m."Available_Through" end
          when 'Active' then case when lower(coalesce(m."Status",'')) <> 'discontinued'
            and nullif(btrim(m."Available_Through"),'') >= store_day then m."Available_Through" end
          else case when nullif(btrim(m."Available_From"),'') > store_day then m."Available_Through"
            else least(coalesce(nullif(btrim(m."Available_Through"),''),store_day),store_day) end end
    where m."SKU_ID" = menu_id;
  if not found then
    raise exception 'This menu item does not exist.' using errcode = '22023';
  end if;
end;
$$;

create function public.sales_set_menu_availability(menu_id text, selling_status text, planned_from date default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  perform pg_advisory_xact_lock(190731, 1);
  perform public.sales_apply_menu_availability(menu_id, selling_status, planned_from);
end;
$$;

revoke all on function public.sales_apply_menu_availability(text,text,date),
  public.sales_set_menu_availability(text,text,date) from public, anon, authenticated;
grant execute on function public.sales_set_menu_availability(text,text,date) to authenticated;

create or replace function public.sales_save_menu(items jsonb, reason text, pricing_only boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  item jsonb;
  recipe jsonb;
  item_id text;
  item_name text;
  category_name text;
  formula jsonb;
  ingredient record;
  quantity numeric;
  fixed_price numeric;
  markup numeric;
  ingredient_cost numeric;
  total_cost numeric;
  overhead_multiplier numeric;
  selling_price numeric;
  old_margin numeric;
  previous public."Menu"%rowtype;
  is_new boolean;
begin
  if jsonb_typeof(items) is distinct from 'array' or coalesce(length(reason),0) > 240 then
    raise exception 'Include menu data and a valid adjustment reason.' using errcode = '22023';
  end if;
  if jsonb_array_length(items) not between 1 and 100 then
    raise exception 'Select between 1 and 100 menu items.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(190731, 1);
  select s.overhead_multiplier into strict overhead_multiplier from public.sales_store_settings s where s.singleton;
  for item in select value from jsonb_array_elements(items)
  loop
    item_id := btrim(item->>'id');
    item_name := btrim(item->>'name');
    category_name := btrim(item->>'category');
    fixed_price := (item->>'fixedPrice')::numeric;
    markup := (item->>'markup')::numeric;
    formula := item->'recipe';
    if pricing_only then
      select jsonb_agg(jsonb_build_object('ingredientId',b."Ingredient_SKU_ID",'quantity',b."Quantity"))
        into formula from public."BOM" b where b."Menu_SKU_ID" = item_id;
    end if;
    if coalesce(length(item_id),0) not between 1 and 100 or coalesce(length(item_name),0) not between 1 and 100
      or coalesce(length(category_name),0) not between 1 and 100
      or num_nonnulls(fixed_price,markup) <> 1
      or (fixed_price is not null and (fixed_price not between 0.01 and 10000 or fixed_price <> round(fixed_price,2)))
      or (markup is not null and markup not between 0 and 600)
      or jsonb_typeof(formula) is distinct from 'array' then
      raise exception 'Enter a menu name, category, price, and recipe.' using errcode = '22023';
    end if;
    if jsonb_array_length(formula) not between 1 and 100 or exists (
      select 1 from jsonb_array_elements(formula) value group by value->>'ingredientId' having count(*) > 1) then
      raise exception 'Use between 1 and 100 unique ingredients.' using errcode = '22023';
    end if;
    select * into previous from public."Menu" m where m."SKU_ID" = item_id for update;
    is_new := not found;
    if pricing_only then
      if is_new then raise exception 'Save the dish before changing its markup.' using errcode = '22023'; end if;
      item_name := previous."SKU_Name";
      category_name := previous."Category";
    end if;
    if not is_new and coalesce(length(btrim(reason)),0) = 0 then
      raise exception 'Enter a reason for the menu adjustment.' using errcode = '22023';
    end if;
    if exists(select 1 from public."Menu" m where lower(m."SKU_Name") = lower(item_name) and m."SKU_ID" <> item_id) then
      raise exception 'This menu name is already in use.' using errcode = '23505';
    end if;
    ingredient_cost := 0;
    for recipe in select value from jsonb_array_elements(formula)
    loop
      select s."SKU_ID" as sku, s."SKU_Name" as name, s."Base_Unit" as unit, s."Cost_Per_Base_Unit"::numeric as cost
      into ingredient from public."SKU_Master" s where s."SKU_ID" = recipe->>'ingredientId';
      quantity := (recipe->>'quantity')::numeric;
      if not found or ingredient.unit is null or ingredient.cost is null or ingredient.cost not between 0 and 1000000
        or quantity is null or quantity not between 0.001 and 1000000 or quantity <> round(quantity,3) then
        raise exception 'Choose a catalog ingredient and enter its quantity in the base unit.' using errcode = '22023';
      end if;
      ingredient_cost := ingredient_cost + quantity * ingredient.cost;
    end loop;
    total_cost := ingredient_cost * overhead_multiplier;
    selling_price := coalesce(fixed_price,greatest(0.99,ceil(total_cost * (1 + markup / 100) - 0.000000001) - 0.01));
    if is_new then
      insert into public."Menu" ("SKU_ID","SKU_Name","Category","Sub_Category","Status","Status_at_2027_12_31")
        values (item_id,item_name,category_name,category_name,'Active','Active');
    end if;
    -- The two physical column names contain a backslash followed by n.
    execute format('update public."Menu" set "SKU_Name" = $1, "Category" = $2, %I = $3, %I = $4,
      "Markup on Cost (%%)" = $5, "Calc_Price ($)" = $6, "Fixed_Price Override ($)" = $7,
      "Menu_Price ($)" = $8, "Profit ($)" = $9, "Margin on Price (%%)" = $10 where "SKU_ID" = $11',
      E'Ingredient_Cost ($)\\n', E'Total_Cost ($)\\n')
      using item_name,category_name,ingredient_cost,total_cost,markup::text || '%',selling_price,fixed_price::text,
        selling_price,selling_price-total_cost,round((selling_price-total_cost)/selling_price*100,2)::text || '%',item_id;
    if not coalesce(pricing_only,false) then
      delete from public."BOM" b where b."Menu_SKU_ID" = item_id and not exists (
      select 1 from jsonb_array_elements(formula) r where r->>'ingredientId' = b."Ingredient_SKU_ID");
      update public."BOM" b set "Menu_Name" = item_name, "Ingredient" = s."SKU_Name",
        "Quantity" = (r->>'quantity')::numeric, "UOM" = s."Base_Unit", "Unit_Cost ($)" = s."Cost_Per_Base_Unit",
        "Extended_Cost ($)" = (r->>'quantity')::numeric*s."Cost_Per_Base_Unit"
      from jsonb_array_elements(formula) r join public."SKU_Master" s on s."SKU_ID" = r->>'ingredientId'
      where b."Menu_SKU_ID" = item_id and b."Ingredient_SKU_ID" = s."SKU_ID";
      insert into public."BOM" ("Menu_SKU_ID","Menu_Name","Ingredient_SKU_ID","Ingredient","Quantity","UOM",
        "Unit_Cost ($)","Extended_Cost ($)","Status / Note")
      select item_id,item_name,s."SKU_ID",s."SKU_Name",(r->>'quantity')::numeric,s."Base_Unit",
        s."Cost_Per_Base_Unit",(r->>'quantity')::numeric*s."Cost_Per_Base_Unit",''
      from jsonb_array_elements(formula) r join public."SKU_Master" s on s."SKU_ID" = r->>'ingredientId'
      where not exists(select 1 from public."BOM" b where b."Menu_SKU_ID" = item_id and b."Ingredient_SKU_ID" = s."SKU_ID");
    end if;
    if is_new then
      perform public.sales_apply_menu_availability(item_id, coalesce(item->>'sellingStatus','Active'),
        nullif(item->>'plannedFrom','')::date);
    else
      old_margin := coalesce((previous."Menu_Price ($)" - coalesce((to_jsonb(previous)->>E'Total_Cost ($)\\n')::numeric,0))
        / nullif(previous."Menu_Price ($)",0) * 100,0);
      insert into public.sales_price_adjustments(menu_id,name,before_margin,after_margin,reason,entered_by)
        values (item_id,item_name,old_margin,(selling_price-total_cost)/selling_price*100,btrim(reason),actor);
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
