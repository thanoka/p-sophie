begin;

create table public.operations_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('viewer', 'operator', 'pos'))
);

create table public.operations_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 120),
  contact text not null default '' check (length(contact) <= 240),
  active boolean not null default true
);

create table public.operations_supplier_items (
  supplier_id uuid not null references public.operations_suppliers(id),
  sku_id text not null,
  active boolean not null default true,
  primary key (supplier_id, sku_id)
);

create table public.operations_orders (
  id uuid primary key,
  supplier_id uuid not null,
  sku_id text not null,
  ordered numeric(18, 3) not null check (ordered > 0),
  received numeric(18, 3) not null default 0 check (received >= 0 and received <= ordered),
  unit_cost numeric(18, 6) check (unit_cost >= 0),
  created_on date not null,
  expected_on date,
  cancelled_at timestamptz,
  foreign key (supplier_id, sku_id) references public.operations_supplier_items(supplier_id, sku_id)
);

create table public.operations_lots (
  id uuid primary key,
  order_id uuid references public.operations_orders(id),
  sku_id text not null,
  lot_code text not null check (length(btrim(lot_code)) between 1 and 100),
  received_on date not null,
  expires_on date not null check (expires_on >= received_on),
  received numeric(18, 3) not null check (received > 0),
  available numeric(18, 3) not null check (available >= 0 and available <= received),
  unit_cost numeric(18, 6) check (unit_cost >= 0),
  unique (sku_id, lot_code)
);

create index operations_lots_fifo_idx on public.operations_lots (sku_id, received_on, expires_on, id) where available > 0;

create table public.operations_waste (
  id uuid primary key,
  lot_id uuid not null references public.operations_lots(id),
  recorded_on date not null,
  quantity numeric(18, 3) not null check (quantity > 0),
  unit_cost numeric(18, 6) check (unit_cost >= 0),
  reason text not null check (length(btrim(reason)) between 1 and 240)
);

create table public.operations_commands (
  id uuid primary key,
  actor uuid not null,
  kind text not null,
  payload jsonb not null,
  recorded_at timestamptz not null default now()
);

create table public.operations_sale_usage (
  sale_line text not null,
  sku_id text not null,
  lot_id uuid not null references public.operations_lots(id),
  quantity numeric(18, 3) not null check (quantity > 0),
  command_id uuid not null references public.operations_commands(id),
  primary key (sale_line, sku_id, lot_id)
);

create function public.operations_role()
returns text language sql stable security definer set search_path = ''
as $$ select role from public.operations_members where user_id = (select auth.uid()) $$;

create function public.operations_catalog()
returns table (sku_id text, sku_name text, unit text, unit_cost numeric)
language sql stable security definer set search_path = ''
as $$
  select distinct on (s."SKU_ID") s."SKU_ID", s."SKU_Name", s."Base_Unit",
    case when s."Cost_Per_Base_Unit" >= 0 and s."Cost_Per_Base_Unit" < 1000000000000
      then round(s."Cost_Per_Base_Unit"::numeric, 6) end
  from public."SKU_Master" s
  where (select public.operations_role()) in ('viewer', 'operator', 'pos') and s."SKU_ID" is not null
  order by s."SKU_ID", s."SKU_Name", s."Base_Unit"
$$;

