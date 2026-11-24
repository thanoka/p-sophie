-- Phase 8 / Stage 1: READ ONLY catalog inspection. Run numbered groups separately
-- in the team's authorized Supabase SQL Editor. No business-column assumptions.
-- Share metadata results, never credentials, connection strings or JWT values.
-- SQL Editor may be an owner/bypass role: it cannot certify the app user's RLS
-- coverage. No role changes or manufactured Auth session are used here.

-- 1. Execution context; claims presence is only a boolean, not proof of identity.
SELECT current_user AS execution_role, session_user AS session_role,
       current_setting('server_version') AS postgres_version,
       current_setting('TimeZone') AS session_timezone,
       NULLIF(current_setting('request.jwt.claims', true), '') IS NOT NULL
         AS request_claims_present_not_identity_proof,
       r.rolsuper, r.rolbypassrls,
       current_timestamp AS inspected_at
FROM pg_roles r
WHERE r.rolname = current_user;

-- 2. Known business tables plus discovery of actual model-context table names.
-- A candidate name is not an approved semantic mapping.
SELECT n.nspname AS schema_name, c.relname AS table_name, c.relkind,
       pg_get_userbyid(c.relowner) AS table_owner,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls,
       has_schema_privilege(n.oid, 'USAGE') AS current_role_schema_usage,
       has_table_privilege(c.oid, 'SELECT') AS current_role_table_select,
       c.reltuples AS estimated_rows_not_coverage
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m')
  AND (c.relname IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                    'Promotion','Festival_Calendar')
       OR c.relname ~* '(promo|festival|calendar)')
ORDER BY c.relname;

-- 3. Actual columns/types/nullability. No data rows or default expressions.
SELECT table_schema, table_name, ordinal_position, column_name,
       data_type, udt_schema, udt_name, is_nullable,
       CASE
         WHEN column_name ~* '(status|state|cancel|refund|return|void|net|gross)'
           THEN 'status_or_quantity_semantics_candidate'
         WHEN column_name ~* '(known|creat|publish|announc|approv|version|revision)'
           THEN 'availability_candidate_not_proof_of_historical_known_on'
         WHEN column_name ~* '(unit|uom|pack|purchase|remain|receiv|pending|outstand|lead|safety|moq)'
           THEN 'inventory_or_po_semantics_candidate'
         ELSE 'review_with_contract'
       END AS review_hint
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                     'Promotion','Festival_Calendar')
       OR table_name ~* '(promo|festival|calendar)')
ORDER BY table_name, ordinal_position;

-- 4. Declared PK/Unique constraints, preserving key order. Non-null constraint
-- evidence is necessary for the current repository; a duplicate-free sample is
-- never a replacement. Deferrable/nonvalidated evidence needs explicit review.
SELECT c.relname AS table_name, con.conname AS constraint_name,
       CASE con.contype WHEN 'p' THEN 'primary_key' ELSE 'unique_constraint' END AS constraint_type,
       array_agg(a.attname ORDER BY k.ordinality) AS key_columns,
       bool_and(a.attnotnull) AS all_columns_not_null,
       con.convalidated, con.condeferrable, con.condeferred
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ordinality)
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
WHERE n.nspname = 'public' AND con.contype IN ('p','u')
  AND (c.relname IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                    'Promotion','Festival_Calendar')
       OR c.relname ~* '(promo|festival|calendar)')
GROUP BY c.relname, con.conname, con.contype, con.convalidated,
         con.condeferrable, con.condeferred
ORDER BY (c.relname = 'POS') DESC, c.relname, con.conname;

-- 5. Unique indexes, including expression/partial/included-column distinctions.
-- Index-only proof is not yet accepted by the existing repository evidence type.
SELECT c.relname AS table_name, ci.relname AS index_name,
       i.indisprimary, i.indisunique, i.indisvalid, i.indisready, i.indislive,
       i.indimmediate,
       array_agg(a.attname ORDER BY k.ordinality) AS key_columns,
       bool_and(COALESCE(a.attnotnull, false)) AS all_key_columns_not_null,
       i.indpred IS NOT NULL AS is_partial,
       i.indexprs IS NOT NULL AS has_expressions,
       con.conname AS backing_constraint,
       pg_get_indexdef(i.indexrelid) AS index_definition
