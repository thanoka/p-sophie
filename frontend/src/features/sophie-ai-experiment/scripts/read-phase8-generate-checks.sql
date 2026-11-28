-- Phase 8 / Stage 2: READ ONLY query generator, after reviewing Stage 1 metadata.
-- These SELECTs return SQL TEXT only; nothing executes that returned SQL.
-- Copy only reviewed generated SELECT statements into a separate SQL Editor run.
-- Business identifiers are obtained from the live catalogs and quoted with %I.
-- No assumed Status, pending, pack, known-on, or logical-order key is introduced.
-- Add model-context table names to allowlists only after Stage 1 confirms them.
-- The reference day is explicitly 2026-11-24; inventory example is 2026-11-22.

-- 1. Missing values and date/numeric profiles for actually observed columns.
-- Text dates are never blindly cast to date; text extents are not calendar proof.
WITH observed AS (
  SELECT table_schema, table_name, column_name, data_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                       'Promotion','Festival_Calendar')
)
SELECT table_name, column_name, data_type,
       'catalog_verified_identifier_not_semantic_mapping' AS evidence_scope,
       CASE
       WHEN data_type = 'date' THEN format(
         $sql$SELECT %L AS table_name, %L AS column_name, count(*) AS visible_rows, count(*) FILTER (WHERE %I IS NULL) AS null_rows, min(%I) AS minimum_day, max(%I) AS maximum_day, count(*) FILTER (WHERE %I > DATE '2026-11-24') AS after_reference_day FROM %I.%I;$sql$,
         table_name, column_name, column_name, column_name, column_name, column_name, table_schema, table_name)
       WHEN data_type = 'timestamp with time zone' THEN format(
         $sql$SELECT %L AS table_name, %L AS column_name, count(*) AS visible_rows, count(*) FILTER (WHERE %I IS NULL) AS null_rows, min(%I) AS minimum_instant, max(%I) AS maximum_instant, count(*) FILTER (WHERE (%I AT TIME ZONE 'Asia/Bangkok')::date > DATE '2026-11-24') AS after_reference_bangkok_day FROM %I.%I;$sql$,
         table_name, column_name, column_name, column_name, column_name, column_name, table_schema, table_name)
       WHEN data_type = 'timestamp without time zone' THEN format(
         $sql$SELECT %L AS table_name, %L AS column_name, count(*) AS visible_rows, count(*) FILTER (WHERE %I IS NULL) AS null_rows, min(%I) AS minimum_wall_timestamp, max(%I) AS maximum_wall_timestamp, 'wall_timezone_requires_owner_confirmation' AS limitation FROM %I.%I;$sql$,
         table_name, column_name, column_name, column_name, column_name, table_schema, table_name)
       WHEN data_type IN ('smallint','integer','bigint','numeric','real','double precision') THEN format(
         $sql$SELECT %L AS table_name, %L AS column_name, count(*) AS visible_rows, count(*) FILTER (WHERE %I IS NULL) AS null_rows, count(*) FILTER (WHERE %I < 0) AS negative_rows_not_refund_proof, count(*) FILTER (WHERE %I = 0) AS observed_zero_rows, count(*) FILTER (WHERE %I::text IN ('NaN','Infinity','-Infinity')) AS nonfinite_rows FROM %I.%I;$sql$,
         table_name, column_name, column_name, column_name, column_name, column_name, table_schema, table_name)
       WHEN data_type IN ('text','character varying','character') AND column_name ~* '(date|time|known|publish|announc|approv)' THEN format(
         $sql$SELECT %L AS table_name, %L AS column_name, count(*) AS visible_rows, count(*) FILTER (WHERE %I IS NULL OR btrim(%I::text) = '') AS missing_rows, min(%I::text) AS minimum_text_not_validated_date, max(%I::text) AS maximum_text_not_validated_date, count(*) FILTER (WHERE %I IS NOT NULL AND %I::text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') AS not_date_only_shape FROM %I.%I;$sql$,
         table_name, column_name, column_name, column_name, column_name, column_name, column_name, column_name, table_schema, table_name)
       WHEN data_type IN ('text','character varying','character') AND column_name ~* '(qty|quant|stock|pack|amount|lead|safety|moq)' THEN format(
         $sql$SELECT %L AS table_name, %L AS column_name, count(*) AS visible_rows, count(*) FILTER (WHERE %I IS NULL OR btrim(%I::text) = '') AS missing_rows, count(*) FILTER (WHERE %I IS NOT NULL AND btrim(%I::text) !~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+|[0-9]{1,3}(,[0-9]{3})+([.][0-9]+)?)([eE][+-]?[0-9]+)?$') AS requires_numeric_parser_review FROM %I.%I;$sql$,
         table_name, column_name, column_name, column_name, column_name, column_name, table_schema, table_name)
       ELSE format(
         $sql$SELECT %L AS table_name, %L AS column_name, count(*) AS visible_rows, count(*) FILTER (WHERE %I IS NULL) AS null_rows FROM %I.%I;$sql$,
         table_name, column_name, column_name, table_schema, table_name)
       END AS read_only_sql
FROM observed
ORDER BY table_name, column_name;

-- 2. Candidate status/unit dictionaries. A label distribution cannot establish
-- cancel/refund meaning, remaining PO balance, or a unit/pack conversion factor.
SELECT table_name, column_name,
       'candidate_dictionary_requires_owner_semantics' AS evidence_scope,
       format(
         $sql$SELECT %I::text AS observed_label, count(*) AS visible_rows FROM %I.%I GROUP BY %I::text ORDER BY visible_rows DESC, observed_label LIMIT 30;$sql$,
         column_name, table_schema, table_name, column_name) AS read_only_sql
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('POS','SKU','SKU_Master','Purchase_Orders','Promotion','Festival_Calendar')
  AND ((column_name ~* '(status|state|unit|uom)'
        AND data_type IN ('text','character varying','character','USER-DEFINED'))
       OR (column_name ~* '(status|state)'
           AND data_type IN ('smallint','integer','bigint','numeric')))
ORDER BY table_name, column_name;

-- 3. Duplicate counts for declared PK/Unique keys, without disclosing key values.
-- A nullable key remains ineligible even if a current sample has no nulls.
WITH declared AS (
  SELECT n.nspname AS schema_name, c.relname AS table_name, con.conname,
         con.convalidated, con.condeferrable,
         bool_and(a.attnotnull) AS all_columns_not_null,
         string_agg(format('%I', a.attname), ', ' ORDER BY k.ordinality) AS quoted_keys
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ordinality)
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
  WHERE n.nspname = 'public' AND con.contype IN ('p','u')
    AND c.relname IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                      'Promotion','Festival_Calendar')
  GROUP BY n.nspname, c.relname, con.conname, con.convalidated, con.condeferrable
)
SELECT table_name, conname, all_columns_not_null, convalidated, condeferrable,
       format(
         $sql$WITH duplicate_groups AS (SELECT count(*) AS n FROM %I.%I GROUP BY %s HAVING count(*) > 1) SELECT count(*) AS duplicate_key_groups, COALESCE(max(n), 0) AS maximum_rows_per_duplicate_key FROM duplicate_groups;$sql$,
         schema_name, table_name, quoted_keys) AS read_only_sql
