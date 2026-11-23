// Explicit opt-in network diagnostic. All queries are read-only and capped at 1 row.
const { spawnSync } = require("node:child_process");
const { resolve, join } = require("node:path");
const fs = require("node:fs");
const root = resolve(__dirname, "../../../..");
const out = join(root, "node_modules/.cache/supabase-live-read-phase5a");
const compile = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "src/features/sophie-ai-experiment/supabaseLiveAccess.ts", "--outDir", out, "--rootDir", "src", "--module", "commonjs", "--moduleResolution", "node", "--target", "ES2022", "--esModuleInterop", "--strict", "--skipLibCheck", "--noEmitOnError"], { cwd: root, stdio: "inherit" });
if (compile.error) throw compile.error;
if (compile.status !== 0) process.exit(compile.status ?? 1);
process.loadEnvFile(join(root, ".env"));
const { checkedExistingSupabaseClient, probeLiveReadAccess } = require(join(out, "features/sophie-ai-experiment/supabaseLiveAccess.js"));
(async () => {
  const client = checkedExistingSupabaseClient();
  const session = await client.auth.getSession();
  const reports = await probeLiveReadAccess(client);
  // Request metadata only through the current Data API role. Do not create RPCs,
  // expose schemas, inspect credentials or retry with a more privileged key.
  const constraints = await client.schema("information_schema").from("table_constraints").select("table_name,constraint_name,constraint_type").eq("table_schema", "public").in("table_name", reports.map(row => row.table)).limit(100).abortSignal(AbortSignal.timeout(5000));
  const policies = await client.schema("pg_catalog").from("pg_policies").select("tablename,policyname,roles,cmd").eq("schemaname", "public").in("tablename", reports.map(row => row.table)).limit(100).abortSignal(AbortSignal.timeout(5000));
  const metadata = { constraints: { status: constraints.status, code: constraints.error?.code ?? null, rows: constraints.error ? null : constraints.data }, policies: { status: policies.status, code: policies.error?.code ?? null, rows: policies.error ? null : policies.data } };
  const report = { projectRef: "hgzmglxmismrwvolvrpk", keyKind: "publishable", hasSession: !!session.data.session, generatedAt: new Date().toISOString(), reports, metadata };
  // The report contains only statuses/schema shapes, never row values, keys or tokens.
  const target = join(out, "read-access-report.json"); fs.writeFileSync(target, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2)); console.log(`Safe diagnostic report: ${target}`);
  if (reports.some(row => row.status === "connection_error")) process.exitCode = 1;
})().catch(() => { console.error("Read diagnostic failed; inspect configuration/network without logging secrets."); process.exitCode = 1; });
