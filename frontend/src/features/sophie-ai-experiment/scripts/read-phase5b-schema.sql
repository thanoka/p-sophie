-- READ ONLY. Run only in the team's authorized SQL Editor and share metadata,
-- not passwords, tokens, user records, or database connection strings.
-- Nothing in this file creates/changes tables, grants, policies or data.
-- Run each numbered group separately. SQL Editor may use a different role from
-- the signed-in app; these results do not establish the app's RLS visibility.
-- Data checks below return summaries only. They do not calculate pending stock.

-- 1. PK/unique constraints. POS appears first; null-capable keys are unsuitable.
SELECT c.relname AS table_name, con.conname AS constraint_name,
       CASE con.contype WHEN 'p' THEN 'primary_key' ELSE 'unique_constraint' END AS constraint_type,
       array_agg(a.attname ORDER BY k.ordinality) AS key_columns,
       bool_and(a.attnotnull) AS all_columns_not_null
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ordinality)
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
WHERE n.nspname = 'public' AND con.contype IN ('p','u')
  AND c.relname IN ('Menu','BOM','POS','SKU','SKU_Master','Promotion','Festival_Calendar','Purchase_Orders')
GROUP BY c.relname, con.conname, con.contype
ORDER BY (c.relname = 'POS') DESC, c.relname, con.conname;

-- 2. Columns/types for the eight tables (exact case-sensitive names).
SELECT table_name, column_name, data_type, udt_name, is_nullable, ordinal_position
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('Menu','BOM','POS','SKU','SKU_Master','Promotion','Festival_Calendar','Purchase_Orders')
ORDER BY table_name, ordinal_position;

-- 3. Foreign keys, preserving composite-key column alignment.
SELECT c.relname AS table_name, con.conname AS constraint_name,
       array_agg(a.attname ORDER BY k.ordinality) AS key_columns,
       nr.nspname AS referenced_schema, cr.relname AS referenced_table,
       array_agg(ar.attname ORDER BY k.ordinality) AS referenced_columns
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_class cr ON cr.oid = con.confrelid
JOIN pg_namespace nr ON nr.oid = cr.relnamespace
CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(attnum, refattnum, ordinality)
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
JOIN pg_attribute ar ON ar.attrelid = cr.oid AND ar.attnum = k.refattnum
WHERE n.nspname = 'public' AND con.contype = 'f'
  AND c.relname IN ('Menu','BOM','POS','SKU','SKU_Master','Promotion','Festival_Calendar','Purchase_Orders')
GROUP BY c.relname, con.conname, nr.nspname, cr.relname
ORDER BY c.relname, con.conname;

-- 4a. SKU date shape/visible extent. Text order is not calendar validation.
SELECT count(*) AS visible_rows,
       min("Date"::text) AS minimum_date_text,
       max("Date"::text) AS maximum_date_text,
       count(*) FILTER (WHERE "Date" IS NULL
         OR "Date"::text !~ '^\d{4}-\d{2}-\d{2}$') AS missing_or_bad_date_shape,
       count(*) FILTER (WHERE "SKU_ID" IS NULL
         OR btrim("SKU_ID"::text) = '') AS missing_sku_id
FROM public."SKU";

-- 4b. Exact as-of snapshot grain; choose the intended as-of date explicitly.
-- Duplicate rows require lot/grain review; Closing_Stock is never summed.
SELECT "Date", "SKU_ID", count(*) AS rows_per_sku_day,
       count(DISTINCT "Base_Unit") AS distinct_base_units
FROM public."SKU"
WHERE "Date"::text = '2026-11-22'
GROUP BY "Date", "SKU_ID"
HAVING count(*) > 1
ORDER BY rows_per_sku_day DESC, "SKU_ID"
LIMIT 50;

-- 5a. PO status distribution across visible history, including any future rows.
-- This is not an as-of pending balance. Qty_Base's meaning must be confirmed.
SELECT "Status"::text AS status, count(*) AS visible_rows,
       count(*) FILTER (WHERE "Qty_Base" IS NULL) AS missing_qty_base,
       count(*) FILTER (WHERE "Receipt_Date" IS NULL) AS missing_receipt_date
FROM public."Purchase_Orders"
GROUP BY "Status"::text
ORDER BY visible_rows DESC, status
LIMIT 50;

-- 5b. Discover actual remaining/received/known-on columns; do not invent names.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'Purchase_Orders'
  AND column_name ~* '(qty|quant|remain|receiv|pending|outstand|known|status|receipt|unit)'
ORDER BY ordinal_position;

-- 6. Discover Promotion/Festival columns. Candidate dates need owner semantics;
-- a changed/created timestamp is not automatically a valid historical known-on.
SELECT table_name, column_name, data_type, is_nullable,
       CASE WHEN column_name ~* '(known|creat|publish|approv|effective|version|date|start|end)'
            THEN 'date_or_version_candidate_requires_review'
            ELSE 'other_column' END AS review_hint
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('Promotion', 'Festival_Calendar')
ORDER BY table_name, ordinal_position;

-- 7a. Base-unit labels only; matching labels do not establish pack conversions.
SELECT 'SKU' AS table_name, "Base_Unit"::text AS base_unit, count(*) AS visible_rows
FROM public."SKU" GROUP BY "Base_Unit"::text
UNION ALL
SELECT 'SKU_Master', "Base_Unit"::text, count(*)
FROM public."SKU_Master" GROUP BY "Base_Unit"::text
ORDER BY table_name, base_unit;

-- 7b. Discover purchase-unit/pack/lead/safety/MOQ metadata without guessing names.
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name IN ('SKU', 'SKU_Master')
  AND column_name ~* '(unit|uom|pack|purchase|order|lead|safety|moq)'
ORDER BY table_name, ordinal_position;