FROM declared
ORDER BY (table_name = 'POS') DESC, table_name, conname;

-- 4. FK visibility checks only for declared, public-to-public relationships.
-- Under RLS an unmatched reference may be hidden, not a physical orphan.
WITH relationships AS (
  SELECT n.nspname AS source_schema, c.relname AS source_table, con.conname,
         nr.nspname AS target_schema, cr.relname AS target_table,
         string_agg(format('src.%I IS NOT NULL', a.attname), ' AND ' ORDER BY k.ordinality) AS nonnull_source,
         string_agg(format('src.%I = ref.%I', a.attname, ar.attname), ' AND ' ORDER BY k.ordinality) AS join_predicate
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_class cr ON cr.oid = con.confrelid
  JOIN pg_namespace nr ON nr.oid = cr.relnamespace
  CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(attnum, refattnum, ordinality)
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
  JOIN pg_attribute ar ON ar.attrelid = cr.oid AND ar.attnum = k.refattnum
  WHERE n.nspname = 'public' AND nr.nspname = 'public' AND con.contype = 'f'
    AND c.relname IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                      'Promotion','Festival_Calendar')
  GROUP BY n.nspname, c.relname, con.conname, nr.nspname, cr.relname
)
SELECT source_table, conname, target_table,
       format(
         $sql$SELECT count(*) AS rls_visible_unmatched_nonnull_reference_rows FROM %I.%I src WHERE %s AND NOT EXISTS (SELECT 1 FROM %I.%I ref WHERE %s);$sql$,
         source_schema, source_table, nonnull_source, target_schema, target_table, join_predicate) AS read_only_sql
FROM relationships
ORDER BY source_table, conname;

-- 5. Known SKU snapshot mapping supplied earlier by the owner, rechecked against
-- catalogs NOW before any statement referencing those business columns is built.
-- No Closing_Stock sum. Grouping is a diagnostic, not proof of lot grain.
WITH observed AS (
  SELECT column_name, data_type FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'SKU'
), readiness AS (
  SELECT count(*) FILTER (WHERE column_name IN ('Date','SKU_ID','Base_Unit')) = 3 AS columns_present,
         count(*) FILTER (WHERE column_name = 'Date'
           AND data_type IN ('date','text','character varying','character')) = 1 AS supported_date_storage
  FROM observed
)
SELECT 'SKU' AS table_name,
       CASE WHEN columns_present AND supported_date_storage
         THEN 'generated_after_current_catalog_check'
         ELSE 'not_generated_mapping_or_date_grain_requires_review'
       END AS status,
       CASE WHEN columns_present AND supported_date_storage THEN format(
         $sql$WITH snapshot_grain AS (SELECT count(*) AS n, count(DISTINCT %I::text) AS units, bool_or(%I IS NULL OR btrim(%I::text) = '') AS missing_unit FROM %I.%I WHERE %I::text = %L GROUP BY %I, %I) SELECT count(*) AS visible_sku_day_groups, count(*) FILTER (WHERE n > 1) AS duplicate_sku_day_groups, count(*) FILTER (WHERE units > 1) AS mixed_unit_groups, count(*) FILTER (WHERE missing_unit) AS missing_unit_groups, COALESCE(max(n), 0) AS maximum_rows_per_sku_day FROM snapshot_grain;$sql$,
         'Base_Unit', 'Base_Unit', 'Base_Unit', 'public', 'SKU', 'Date', '2026-11-22', 'Date', 'SKU_ID')
       ELSE NULL END AS read_only_sql
FROM readiness;
