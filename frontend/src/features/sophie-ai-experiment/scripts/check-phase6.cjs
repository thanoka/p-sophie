const { spawnSync } = require("node:child_process");
const { resolve, join } = require("node:path");
const { mkdirSync, writeFileSync } = require("node:fs");
const root = resolve(__dirname, "../../../..");
const out = join(root, "node_modules/.cache/phase6-tests");
const compile = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "src/features/sophie-ai-experiment/localV4Inference.test.ts", "--outDir", out, "--rootDir", "src", "--module", "commonjs", "--moduleResolution", "node", "--target", "ES2022", "--esModuleInterop", "--resolveJsonModule", "--strict", "--skipLibCheck", "--noEmitOnError"], { cwd: root, stdio: "inherit" });
if (compile.error) throw compile.error;
if (compile.status !== 0) process.exit(compile.status ?? 1);
// Next aliases server-only to an empty module in its server graph. Standalone
// Node tests emulate that server context only inside this ignored test cache.
const shim = join(out, "node_modules/server-only");
mkdirSync(shim, { recursive: true }); writeFileSync(join(shim, "index.js"), '"use strict";\n');
const tests = spawnSync(process.execPath, ["--test", join(out, "features/sophie-ai-experiment/localV4Inference.test.js")], { cwd: root, stdio: "inherit" });
if (tests.error) throw tests.error;
process.exit(tests.status ?? 1);
