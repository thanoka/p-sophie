-- READ ONLY. Run with authorized SQL Editor access. No customer or supplier contact data.
-- Establish actual columns/keys before designing any migration; execute no write probe.
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND
  (table_name IN ('Supplier', 'Purchase_Orders') OR table_name ILIKE '%receipt%' OR table_name ILIKE '%advice%')
ORDER BY table_name, ordinal_position;

SELECT c.relname AS table_name, con.conname, con.contype, pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND
  (c.relname IN ('Supplier', 'Purchase_Orders') OR c.relname ILIKE '%receipt%' OR c.relname ILIKE '%advice%')
ORDER BY c.relname, con.conname;

SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public' AND
  (tablename IN ('Supplier', 'Purchase_Orders') OR tablename ILIKE '%receipt%' OR tablename ILIKE '%advice%')
ORDER BY tablename, policyname;

SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND table_name IN ('Supplier', 'Purchase_Orders')
ORDER BY table_name, grantee, privilege_type;

SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
       p.prosecdef AS security_definer, p.proacl
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND
  (p.proname ILIKE '%purchase%' OR p.proname ILIKE '%receipt%' OR p.proname = 'operations_role')
ORDER BY p.proname;

-- Additional evidence required for safe reuse (SELECT only; do not execute automatically).
-- Include existing inventory/write ledgers so the migration does not create a competing stock writer.
SELECT table_schema, table_name, column_name, data_type, udt_schema, udt_name,
       column_default, is_identity, is_generated, generation_expression
FROM information_schema.columns
WHERE table_schema NOT IN ('pg_catalog', 'information_schema', 'auth', 'storage')
 AND (table_name IN ('Supplier', 'Purchase_Orders', 'SKU', 'SKU_Master')
      OR table_name ~* '(receipt|purchase|supplier|advice|stock.*(event|movement)|inventory.*(event|movement))')
ORDER BY table_schema, table_name, ordinal_position;

SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'auth', 'storage')
 AND (tablename IN ('Supplier', 'Purchase_Orders', 'SKU', 'SKU_Master')
      OR tablename ~* '(receipt|purchase|supplier|advice|stock.*(event|movement)|inventory.*(event|movement))')
ORDER BY schemaname, tablename, indexname;

SELECT n.nspname AS schema_name, c.relname AS table_name, c.relrowsecurity,
       t.tgname, pg_get_triggerdef(t.oid) AS trigger_definition
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_trigger t ON t.tgrelid = c.oid AND NOT t.tgisinternal
WHERE n.nspname NOT IN ('pg_catalog','information_schema','auth','storage')
 AND c.relname IN ('Supplier','Purchase_Orders','SKU','SKU_Master')
ORDER BY n.nspname, c.relname, t.tgname;

SELECT n.nspname AS schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_function_result(p.oid) AS result_type, p.prosecdef, p.proconfig,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog','information_schema','auth','storage')
 AND p.prokind = 'f'
 AND p.proname ~* '(supplier|purchase|receipt|inventory|stock|operations_role|can_.*(manage|receive)|record_waste|update_waste)'
ORDER BY n.nspname, p.proname;
-- Function bodies/manager authorization semantics must also be reviewed by the owner.
-- Function names and EXECUTE grants alone do not prove safe write access.