create function public.operations_command(request_id uuid, action text, details jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  member_role text := public.operations_role();
  sku text;
  amount numeric;
  cost numeric;
  stock_date date := (statement_timestamp() at time zone 'Asia/Bangkok')::date;
  event_date date;
  expiry_date date;
  expected_date date;
  linked_id uuid;
  label text;
  sale_reference text;
  sale_item jsonb;
  order_row public.operations_orders%rowtype;
  lot_row public.operations_lots%rowtype;
  allocated numeric;
begin
  if actor_id is null or member_role is null
    or (action = 'post_sale' and member_role <> 'pos')
    or (action <> 'post_sale' and member_role <> 'operator') then
    raise exception 'Operations write access is required.' using errcode = '42501';
  end if;
  if request_id is null or action is null or details is null or jsonb_typeof(details) <> 'object' then
    raise exception 'An operation identifier and data are required.' using errcode = '22023';
  end if;

  insert into public.operations_commands(id, actor, kind, payload)
    values (request_id, actor_id, action, details) on conflict (id) do nothing;
  if not found then
    if exists (
      select 1 from public.operations_commands c
      where c.id = request_id and c.actor = actor_id and c.kind = action and c.payload = details
    ) then return;
    end if;
    raise exception 'This operation identifier was already used.' using errcode = '23505';
  end if;

  sku := nullif(btrim(details->>'sku_id'), '');
  if action in ('opening_lot', 'create_order', 'assign_supplier')
    and not exists (select 1 from public."SKU_Master" s where s."SKU_ID" = sku) then
    raise exception 'Choose an existing ingredient.' using errcode = '22023';
  end if;

  if action in ('opening_lot', 'create_order', 'receive_order', 'record_waste') then
    amount := (details->>'quantity')::numeric;
    if amount is null or amount <= 0 or amount >= 1000000000000000 or round(amount, 3) <> amount then
      raise exception 'Quantity must be positive with at most three decimals.' using errcode = '22023';
    end if;
  end if;
  if action in ('opening_lot', 'create_order') then
    cost := nullif(details->>'unit_cost', '')::numeric;
    if cost < 0 or cost >= 1000000000000 or round(cost, 6) <> cost then
      raise exception 'Unit cost must be nonnegative with at most six decimals.' using errcode = '22023';
    end if;
    if cost is null then
      select c.unit_cost into cost from public.operations_catalog() c where c.sku_id = sku;
    end if;
  end if;

  case action
    when 'save_supplier' then
      label := nullif(btrim(details->>'name'), '');
      if label is null then raise exception 'Enter a supplier name.' using errcode = '22023'; end if;
      linked_id := nullif(details->>'supplier_id', '')::uuid;
      if linked_id is null then
        insert into public.operations_suppliers(id, name, contact, active)
          values (request_id, label, coalesce(btrim(details->>'contact'), ''), coalesce((details->>'active')::boolean, true));
      else
        update public.operations_suppliers set
          name = label, contact = coalesce(btrim(details->>'contact'), ''),
          active = coalesce((details->>'active')::boolean, true)
        where id = linked_id;
        if not found then raise exception 'Supplier not found.' using errcode = '22023'; end if;
      end if;

    when 'assign_supplier' then
      linked_id := (details->>'supplier_id')::uuid;
      perform 1 from public.operations_suppliers where id = linked_id and active for update;
      if not found then raise exception 'Choose an active supplier.' using errcode = '22023'; end if;
      insert into public.operations_supplier_items(supplier_id, sku_id, active)
        values (linked_id, sku, coalesce((details->>'active')::boolean, true))
        on conflict (supplier_id, sku_id) do update set active = excluded.active;

    when 'create_order' then
      linked_id := (details->>'supplier_id')::uuid;
      expected_date := nullif(details->>'expected_on', '')::date;
      if expected_date < stock_date then raise exception 'The expected date cannot be in the past.' using errcode = '22023'; end if;
      perform 1 from public.operations_suppliers where id = linked_id and active for update;
      if not found then raise exception 'Choose an active supplier.' using errcode = '22023'; end if;
      if not exists (select 1 from public.operations_supplier_items i where i.supplier_id = linked_id and i.sku_id = sku and i.active) then
        raise exception 'Assign this ingredient to the supplier before ordering.' using errcode = '22023';
      end if;
      insert into public.operations_orders(id, supplier_id, sku_id, ordered, unit_cost, created_on, expected_on)
        values (request_id, linked_id, sku, amount, cost, stock_date, expected_date);

    when 'cancel_order' then
      update public.operations_orders set cancelled_at = now()
        where id = (details->>'order_id')::uuid and cancelled_at is null and received < ordered;
      if not found then raise exception 'There is no outstanding order balance to cancel.' using errcode = '22023'; end if;

    when 'opening_lot', 'receive_order' then
      event_date := (details->>'received_on')::date;
      expiry_date := (details->>'expires_on')::date;
      if event_date is null or expiry_date is null or not isfinite(event_date) or not isfinite(expiry_date)
        or event_date > stock_date or expiry_date < event_date then
        raise exception 'Check the received and use-by dates.' using errcode = '22023';
      end if;
      label := nullif(btrim(details->>'lot_code'), '');
      if label is null then raise exception 'Enter a lot reference.' using errcode = '22023'; end if;
      if action = 'receive_order' then
        update public.operations_orders o set received = o.received + amount
          where o.id = (details->>'order_id')::uuid and o.cancelled_at is null
            and event_date >= o.created_on and amount <= o.ordered - o.received
          returning o.* into order_row;
        if not found then
          raise exception 'Receipt exceeds the outstanding quantity or predates the order.' using errcode = '22023';
        end if;
        sku := order_row.sku_id;
        linked_id := order_row.id;
        cost := order_row.unit_cost;
      end if;
      insert into public.operations_lots(id, order_id, sku_id, lot_code, received_on, expires_on, received, available, unit_cost)
        values (request_id, linked_id, sku, label, event_date, expiry_date, amount, amount, cost);

    when 'record_waste' then
      event_date := (details->>'recorded_on')::date;
      label := nullif(btrim(details->>'reason'), '');
      if event_date is null or not isfinite(event_date) or event_date > stock_date or label is null then
        raise exception 'Enter a valid waste date and reason.' using errcode = '22023';
      end if;
      update public.operations_lots l set available = l.available - amount
        where l.id = (details->>'lot_id')::uuid and event_date >= l.received_on and amount <= l.available
        returning l.* into lot_row;
      if not found then raise exception 'Waste exceeds the available quantity or predates the lot.' using errcode = '22023'; end if;
      insert into public.operations_waste(id, lot_id, recorded_on, quantity, reason, unit_cost)
        values (request_id, lot_row.id, event_date, amount, label, lot_row.unit_cost);

    when 'post_sale' then
      event_date := (details->>'sold_on')::date;
      sale_reference := nullif(btrim(details->>'sale_line'), '');
      if sale_reference is null or length(sale_reference) > 120 or event_date is null
        or not isfinite(event_date) or event_date > stock_date then
        raise exception 'Enter a valid sales line reference and date.' using errcode = '22023';
      end if;
      if jsonb_typeof(details->'ingredients') is distinct from 'array' then
        raise exception 'Include the ingredient quantities for this sale.' using errcode = '22023';
      end if;
      if jsonb_array_length(details->'ingredients') not between 1 and 100 or exists (
        select 1 from jsonb_array_elements(details->'ingredients') value
        group by btrim(value->>'sku_id') having count(*) > 1
      ) then
        raise exception 'Each ingredient must appear once in the sales line.' using errcode = '22023';
      end if;

      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sale_reference, 0));
      if exists (select 1 from public.operations_sale_usage u where u.sale_line = sale_reference) then
        raise exception 'This sales line already deducted stock.' using errcode = '23505';
      end if;
      for sale_item in select value from jsonb_array_elements(details->'ingredients') value order by btrim(value->>'sku_id')
      loop
        sku := nullif(btrim(sale_item->>'sku_id'), '');
        amount := (sale_item->>'quantity')::numeric;
        if sku is null or amount is null or amount <= 0 or amount >= 1000000000000000 or round(amount, 3) <> amount then
          raise exception 'Each sales ingredient requires a SKU and positive quantity.' using errcode = '22023';
        end if;
        for lot_row in select l.* from public.operations_lots l
          where l.sku_id = sku and l.received_on <= event_date and l.expires_on >= event_date and l.available > 0
          order by l.received_on, l.expires_on, l.id for update
        loop
          allocated := least(amount, lot_row.available);
          update public.operations_lots set available = available - allocated where id = lot_row.id;
          insert into public.operations_sale_usage(sale_line, sku_id, lot_id, quantity, command_id)
            values (sale_reference, sku, lot_row.id, allocated, request_id);
          amount := amount - allocated;
          exit when amount = 0;
        end loop;
        if amount > 0 then raise exception 'Insufficient usable stock for this sale.' using errcode = '22023'; end if;
      end loop;

    else raise exception 'Unknown Operations action.' using errcode = '22023';
  end case;
