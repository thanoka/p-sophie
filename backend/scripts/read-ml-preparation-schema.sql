-- Read-only catalog audit. No source records, credentials or SQL execution functions.
-- SQL Editor visibility is not proof of authenticated application RLS coverage.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       c.relkind, c.relrowsecurity AS rls_enabled,
       a.attname AS column_name, format_type(a.atttypid,a.atttypmod) AS column_type,
       a.attnotnull AS not_null
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
WHERE c.relkind IN ('r','p','v','m')
  AND n.nspname NOT IN ('information_schema','auth','storage','realtime','extensions','vault','supabase_functions','supabase_migrations','graphql','graphql_public')
  AND n.nspname NOT LIKE 'pg_%'
ORDER BY n.nspname,c.relname,a.attnum;

SELECT n.nspname AS schema_name,c.relname AS table_name,
       con.conname AS constraint_name,con.contype AS constraint_type,
       pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con
JOIN pg_class c ON c.oid=con.conrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','stocksophie_ml') AND con.contype IN ('p','u','f','c')
ORDER BY n.nspname,c.relname,con.conname;
