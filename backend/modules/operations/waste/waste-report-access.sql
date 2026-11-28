-- Waste records inherit the signed-in user's read access to their SKU catalog.
begin;

alter table public."WasteReport" enable row level security;
grant select on public."WasteReport" to authenticated;

drop policy if exists waste_report_read on public."WasteReport";
create policy waste_report_read on public."WasteReport"
  for select to authenticated
  using (
    exists (
      select 1 from public."SKU_Master" sku
      where sku."SKU_ID" = "WasteReport"."SKU_ID"
    )
  );

commit;
