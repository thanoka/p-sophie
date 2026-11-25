-- READ ONLY EVIDENCE. No RPC invocation, DDL, mutation, role change, or credentials.
-- Run/export numbered statements separately as JSON. Record export time/project.
-- Q1/Q2 first. Q3-Q6 require Q1 to confirm referenced columns/tables exist.
-- Expected types: POS.Order_DateTime=timestamptz; invoice/line sold_at=timestamp
-- without time zone (Bangkok local time). If types differ, stop and return Q1.
-- Training boundary: Bangkok 2026-11-22 inclusive. Later records are evidence only.
-- SQL Editor results do not establish authenticated API/RLS visibility.

-- Q1a: deployed columns/types and discovery of possible missing history/refund sources.
SELECT table_name, column_name, data_type, udt_name
FROM information_schema.columns
WHERE table_schema='public' AND (
  table_name IN ('POS','Menu','sales_pos_lines','sales_pos_invoices',
                 'sales_pos_reservations','sales_menu_creation_requests')
  OR table_name ~ '^sales_.*(refund|void|cancel|menu.*(history|event|availability))'
  OR table_name ~ '^operations_.*(stockout|availability.*history)$'
)
ORDER BY table_name, ordinal_position;

-- Q1b: actual uniqueness/FKs, not inferred from sample records.
SELECT c.relname AS table_name, k.conname, k.contype,
       pg_get_constraintdef(k.oid, true) AS definition
FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN
 ('POS','Menu','sales_pos_lines','sales_pos_invoices','sales_menu_creation_requests')
ORDER BY c.relname,k.conname;

-- Q1c: source visibility metadata. Still verify actual reads with the existing session.
SELECT c.relname AS table_name,c.relrowsecurity AS rls_enabled,
       has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
       p.policyname,p.roles,p.cmd,p.qual
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
LEFT JOIN pg_policies p ON p.schemaname=n.nspname AND p.tablename=c.relname
WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname IN
 ('POS','Menu','sales_pos_lines','sales_pos_invoices','sales_menu_creation_requests')
ORDER BY c.relname,p.policyname;

-- Q2a: inspect deployed definitions ONLY; never call checkout/finalizer/save RPCs.
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       md5(pg_get_functiondef(p.oid)) AS definition_fingerprint,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prokind='f' AND p.proname IN
 ('sales_record_pos','sales_checkout_invoice','sales_finalize_pos_invoice',
  'sales_list_pos','sales_apply_menu_availability','sales_set_menu_availability',
  'sales_save_menu')
ORDER BY p.proname,arguments;

-- Discover refund/void/cancel routines by signature only; review discovered names
-- before requesting their definitions. A missing routine is not proof of no refunds.
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prokind='f'
  AND p.proname ~ '^sales_.*(refund|void|cancel)'
ORDER BY p.proname,arguments;

-- Q2b: deployed triggers and their exact trigger-function definitions.
SELECT c.relname AS table_name,t.tgname,t.tgenabled,
       pg_get_triggerdef(t.oid,true) AS trigger_definition,
       pg_get_functiondef(t.tgfoid) AS trigger_function_definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname='public' AND c.relname IN
 ('POS','Menu','sales_pos_invoices','sales_pos_lines','sales_menu_creation_requests')
ORDER BY c.relname,t.tgname;

-- Q3: actual recorded line statuses/quantities, including standalone lines.
-- Do not treat these status names as a legacy POS business rule.
WITH lines AS (
 SELECT sold_at,invoice_id,payload->>'status' AS status,
   CASE WHEN length(payload->>'quantity')<100 AND
     payload->>'quantity' ~ '^[+-]?[0-9]+([.][0-9]+)?$'
     THEN (payload->>'quantity')::numeric END AS quantity
 FROM public.sales_pos_lines
)
SELECT CASE WHEN sold_at<timestamp '2026-11-23' THEN 'through_training_cutoff'
       ELSE 'after_training_cutoff_evidence_only' END AS scope,
       status,invoice_id IS NOT NULL AS invoice_linked,count(*) AS rows,
       count(*) FILTER (WHERE quantity IS NULL) AS invalid_quantity_rows,
       count(*) FILTER (WHERE quantity<0) AS negative_rows,
       count(*) FILTER (WHERE quantity=0) AS zero_rows,
       min(sold_at) AS first_local_sale,max(sold_at) AS last_local_sale
FROM lines GROUP BY 1,2,3 ORDER BY 1,2,3;