FROM pg_index i
JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_class ci ON ci.oid = i.indexrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL unnest(i.indkey::smallint[]) WITH ORDINALITY AS k(attnum, ordinality)
LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
LEFT JOIN pg_constraint con ON con.conindid = i.indexrelid AND con.contype IN ('p','u')
WHERE n.nspname = 'public' AND i.indisunique
  AND k.ordinality <= i.indnkeyatts
  AND (c.relname IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                    'Promotion','Festival_Calendar')
       OR c.relname ~* '(promo|festival|calendar)')
GROUP BY c.relname, ci.relname, i.indexrelid, i.indisprimary, i.indisunique,
         i.indisvalid, i.indisready, i.indislive, i.indimmediate,
         (i.indpred IS NOT NULL), (i.indexprs IS NOT NULL), con.conname
ORDER BY c.relname, ci.relname;

-- 6. Actual foreign-key relationships, including composite key alignment.
SELECT c.relname AS table_name, con.conname AS constraint_name,
       array_agg(a.attname ORDER BY k.ordinality) AS source_columns,
       nr.nspname AS referenced_schema, cr.relname AS referenced_table,
       array_agg(ar.attname ORDER BY k.ordinality) AS referenced_columns,
       con.convalidated, con.confmatchtype
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_class cr ON cr.oid = con.confrelid
JOIN pg_namespace nr ON nr.oid = cr.relnamespace
CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(attnum, refattnum, ordinality)
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
JOIN pg_attribute ar ON ar.attrelid = cr.oid AND ar.attnum = k.refattnum
WHERE n.nspname = 'public' AND con.contype = 'f'
  AND c.relname IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                    'Promotion','Festival_Calendar')
GROUP BY c.relname, con.conname, nr.nspname, cr.relname,
         con.convalidated, con.confmatchtype
ORDER BY c.relname, con.conname;

-- 7. Effective table SELECT capability for the real Supabase API roles.
-- Grants alone cannot demonstrate that any RLS-visible row exists.
SELECT r.rolname AS api_role, c.relname AS table_name,
       has_schema_privilege(r.oid, n.oid, 'USAGE') AS schema_usage,
       has_table_privilege(r.oid, c.oid, 'SELECT') AS table_select,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN pg_roles r
WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
  AND r.rolname IN ('anon','authenticated')
  AND (c.relname IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                    'Promotion','Festival_Calendar')
       OR c.relname ~* '(promo|festival|calendar)')
ORDER BY c.relname, r.rolname;

-- 8. Relevant SELECT policies. Inspect expressions in the authorized SQL Editor;
-- share only necessary policy metadata, never user records or credentials.
SELECT t.tablename, t.rowsecurity AS rls_enabled,
       p.policyname, p.permissive, p.roles, p.cmd, p.qual AS using_expression
FROM pg_tables t
LEFT JOIN pg_policies p ON p.schemaname = t.schemaname
  AND p.tablename = t.tablename AND p.cmd IN ('SELECT','ALL')
WHERE t.schemaname = 'public'
  AND (t.tablename IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                      'Promotion','Festival_Calendar')
       OR t.tablename ~* '(promo|festival|calendar)')
ORDER BY t.tablename, p.policyname;

-- 9. Column-level SELECT grants if table-level SELECT is absent.
SELECT grantee, table_schema, table_name, column_name, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND privilege_type = 'SELECT'
  AND grantee IN ('anon','authenticated')
  AND (table_name IN ('POS','Menu','BOM','SKU','SKU_Master','Purchase_Orders',
                     'Promotion','Festival_Calendar')
       OR table_name ~* '(promo|festival|calendar)')
ORDER BY table_name, grantee, column_name;
