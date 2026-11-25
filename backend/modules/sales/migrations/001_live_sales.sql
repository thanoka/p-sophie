begin;

create table public.sales_members (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.sales_pos_lines (
  id text primary key,
  payload jsonb not null,
  sold_at timestamp not null,
  entered_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index sales_pos_lines_date_idx on public.sales_pos_lines (sold_at desc, id);

create table public.sales_promotion_details (
  id text primary key,
  status text not null check (status in ('Pending', 'Approved', 'Rejected', 'Ended', 'Inactive', 'Deleted')),
  note text not null default '',
  image text
);

create table public.sales_price_adjustments (
  id bigint generated always as identity primary key,
  menu_id text not null,
  name text not null,
  before_margin numeric not null,
  after_margin numeric not null,
  reason text not null,
  entered_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

alter table public.sales_members enable row level security;
alter table public.sales_pos_lines enable row level security;
alter table public.sales_promotion_details enable row level security;
alter table public.sales_price_adjustments enable row level security;
revoke all on public.sales_members, public.sales_pos_lines, public.sales_promotion_details,
  public.sales_price_adjustments from public, anon, authenticated;

-- Shared by the browser entry points, which run as the owner and explicitly check membership.
create function public.sales_require_member()
returns uuid language plpgsql stable set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not exists (select 1 from public.sales_members m where m.user_id = actor) then
    raise exception 'Sales access is required.' using errcode = '42501';
  end if;
  return actor;
end;
$$;

create function public.sales_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return jsonb_build_object(
    'today', (statement_timestamp() at time zone 'Asia/Bangkok')::date,
    'ingredients', coalesce((select jsonb_agg(jsonb_build_object(
      'id', s."SKU_ID", 'name', s."SKU_Name", 'unit', s."Base_Unit", 'cost', s."Cost_Per_Base_Unit",
      'zone', s."Storage_Type", 'leadDays', s."Lead_Time_Days", 'minimumOrder', s."Min_Order_Purchase_Units",
      'supplier', s."Supplier_Name") order by s."SKU_ID")
      from public."SKU_Master" s where s."SKU_ID" is not null), '[]'::jsonb),
    'menu', coalesce((select jsonb_agg(jsonb_build_object(
      'id', m."SKU_ID", 'name', m."SKU_Name", 'category', m."Category",
      'status', m."Status", 'availableFrom', m."Available_From", 'availableThrough', m."Available_Through",
      'price', m."Menu_Price ($)", 'markup', m."Markup on Cost (%)", 'fixedPrice', m."Fixed_Price Override ($)",
      'ingredientCost', to_jsonb(m)->E'Ingredient_Cost ($)\\n', 'cost', to_jsonb(m)->E'Total_Cost ($)\\n',
      'recipe', coalesce((select jsonb_agg(jsonb_build_object('ingredientId', b."Ingredient_SKU_ID",
        'quantity', b.quantity) order by b."Ingredient_SKU_ID")
        from (select "Ingredient_SKU_ID", sum("Quantity") as quantity from public."BOM"
          where "Menu_SKU_ID" = m."SKU_ID" group by "Ingredient_SKU_ID") b), '[]'::jsonb))
      order by m."SKU_ID") from public."Menu" m), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p."Promotion_ID", 'name', p."Promotion_Name",
      'discount', case when p."Type" = 'Fixed off' then p."Fixed_Discount_USD" else p."Discount_Rate" * 100 end,
      'discountType', case when p."Type" = 'Fixed off' then 'amount' else 'percent' end,
      'start', p."Start_Date", 'end', p."End_Date",
      'status', coalesce(d.status, case when lower(p."Status_at_2027_12_31") in ('inactive','cancelled') then 'Inactive' else 'Approved' end),
      'note', coalesce(d.note, ''), 'image', d.image, 'startTime', p."Hours_Start_Inclusive",
      'endTime', p."Hours_End_Exclusive", 'occasion', p."Festival", 'weekdays', p."Weekdays",
      'menuIds', coalesce((select jsonb_agg(distinct i."Menu_SKU_ID") from public."Promotion_Items" i
        where i."Promotion_ID" = p."Promotion_ID" and i."Menu_SKU_ID" is not null), '[]'::jsonb))
      order by p."Start_Date" desc, p."Promotion_ID") from public."Promotion" p
      left join public.sales_promotion_details d on d.id = p."Promotion_ID"), '[]'::jsonb),
    'festivals', coalesce((select jsonb_agg(jsonb_build_object('name', f."Festival", 'start', f."Start",
      'end', f."End", 'type', f."Type") order by f."Start", f."Festival") from public."Festival_Calendar" f), '[]'::jsonb),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id::text, 'name', a.name, 'before', a.before_margin,
      'after', a.after_margin, 'reason', a.reason, 'date', (a.created_at at time zone 'Asia/Bangkok')::date)
      order by a.created_at desc, a.id desc) from (
      select * from public.sales_price_adjustments order by created_at desc, id desc limit 500) a), '[]'::jsonb)
  );