end;
$$;

revoke all on function public.operations_role() from public, anon, authenticated;
revoke all on function public.operations_catalog() from public, anon, authenticated;
revoke all on function public.operations_command(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.operations_role(), public.operations_catalog(),
  public.operations_command(uuid, text, jsonb) to authenticated;

do $$
declare relation text;
begin
  foreach relation in array array['operations_members', 'operations_commands', 'operations_sale_usage',
    'operations_suppliers', 'operations_supplier_items', 'operations_orders', 'operations_lots', 'operations_waste']
  loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on table public.%I from public, anon, authenticated', relation);
    if relation not in ('operations_members', 'operations_commands') then
      execute format('grant select on table public.%I to authenticated', relation);
      if relation in ('operations_lots', 'operations_sale_usage') then
        execute format('create policy operations_member_select on public.%I for select to authenticated using ((select public.operations_role()) in (''viewer'', ''operator'', ''pos''))', relation);
      else
        execute format('create policy operations_member_select on public.%I for select to authenticated using ((select public.operations_role()) in (''viewer'', ''operator''))', relation);
      end if;
    end if;
  end loop;

  foreach relation in array array['SKU','SKU_Master','Lot_Usage','WasteReport','Purchase_Orders','Supplier']
  loop
    if not exists (
      select 1 from pg_catalog.pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relname = relation and c.relrowsecurity
    ) then
      raise exception 'Expected RLS-enabled historical table public.%', relation;
    end if;
    execute format('grant select on table public.%I to authenticated', relation);
    execute format('create policy operations_history_select on public.%I for select to authenticated using ((select public.operations_role()) in (''viewer'', ''operator''))', relation);
  end loop;
end;
$$;

-- Copy verified supplier names and SKU associations only. Opening stock is entered from a confirmed count.
insert into public.operations_suppliers (name, contact)
select btrim("Supplier name"), left(coalesce(min(nullif(btrim("Supplier description"), '')), ''), 240)
from public."Supplier"
where length(btrim("Supplier name")) between 1 and 120
group by btrim("Supplier name");

insert into public.operations_supplier_items (supplier_id, sku_id)
select distinct s.id, m."SKU_ID"
from public.operations_suppliers s
join public."SKU_Master" m on s.name = btrim(m."Supplier_Name")
where m."SKU_ID" is not null;

commit;
