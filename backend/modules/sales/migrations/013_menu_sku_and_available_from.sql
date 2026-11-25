begin;

select pg_advisory_xact_lock(190731, 1);

update public."Menu"
set "Markup on Cost (%)" = round(rtrim(btrim("Markup on Cost (%)"),'%')::numeric,1)::text || '%'
where btrim("Markup on Cost (%)") ~ '^[+-]?[0-9]+([.][0-9]+)?%?$'
  and btrim("Markup on Cost (%)") !~ '^-?[0-9]+[.][0-9]%$';

update public."Menu"
set "Margin on Price (%)" = round(rtrim(btrim("Margin on Price (%)"),'%')::numeric,1)::text || '%'
where btrim("Margin on Price (%)") ~ '^[+-]?[0-9]+([.][0-9]+)?%?$'
  and btrim("Margin on Price (%)") !~ '^-?[0-9]+[.][0-9]%$';

-- Locks are held by the migration and by the menu creation RPC before allocating a SKU.
create function public.sales_next_menu_sku(menu_category text, menu_subcategory text)
returns text language plpgsql set search_path = ''
as $$
declare
  sku_prefix text;
  next_number text;
begin
  sku_prefix := case menu_category
    when 'Appetizer' then case menu_subcategory when 'Starter' then 'SKU-M-AP' when 'Salad' then 'SKU-M-SL' end
    when 'Entree' then case menu_subcategory when 'Steak' then 'SKU-M-ST' when 'Burger' then 'SKU-M-BG' when 'Pasta' then 'SKU-M-PS' end
    when 'Beverage' then 'SKU-M-BV'
    when 'Dessert' then 'SKU-M-DS'
    when 'Side' then 'SKU-M-SD'
    when 'Add-on' then 'SKU-A-AD'
  end;

  if sku_prefix is null then
    raise exception 'Choose a menu category and subcategory.' using errcode = '22023';
  end if;

  select (coalesce(max(suffix::bigint),0) + 1)::text into next_number
  from (
    select substring(m."SKU_ID" from length(sku_prefix)+1) as suffix
    from public."Menu" m where m."SKU_ID" like sku_prefix || '%'
  ) skus where suffix ~ '^[0-9]{1,15}$';
  return sku_prefix || lpad(next_number, greatest(3,length(next_number)), '0');
end;
$$;

create table public.sales_menu_creation_requests (
  id uuid primary key,
  entered_by uuid not null references auth.users(id),
  menu_id text not null references public."Menu" ("SKU_ID") on update cascade,
  payload jsonb not null
);

alter table public.sales_menu_creation_requests enable row level security;
revoke all on table public.sales_menu_creation_requests from public, anon, authenticated;

create function public.sales_create_menu(draft_id uuid, dish jsonb)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  existing_request public.sales_menu_creation_requests%rowtype;
  menu_category text := btrim(dish->>'category');
  subcategory text;
  new_sku text;
begin
  if draft_id is null or jsonb_typeof(dish) is distinct from 'object' then
    raise exception 'A menu draft is required.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(190731, 1);
  select * into existing_request from public.sales_menu_creation_requests r where r.id = draft_id;
  if found then
    if existing_request.entered_by <> actor or existing_request.payload <> dish then
      raise exception 'This menu draft was already saved. Refresh the menu list.' using errcode = '23505';
    end if;
    return existing_request.menu_id;
  end if;

  subcategory := case when menu_category in ('Appetizer','Entree') then btrim(dish->>'subcategory') else menu_category end;
  new_sku := public.sales_next_menu_sku(menu_category,subcategory);
  perform public.sales_save_menu(jsonb_build_array(dish || jsonb_build_object('id',new_sku,'subcategory',subcategory)), '', false);
  insert into public.sales_menu_creation_requests (id,entered_by,menu_id,payload) values (draft_id,actor,new_sku,dish);
  return new_sku;
end;
$$;

revoke all on function public.sales_next_menu_sku(text,text), public.sales_create_menu(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sales_create_menu(uuid,jsonb) to authenticated;

-- Rekey the previously created salad and its recipe in a single statement so FK checks see both updates.
do $$
declare
  previous_sku constant text := 'SKU-M-8ee92eaf-a263-4d54-bab0-ced11de83fd5';
  new_sku text;
begin
  perform 1 from public."Menu" where "SKU_ID" = previous_sku for update;
  if not found then return; end if;

  if exists (select 1 from public."POS" where "Menu_SKU_ID" = previous_sku)
    or exists (select 1 from public."Promotion_Items" where "Menu_SKU_ID" = previous_sku)
    or exists (select 1 from public."Promo_Archive_Items" where "Menu_SKU_ID" = previous_sku)
    or exists (select 1 from public.sales_price_adjustments where menu_id = previous_sku)
    or exists (select 1 from public.sales_pos_lines where payload->>'menuId' = previous_sku)
    or exists (select 1 from public.sales_pos_invoices where strpos(request::text,previous_sku) > 0 or strpos(quote::text,previous_sku) > 0)
    or exists (select 1 from public.operations_commands where payload->>'menu_id' = previous_sku) then
    raise exception 'The salad SKU has new references. Review them before rekeying the menu.';
  end if;

  new_sku := public.sales_next_menu_sku('Appetizer','Salad');
  with rekeyed as (
    update public."Menu" set "SKU_ID" = new_sku, "Sub_Category" = 'Salad',
      "Available_From" = coalesce(nullif(btrim("Available_From"),''), (now() at time zone 'Asia/Bangkok')::date::text)
    where "SKU_ID" = previous_sku returning "SKU_ID"
  )
  update public."BOM" b set "Menu_SKU_ID" = rekeyed."SKU_ID"
  from rekeyed where b."Menu_SKU_ID" = previous_sku;
end;
$$;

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
    markup := round(markup,1);
    total_cost := ingredient_cost * overhead_multiplier;
    selling_price := coalesce(fixed_price,greatest(0.99,ceil(total_cost * (1 + markup / 100) - 0.000000001) - 0.01));
    if is_new then
      insert into public."Menu" ("SKU_ID","SKU_Name","Category","Sub_Category","Status","Status_at_2027_12_31")
        values (item_id,item_name,category_name,coalesce(nullif(btrim(item->>'subcategory'),''),category_name),'Active','Active');
    end if;
    -- The two physical column names contain a backslash followed by n.
    execute format('update public."Menu" set "SKU_Name" = $1, "Category" = $2, %I = $3, %I = $4,
      "Markup on Cost (%%)" = $5, "Calc_Price ($)" = $6, "Fixed_Price Override ($)" = $7,
      "Menu_Price ($)" = $8, "Profit ($)" = $9, "Margin on Price (%%)" = $10 where "SKU_ID" = $11',
      E'Ingredient_Cost ($)\\n', E'Total_Cost ($)\\n')
      using item_name,category_name,ingredient_cost,total_cost,markup::text || '%',selling_price,fixed_price::text,
        selling_price,selling_price-total_cost,round((selling_price-total_cost)/selling_price*100,1)::text || '%',item_id;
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
