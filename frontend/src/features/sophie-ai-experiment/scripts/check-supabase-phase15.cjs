const { spawnSync } = require("node:child_process");
const { resolve, join } = require("node:path");
const root = resolve(__dirname, "../../../..");
const out = join(root, "node_modules/.cache/supabase-phase15");
const source = "src/features/sophie-ai-experiment";
const compile = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"),
  `${source}/supabaseDataAdapter.test.ts`, `${source}/supabaseForecastRepository.test.ts`, `${source}/supabaseForecastPreparation.test.ts`,
  "--outDir", out, "--rootDir", "src", "--module", "commonjs", "--moduleResolution", "node",
  "--target", "ES2022", "--esModuleInterop", "--strict", "--skipLibCheck", "--noEmitOnError"], { cwd: root, stdio: "inherit" });
if (compile.error) throw compile.error;
if (compile.status !== 0) process.exit(compile.status ?? 1);
const result = spawnSync(process.execPath, ["--test", ...["supabaseDataAdapter", "supabaseForecastRepository", "supabaseForecastPreparation"].map(name => join(out, `features/sophie-ai-experiment/${name}.test.js`))], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
