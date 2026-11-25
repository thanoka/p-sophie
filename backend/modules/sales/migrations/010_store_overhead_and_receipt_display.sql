begin;

create table public.sales_store_settings (
  singleton boolean primary key default true check (singleton),
  overhead_multiplier numeric(3,2) not null check (overhead_multiplier between 1 and 3)
);

alter table public.sales_store_settings enable row level security;
revoke all on table public.sales_store_settings from public, anon, authenticated;
insert into public.sales_store_settings (overhead_multiplier) values (1.35);

create function public.sales_read_overhead()
returns numeric language plpgsql stable security definer set search_path = ''
as $$
declare
  multiplier numeric;
begin
  perform public.sales_require_member();
  select s.overhead_multiplier into strict multiplier from public.sales_store_settings s where s.singleton;
  return multiplier;
end;
$$;

create function public.sales_save_overhead(new_multiplier numeric)
returns numeric language plpgsql security definer set search_path = ''
as $$
declare
  multiplier numeric;
begin
  perform public.sales_require_member();
  if new_multiplier is null or new_multiplier not between 1 and 3 or new_multiplier <> round(new_multiplier, 2) then
    raise exception 'Enter an overhead multiplier from 1 to 3 with up to two decimal places.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(190731, 1);
  update public.sales_store_settings s set overhead_multiplier = new_multiplier where s.singleton
    returning s.overhead_multiplier into strict multiplier;
  return multiplier;
end;
$$;

revoke all on function public.sales_read_overhead(), public.sales_save_overhead(numeric) from public, anon, authenticated;
grant execute on function public.sales_read_overhead(), public.sales_save_overhead(numeric) to authenticated;

create or replace function public.sales_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  return jsonb_build_object(
    'overheadMultiplier', public.sales_read_overhead(),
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
      'note', coalesce(d.note, ''), 'image', d.image, 'startTime', left(public.sales_promotion_hour(p."Hours_Start_Inclusive",null)::text,5),
      'endTime', left(public.sales_promotion_hour(p."Hours_End_Exclusive",null)::text,5), 'occasion', p."Festival", 'weekdays', p."Weekdays",
      'minimumBasket', coalesce(p."Minimum_Basket_USD",0),
      'menuQuantities', coalesce((select jsonb_object_agg(linked.sku, linked.quantity)
        from (select i."Menu_SKU_ID" as sku, max(coalesce(i."Qty_Required",1)) as quantity
          from public."Promotion_Items" i where i."Promotion_ID" = p."Promotion_ID" and i."Menu_SKU_ID" is not null
          group by i."Menu_SKU_ID") linked), '{}'::jsonb),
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

create or replace function public.sales_read_pos(history_date date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.sales_require_member();
  if history_date is null then
    return coalesce((select jsonb_agg(l.payload || case when l.invoice_id is null then '{}'::jsonb
      else jsonb_build_object('invoiceId',l.invoice_id,'invoiceKey',i.invoice_key) end order by l.sold_at desc,l.id) from (
      select payload,sold_at,id,invoice_id from public.sales_pos_lines order by sold_at desc,id limit 1000) l
      left join public.sales_pos_invoices i on i.id = l.invoice_id), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',p."Invoice_Key" || ' / ' || p."Menu_SKU_ID",
    'invoiceKey',p."Invoice_Key",
    'soldAt',to_char(p."Order_DateTime" at time zone 'Asia/Bangkok','YYYY-MM-DD"T"HH24:MI:SS'),
    'menuId',p."Menu_SKU_ID",'channel',p."Order_Type",'quantity',p."Quantity",
    'unitPrice',p."Price_Per_Item_USD",'discount',coalesce(p."Discount_USD",0),
    'promotionId',coalesce(p."Promotion_ID",''),'status','paid')
    order by p."Order_DateTime" desc,p."Invoice_Key",p."Menu_SKU_ID") from public."POS" p
    where p."Order_DateTime" >= history_date::timestamp at time zone 'Asia/Bangkok'
      and p."Order_DateTime" < (history_date + 1)::timestamp at time zone 'Asia/Bangkok'), '[]'::jsonb);
end;
$$;

create or replace function public.sales_checkout_mixed_invoice(
  invoice_id uuid, items jsonb, channel text, promotion_id text, preset_count integer, expected_quote jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.sales_require_member();
  request jsonb := jsonb_build_object('items',items,'channel',channel,'promotionId',promotion_id,'presetCount',preset_count);
  priced_at timestamp;
  current_quote jsonb;
  previous public.sales_pos_invoices%rowtype;
  sale_lines jsonb;
  receipt_key text;
begin
  if invoice_id is null or jsonb_typeof(expected_quote) is distinct from 'object' then
    raise exception 'A confirmed sale price is required.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(190731,1);
  select * into previous from public.sales_pos_invoices b where b.id = invoice_id;
  if found then
    if previous.entered_by = actor and previous.request = request and previous.quote = expected_quote then
      return jsonb_build_object('status','saved','invoiceKey',previous.invoice_key);
    end if;
    raise exception 'This sale line is already recorded.' using errcode = '23505';
  end if;

  priced_at := clock_timestamp() at time zone 'Asia/Bangkok';
  current_quote := public.sales_price_mixed_invoice(items,channel,promotion_id,preset_count,priced_at);
  if current_quote is distinct from expected_quote or current_quote->>'issue' is not null then
    return jsonb_build_object('status','quote_changed','quote',current_quote);
  end if;

  select jsonb_agg(jsonb_build_object('id','POS-' || invoice_id::text || '-' || seq,
    'soldAt',to_char(priced_at,'YYYY-MM-DD"T"HH24:MI:SS'),'menuId',q->>'menuId','channel',channel,
    'quantity',q->'quantity','unitPrice',q->'unitPrice','discount',q->'discount',
    'promotionId',case when (q->>'discount')::numeric > 0 then coalesce(promotion_id,'') else '' end,
    'status','paid') order by seq) into sale_lines
  from jsonb_array_elements(current_quote->'items') with ordinality as line(q,seq);

  insert into public.sales_pos_invoices(id,entered_by,sold_at,request,quote)
    values (invoice_id,actor,priced_at,request,current_quote);
  if public.sales_record_pos(sale_lines) <> jsonb_array_length(sale_lines) then
    raise exception 'This sale line is already recorded.' using errcode = '23505';
  end if;
  update public.sales_pos_lines l set invoice_id = sales_checkout_mixed_invoice.invoice_id
  where l.id in (select value->>'id' from jsonb_array_elements(sale_lines));
  -- Finalize after linking the lines so the committed receipt number can be returned to the cashier.
  perform public.sales_finalize_pos_invoice(invoice_id);
  select i.invoice_key into strict receipt_key from public.sales_pos_invoices i where i.id = invoice_id;
  return jsonb_build_object('status','saved','invoiceKey',receipt_key);
end;
$$;

notify pgrst, 'reload schema';
commit;