end;
$$;

create function public.sales_read_pos(history_date date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  if history_date is null then
    return coalesce((select jsonb_agg(l.payload order by l.sold_at desc, l.id) from (
      select payload, sold_at, id from public.sales_pos_lines order by sold_at desc, id limit 1000) l), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id', p."Invoice_Key" || ' / ' || p."Menu_SKU_ID",
    'soldAt', to_char(p."Order_DateTime" at time zone 'Asia/Bangkok', 'YYYY-MM-DD"T"HH24:MI:SS'),
    'menuId', p."Menu_SKU_ID", 'channel', p."Order_Type", 'quantity', p."Quantity",
    'unitPrice', p."Price_Per_Item_USD", 'discount', coalesce(p."Discount_USD",0),
    'promotionId', coalesce(p."Promotion_ID",''), 'status', 'paid')
    order by p."Order_DateTime" desc, p."Invoice_Key", p."Menu_SKU_ID") from public."POS" p
    where p."Order_DateTime" >= history_date::timestamp at time zone 'Asia/Bangkok'
      and p."Order_DateTime" < (history_date + 1)::timestamp at time zone 'Asia/Bangkok'), '[]'::jsonb);
end;
$$;

-- Record the sale and deduct the same dated lots and ledger used by Operations in one transaction.
create function public.sales_record_pos(lines jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  sale jsonb;
  sale_id text;
  stock_ref text;
  sold timestamp;
  menu_id text;
  promotion_id text;
  units numeric;
  price numeric;
  discount numeric;
  sale_status text;
  command_id uuid;
  bom record;
  recipe_count integer;
  lot public.operations_lots%rowtype;
  amount numeric;
  taken numeric;
  inserted integer := 0;
begin
  if jsonb_typeof(lines) is distinct from 'array' then
    raise exception 'Send a list of sale lines.' using errcode = '22023';
  end if;
  if jsonb_array_length(lines) not between 1 and 500 then
    raise exception 'Send between 1 and 500 sale lines per import.' using errcode = '22023';
  end if;
  -- One sales batch at a time also keeps recipe edits from racing a paid sale.
  perform pg_advisory_xact_lock(190731, 1);
  for sale in select value from jsonb_array_elements(lines)
  loop
    sale_id := nullif(btrim(sale->>'id'), '');
    menu_id := nullif(btrim(sale->>'menuId'), '');
    promotion_id := nullif(btrim(sale->>'promotionId'), '');
    sold := (sale->>'soldAt')::timestamp;
    units := (sale->>'quantity')::numeric;
    price := (sale->>'unitPrice')::numeric;
    discount := (sale->>'discount')::numeric;
    sale_status := sale->>'status';
    if sale_id is null or length(sale_id) > 100 or sold is null or not isfinite(sold)
      or coalesce(sale->>'soldAt','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'
      or sold > (statement_timestamp() at time zone 'Asia/Bangkok') + interval '1 minute'
      or coalesce(length(btrim(sale->>'channel')),0) not between 1 and 80
      or units is null or units not between 1 and 999999 or units <> trunc(units)
      or price is null or price not between 0 and 9999999.99 or price <> round(price,2)
      or discount is null or discount not between 0 and least(units * price,9999999.99) or discount <> round(discount,2)
      or sale_status is null or sale_status not in ('paid','refunded','void','cancelled') then
      raise exception 'Enter a valid sale line, store time, status, quantity, and amount.' using errcode = '22023';
    end if;
    sale := jsonb_build_object('id',sale_id,'soldAt',sale->>'soldAt','menuId',menu_id,
      'promotionId',coalesce(promotion_id,''),'channel',btrim(sale->>'channel'),'quantity',units,
      'unitPrice',price,'discount',discount,'status',sale_status) ||
      case when coalesce(sale->>'knownOn','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        then jsonb_build_object('knownOn',sale->>'knownOn') else '{}'::jsonb end;
    if exists (select 1 from public.sales_pos_lines l where l.id = sale_id) then
      if exists (select 1 from public.sales_pos_lines l where l.id = sale_id and l.payload = sale) then continue; end if;
      raise exception 'Line % already exists with different values.', sale_id using errcode = '23505';
    end if;
    if not exists (select 1 from public."Menu" m where m."SKU_ID" = menu_id) then
      raise exception 'Unknown menu ID %.', menu_id using errcode = '22023';
    end if;
    if promotion_id is not null and not exists (select 1 from public."Promotion" p
      where p."Promotion_ID" = promotion_id) then
      raise exception 'Unknown promotion ID %.', promotion_id using errcode = '22023';
    end if;
    insert into public.sales_pos_lines(id,payload,sold_at,entered_by) values (sale_id,sale,sold,actor);
    inserted := inserted + 1;
    if sale_status <> 'paid' then continue; end if;
    if not exists (select 1 from public."Menu" m where m."SKU_ID" = menu_id
      and lower(coalesce(m."Status",'')) <> 'discontinued'
      and (nullif(btrim(m."Available_From"),'') is null or m."Available_From" <= sold::date::text)
      and (nullif(btrim(m."Available_Through"),'') is null or m."Available_Through" >= sold::date::text)) then
      raise exception 'Menu item % is unavailable on the sale date.', menu_id using errcode = '22023';
    end if;
    stock_ref := 'sales:' || sale_id;
    perform pg_advisory_xact_lock(hashtextextended(stock_ref, 0));
    if exists (select 1 from public.operations_sale_usage u where u.sale_line = stock_ref) then
      raise exception 'This sales line already deducted stock.' using errcode = '23505';
    end if;
    command_id := gen_random_uuid();
    insert into public.operations_commands (id,actor,kind,payload)
      values (command_id,actor,'post_sale',jsonb_build_object('sale_line',stock_ref,'sold_on',sold::date,'menu_id',menu_id));
    recipe_count := 0;
    for bom in
      select b."Ingredient_SKU_ID" as sku, sum(b."Quantity"::numeric) as quantity,
        bool_and(coalesce(b."UOM" = s."Base_Unit" and b."Quantity" > 0 and b."Quantity" < 1000000000,false)) as valid
      from public."BOM" b left join public."SKU_Master" s on s."SKU_ID" = b."Ingredient_SKU_ID"
      where b."Menu_SKU_ID" = menu_id group by b."Ingredient_SKU_ID" order by b."Ingredient_SKU_ID"
    loop
      recipe_count := recipe_count + 1;
      amount := bom.quantity * units;
      if not bom.valid or amount is null or amount not between 0.001 and 999999999999999.999
        or amount <> round(amount, 3) then
        raise exception 'Check BOM quantity and base unit for ingredient %.', bom.sku using errcode = '22023';
      end if;
      for lot in select l.* from public.operations_lots l
        where l.sku_id = bom.sku and l.received_on <= sold::date and l.expires_on >= sold::date and l.available > 0
        order by l.received_on,l.expires_on,l.id for update
      loop
        taken := least(lot.available, amount);
        update public.operations_lots set available = available - taken where id = lot.id;
        insert into public.operations_sale_usage(sale_line,sku_id,lot_id,quantity,command_id)
          values (stock_ref,bom.sku,lot.id,taken,command_id);
        amount := amount - taken;
        exit when amount = 0;
      end loop;
      if amount > 0 then
        raise exception 'Insufficient usable stock for ingredient % in sale %.', bom.sku, sale_id using errcode = '22023';
      end if;
    end loop;
    if recipe_count = 0 then
      raise exception 'Save a recipe before selling menu item %.', menu_id using errcode = '22023';
    end if;
  end loop;
  return inserted;
end;
$$;

create function public.sales_save_menu(items jsonb, reason text, pricing_only boolean default false)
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
    total_cost := ingredient_cost * 1.35;
    selling_price := coalesce(fixed_price,greatest(0.99,ceil(total_cost * (1 + markup / 100) - 0.000000001) - 0.01));
    if is_new then
      insert into public."Menu" ("SKU_ID","SKU_Name","Category","Sub_Category","Status","Status_at_2027_12_31")
        values (item_id,item_name,category_name,category_name,'New','New');
    end if;
    -- The two physical column names contain a backslash followed by n.
    execute format('update public."Menu" set "SKU_Name" = $1, "Category" = $2, %I = $3, %I = $4,
      "Markup on Cost (%%)" = $5, "Calc_Price ($)" = $6, "Fixed_Price Override ($)" = $7,
      "Menu_Price ($)" = $8, "Profit ($)" = $9, "Margin on Price (%%)" = $10 where "SKU_ID" = $11',
      E'Ingredient_Cost ($)\\n', E'Total_Cost ($)\\n')
      using item_name,category_name,ingredient_cost,total_cost,markup::text,selling_price,fixed_price::text,
        selling_price,selling_price-total_cost,round((selling_price-total_cost)/selling_price*100,2)::text,item_id;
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
    if not is_new then
      old_margin := coalesce((previous."Menu_Price ($)" - coalesce((to_jsonb(previous)->>E'Total_Cost ($)\\n')::numeric,0))
        / nullif(previous."Menu_Price ($)",0) * 100,0);
      insert into public.sales_price_adjustments(menu_id,name,before_margin,after_margin,reason,entered_by)
        values (item_id,item_name,old_margin,(selling_price-total_cost)/selling_price*100,btrim(reason),actor);
    end if;
  end loop;
end;
$$;

create function public.sales_save_promotion(promotion jsonb, status_only boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  promo_id text := btrim(promotion->>'id');
  promo_status text := promotion->>'status';
  promo_note text := coalesce(promotion->>'note','');
  photo text := promotion->>'image';
  start_date date;
  end_date date;
  start_hour time;
  end_hour time;
  discount numeric;
  discount_type text;
  legacy_type text;
  menu_ids jsonb;
  is_new boolean;
begin
  perform public.sales_require_member();
  perform pg_advisory_xact_lock(190731, 1);
  if coalesce(length(promo_id),0) not between 1 and 100 or promo_status is null
    or promo_status not in ('Pending','Approved','Rejected','Ended','Inactive','Deleted') or length(promo_note) > 8000
    or (photo is not null and (length(photo) > 2500000 or photo !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')) then
    raise exception 'Enter valid promotion details.' using errcode = '22023';
  end if;
  select p."Type" into legacy_type from public."Promotion" p where p."Promotion_ID" = promo_id for update;
  is_new := not found;
  if coalesce(status_only,false) then
    if is_new then raise exception 'Save the promotion before changing its status.' using errcode = '22023'; end if;
  else
    start_date := (promotion->>'start')::date;
    end_date := (promotion->>'end')::date;
    start_hour := nullif(promotion->>'startTime','')::time;
    end_hour := nullif(promotion->>'endTime','')::time;
    discount := (promotion->>'discount')::numeric;
    discount_type := promotion->>'discountType';
    menu_ids := promotion->'menuIds';
    if coalesce(length(btrim(promotion->>'name')),0) not between 1 and 60
      or start_date is null or end_date is null or not isfinite(start_date) or not isfinite(end_date) or end_date < start_date
      or num_nonnulls(start_hour,end_hour) = 1 or (start_hour is not null and start_hour >= end_hour)
      or discount is null or discount_type is null or discount_type not in ('percent','amount')
      or discount not between 0 and (case when discount_type = 'percent' then 95 else 100000 end)
      or jsonb_typeof(menu_ids) is distinct from 'array' then
      raise exception 'Enter a name, dates, discount, and selected dishes.' using errcode = '22023';
    end if;
    if jsonb_array_length(menu_ids) not between 1 and 200 or exists (
      select 1 from jsonb_array_elements_text(menu_ids) id
      where id is null or not exists(select 1 from public."Menu" m where m."SKU_ID" = id)) then
      raise exception 'Select valid menu items.' using errcode = '22023';
    end if;
    if is_new then
      insert into public."Promotion" ("Promotion_ID","Promotion_Name","Start_Date","End_Date","Type",
        "Discount_Rate","Fixed_Discount_USD","Status_at_2027_12_31","Minimum_Basket_USD","Redeemed_Orders",
        "Discount_USD","Discounted_Order_Revenue_USD")
      values (promo_id,btrim(promotion->>'name'),start_date::text,end_date::text,
        case when discount_type = 'amount' then 'Fixed off' else 'Item percent' end,
        case when discount_type = 'percent' then discount/100 else 0 end,
        case when discount_type = 'amount' then discount else 0 end,promo_status,0,0,0,0);
    end if;
    update public."Promotion" set "Promotion_Name" = btrim(promotion->>'name'),
      "Start_Date" = start_date::text,"End_Date" = end_date::text,"Hours_Start_Inclusive" = start_hour::text,
      "Hours_End_Exclusive" = end_hour::text,"Festival" = nullif(btrim(promotion->>'occasion'),''),
      "Type" = case when discount_type = 'amount' then 'Fixed off'
        when legacy_type in ('Item percent','Bundle percent','Order percent') then legacy_type else 'Item percent' end,
      "Discount_Rate" = case when discount_type = 'percent' then discount/100 else 0 end,
      "Fixed_Discount_USD" = case when discount_type = 'amount' then discount else 0 end
    where "Promotion_ID" = promo_id;
    delete from public."Promotion_Items" where "Promotion_ID" = promo_id
      and "Menu_SKU_ID" is not null and "Menu_SKU_ID" not in (select jsonb_array_elements_text(menu_ids));
    insert into public."Promotion_Items" ("Promotion_ID","Menu_SKU_ID","Qty_Required","Rule")
    select promo_id,id,1,'Item' from (select distinct jsonb_array_elements_text(menu_ids) id) selected
    where not exists(select 1 from public."Promotion_Items" i where i."Promotion_ID" = promo_id and i."Menu_SKU_ID" = id);
  end if;
  if coalesce(status_only,false) then
    insert into public.sales_promotion_details(id,status,note,image) values (promo_id,promo_status,promo_note,photo)
      on conflict (id) do update set status = excluded.status, note = excluded.note;
  else
    insert into public.sales_promotion_details(id,status,note,image) values (promo_id,promo_status,promo_note,photo)
      on conflict (id) do update set note = excluded.note, image = excluded.image;
  end if;
end;
$$;

revoke all on function public.sales_require_member(), public.sales_catalog(),
  public.sales_read_pos(date), public.sales_record_pos(jsonb), public.sales_save_menu(jsonb,text,boolean),
  public.sales_save_promotion(jsonb,boolean) from public, anon, authenticated;
grant execute on function public.sales_catalog(), public.sales_read_pos(date),
  public.sales_record_pos(jsonb), public.sales_save_menu(jsonb,text,boolean), public.sales_save_promotion(jsonb,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
