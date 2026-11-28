begin;

create or replace function public.sales_catalog()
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

create or replace function public.sales_save_promotion(promotion jsonb, status_only boolean default false)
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
  quantities jsonb;
  offer_scope text := promotion->>'offerScope';
  minimum_basket numeric;
  new_type text;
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
    quantities := promotion->'menuQuantities';
    minimum_basket := (promotion->>'minimumBasket')::numeric;
    if coalesce(length(btrim(promotion->>'name')),0) not between 1 and 60
      or start_date is null or end_date is null or not isfinite(start_date) or not isfinite(end_date) or end_date < start_date
      or num_nonnulls(start_hour,end_hour) = 1 or (start_hour is not null and start_hour >= end_hour)
      or discount is null or discount_type is null or discount_type not in ('percent','amount')
      or discount not between 0 and (case when discount_type = 'percent' then 95 else 100000 end)
      or jsonb_typeof(menu_ids) is distinct from 'array'
      or (minimum_basket is not null and (minimum_basket not between 0 and 9999999.99 or minimum_basket <> round(minimum_basket,2)))
      or (offer_scope is not null and (offer_scope not in ('preset','order')
        or discount <= 0 or minimum_basket is null or jsonb_typeof(quantities) is distinct from 'object')) then
      raise exception 'Enter a name, dates, discount, and selected dishes.' using errcode = '22023';
    end if;
    if (offer_scope = 'order' and jsonb_array_length(menu_ids) <> 0)
      or (coalesce(offer_scope,'preset') = 'preset' and jsonb_array_length(menu_ids) not between 1 and
        (case when offer_scope is null then 200 else 50 end))
      or exists (
      select 1 from jsonb_array_elements_text(menu_ids) id
      where id is null or not exists(select 1 from public."Menu" m where m."SKU_ID" = id)) then
      raise exception 'Select valid menu items.' using errcode = '22023';
    end if;
    if offer_scope = 'preset' and exists (
      select 1 from jsonb_array_elements_text(menu_ids) sku(id)
      where coalesce(quantities->>sku.id,'') !~ '^[1-9][0-9]{0,5}$'
    ) then
      raise exception 'Enter a whole number of each menu item in the promotion.' using errcode = '22023';
    end if;
    new_type := case
      when discount_type = 'amount' then 'Fixed off'
      when offer_scope = 'order' then 'Order percent'
      when offer_scope = 'preset' and legacy_type = 'Item percent' then 'Item percent'
      when offer_scope = 'preset' then 'Bundle percent'
      when legacy_type in ('Item percent','Bundle percent','Order percent') then legacy_type
      else 'Item percent' end;
    if is_new then
      insert into public."Promotion" ("Promotion_ID","Promotion_Name","Start_Date","End_Date","Type",
        "Discount_Rate","Fixed_Discount_USD","Status_at_2027_12_31","Minimum_Basket_USD","Redeemed_Orders",
        "Discount_USD","Discounted_Order_Revenue_USD")
      values (promo_id,btrim(promotion->>'name'),start_date::text,end_date::text,
        new_type,
        case when discount_type = 'percent' then discount/100 else 0 end,
        case when discount_type = 'amount' then discount else 0 end,promo_status,coalesce(minimum_basket,0),0,0,0);
    end if;
    update public."Promotion" set "Promotion_Name" = btrim(promotion->>'name'),
      "Start_Date" = start_date::text,"End_Date" = end_date::text,"Hours_Start_Inclusive" = start_hour::text,
      "Hours_End_Exclusive" = end_hour::text,"Festival" = nullif(btrim(promotion->>'occasion'),''),
      "Type" = new_type, "Minimum_Basket_USD" = coalesce(minimum_basket,"Minimum_Basket_USD"),
      "Discount_Rate" = case when discount_type = 'percent' then discount/100 else 0 end,
      "Fixed_Discount_USD" = case when discount_type = 'amount' then discount else 0 end
    where "Promotion_ID" = promo_id;
    delete from public."Promotion_Items" where "Promotion_ID" = promo_id
      and "Menu_SKU_ID" is not null and "Menu_SKU_ID" not in (select jsonb_array_elements_text(menu_ids));
    insert into public."Promotion_Items" ("Promotion_ID","Menu_SKU_ID","Qty_Required","Rule")
    select promo_id,id,1,'Item' from (select distinct jsonb_array_elements_text(menu_ids) id) selected
    where not exists(select 1 from public."Promotion_Items" i where i."Promotion_ID" = promo_id and i."Menu_SKU_ID" = id);
    if offer_scope = 'preset' then
      update public."Promotion_Items" i set "Qty_Required" = (quantities->>i."Menu_SKU_ID")::bigint,
        "Rule" = case when new_type = 'Bundle percent' then 'Required bundle component'
          when new_type = 'Item percent' then 'Eligible discounted item' else 'Item' end
      where i."Promotion_ID" = promo_id and i."Menu_SKU_ID" in (select jsonb_array_elements_text(menu_ids));
    end if;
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

notify pgrst, 'reload schema';
commit;