-- Q4: full visible invoice-to-POS quantity/time reconciliation, never source addition.
-- Limited result: per-class counts and at most 3 internal-reference examples/class.
-- Uses all invoice-linked records to detect currently deployed synchronization;
-- rows after cutoff never become historical training observations.
WITH bills AS (
 SELECT id,invoice_key,sold_at FROM public.sales_pos_invoices
), line_groups AS (
 SELECT l.invoice_id,l.payload->>'menuId' AS menu_id,count(*) AS line_count,
   count(*) FILTER (WHERE l.payload->>'status' IS DISTINCT FROM 'paid') AS nonpaid,
   count(*) FILTER (WHERE NOT coalesce(length(l.payload->>'quantity')<100 AND
     l.payload->>'quantity' ~ '^[0-9]+([.][0-9]+)?$',false)) AS invalid,
   sum(CASE WHEN length(l.payload->>'quantity')<100 AND
     l.payload->>'quantity' ~ '^[0-9]+([.][0-9]+)?$'
     THEN (l.payload->>'quantity')::numeric END) AS line_quantity
 FROM public.sales_pos_lines l WHERE l.invoice_id IS NOT NULL
 GROUP BY l.invoice_id,l.payload->>'menuId'
), expected AS (
 SELECT b.*,g.menu_id,g.line_count,g.nonpaid,g.invalid,g.line_quantity
 FROM bills b FULL JOIN line_groups g ON g.invoice_id=b.id
), mirrored AS (
 SELECT p."Invoice_Key" AS invoice_key,p."Menu_SKU_ID" AS menu_id,
   count(*) AS pos_rows,sum(p."Quantity") AS pos_quantity,
   min(p."Order_DateTime" AT TIME ZONE 'Asia/Bangkok') AS first_pos_local,
   max(p."Order_DateTime" AT TIME ZONE 'Asia/Bangkok') AS last_pos_local
 FROM public."POS" p WHERE EXISTS
   (SELECT 1 FROM bills b WHERE b.invoice_key=p."Invoice_Key")
 GROUP BY p."Invoice_Key",p."Menu_SKU_ID"
), reconciled AS (
 SELECT coalesce(e.invoice_key,p.invoice_key) AS invoice_key,
   coalesce(e.menu_id,p.menu_id) AS menu_id,e.sold_at,p.first_pos_local,
   e.line_quantity,p.pos_quantity,p.pos_rows,
   CASE WHEN e.id IS NULL AND e.line_count IS NOT NULL THEN 'orphan_invoice_linked_lines'
     WHEN e.id IS NULL THEN 'unexpected_mirror_menu'
     WHEN e.invoice_key IS NULL THEN 'unfinalized_invoice'
     WHEN e.line_count IS NULL THEN 'invoice_without_lines'
     WHEN e.nonpaid>0 THEN 'nonpaid_linked_lines_review'
     WHEN e.invalid>0 OR e.line_quantity IS NULL OR e.line_quantity<=0
       OR trunc(e.line_quantity)<>e.line_quantity THEN 'invalid_line_quantity'
     WHEN p.pos_rows IS NULL THEN 'missing_pos_mirror'
     WHEN p.pos_rows<>1 THEN 'duplicate_pos_mirror'
     WHEN e.line_quantity IS DISTINCT FROM p.pos_quantity THEN 'quantity_mismatch'
     WHEN p.first_pos_local IS DISTINCT FROM date_trunc('second',e.sold_at)
       OR p.last_pos_local IS DISTINCT FROM date_trunc('second',e.sold_at)
       THEN 'timestamp_mismatch'
     ELSE 'matched' END AS reconciliation
 FROM expected e FULL JOIN mirrored p
   ON e.invoice_key=p.invoice_key AND e.menu_id=p.menu_id
), ranked AS (
 SELECT *,row_number() OVER (PARTITION BY reconciliation ORDER BY sold_at,invoice_key,menu_id) AS sample_n
 FROM reconciled
)
SELECT reconciliation,count(*) AS sku_invoice_groups,
 count(*) FILTER (WHERE sold_at<timestamp '2026-11-23') AS groups_through_training_cutoff,
 count(*) FILTER (WHERE sold_at>=timestamp '2026-11-23') AS later_groups_evidence_only,
 coalesce(jsonb_agg(jsonb_build_object('invoice_key',invoice_key,'menu_id',menu_id,
   'sold_at_local',sold_at,'pos_time_local',first_pos_local,
   'line_quantity',line_quantity,'pos_quantity',pos_quantity,'pos_rows',pos_rows)
   ORDER BY sample_n) FILTER (WHERE sample_n<=3),'[]'::jsonb) AS examples
FROM ranked GROUP BY reconciliation ORDER BY reconciliation;

-- Q5: historical POS coverage by invoice linkage. Unlinked legacy != invalid sale.
SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM public.sales_pos_invoices i
         WHERE i.invoice_key=p."Invoice_Key") THEN 'legacy_or_unlinked_requires_owner_evidence'
       ELSE 'invoice_linked_not_yet_asserted_authoritative' END AS source_group,
 count(*) AS pos_rows,count(DISTINCT p."Invoice_Key") AS invoice_keys,
 min((p."Order_DateTime" AT TIME ZONE 'Asia/Bangkok')::date) AS first_day,
 max((p."Order_DateTime" AT TIME ZONE 'Asia/Bangkok')::date) AS last_day,
 count(*) FILTER (WHERE p."Quantity"<0) AS negative_rows,
 count(*) FILTER (WHERE p."Quantity"=0) AS zero_rows
FROM public."POS" p
WHERE p."Order_DateTime"<timestamptz '2026-11-23 00:00:00+07'
GROUP BY 1 ORDER BY 1;
-- EXISTS avoids multiplying POS rows even if invoice_key uniqueness is absent.
-- An absent constraint remains a synchronization evidence finding, not an assumed key.

-- Q6: only missing lifecycle fields and initial availability intent; no POS/SKU reread.
-- Current mutable dates and creation payloads alone cannot prove historical zero sales.
SELECT m."SKU_ID",m."Status",m."Available_From",m."Available_Through",
 (SELECT coalesce(jsonb_agg(jsonb_build_object('request_id',r.id,
    'initial_selling_status',r.payload->>'sellingStatus',
    'initial_planned_from',r.payload->>'plannedFrom')),'[]'::jsonb)
  FROM public.sales_menu_creation_requests r WHERE r.menu_id=m."SKU_ID") AS initial_intents
FROM public."Menu" m ORDER BY m."SKU_ID";
-- Join Q6 locally with the EXISTING sku_week_gap_review.csv. No new weekly extraction.
-- Request historical event rows only if Q1 identifies a real audit/event relation.
-- Existing Closing_Stock snapshots alone do not prove in-week stockouts or zero demand.
