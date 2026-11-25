begin;

select pg_advisory_xact_lock(190731, 1);

alter table public.sales_promotion_details
  add column creation_request_id uuid unique;

create sequence public.sales_promotion_number as bigint;
revoke all on sequence public.sales_promotion_number from public, anon, authenticated;

select setval('public.sales_promotion_number',
  coalesce(max(substring(ids.id from '^MOCK-P([0-9]{1,15})$')::bigint), 0) + 1, false)
from (
  select "Promotion_ID" as id from public."Promotion"
  union all
  select "Promotion_ID" from public."Promotion_Archive"
  union all
  select id from public.sales_promotion_details
) ids;

create function public.sales_create_promotion(promotion jsonb)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  request_id uuid := (promotion->>'id')::uuid;
  promotion_id text;
  promotion_number text;
begin
  perform public.sales_require_member();
  if request_id is null then
    raise exception 'A promotion creation request ID is required.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(190731, 1);
  select d.id into promotion_id
  from public.sales_promotion_details d where d.creation_request_id = request_id;
  if found then
    if not exists (select 1 from public."Promotion" p where p."Promotion_ID" = promotion_id) then
      raise exception 'This promotion was removed. Reopen the form to create a new promotion.' using errcode = '22023';
    end if;
    return promotion_id;
  end if;

  loop
    promotion_number := nextval('public.sales_promotion_number')::text;
    promotion_id := 'MOCK-P' || lpad(promotion_number, greatest(3, length(promotion_number)), '0');
    exit when not exists (select 1 from public."Promotion" p where p."Promotion_ID" = promotion_id)
      and not exists (select 1 from public."Promotion_Archive" a where a."Promotion_ID" = promotion_id)
      and not exists (select 1 from public.sales_promotion_details d where d.id = promotion_id);
  end loop;

  perform public.sales_save_promotion(jsonb_set(promotion, '{id}', to_jsonb(promotion_id)));
  update public.sales_promotion_details set creation_request_id = request_id where id = promotion_id;
  return promotion_id;
end;
$$;

revoke all on function public.sales_create_promotion(jsonb) from public, anon, authenticated;
grant execute on function public.sales_create_promotion(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
