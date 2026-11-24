const { spawnSync } = require("node:child_process");
const { resolve, join } = require("node:path");
const { writeFileSync } = require("node:fs");
const root = resolve(__dirname, "../../../..");
const out = join(root, "node_modules/.cache/simulation-tests");
const ts = require(join(root, "node_modules/typescript"));
const options = { outDir: out, rootDir: join(root, "src"), module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, resolveJsonModule: true, strict: true, skipLibCheck: true, noEmitOnError: true, baseUrl: root, paths: { "@/*": ["src/*"] } };
const program = ts.createProgram([join(root, "src/features/sophie-ai-experiment/referenceSimulation.test.tsx"), join(root, "next-env.d.ts")], options);
const emit = program.emit(); const diagnostics = [...ts.getPreEmitDiagnostics(program), ...emit.diagnostics];
if (diagnostics.length) { console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCanonicalFileName: f => f, getCurrentDirectory: () => root, getNewLine: () => "\n" })); process.exit(1); }
// Mirror the existing Next @/ alias for SSR component tests, only in this child.
const alias = join(out, "alias.cjs");
writeFileSync(alias, `const Module=require('node:module'),path=require('node:path');const original=Module._resolveFilename;Module._resolveFilename=function(request,...args){return original.call(this,request.startsWith('@/')?path.join(__dirname,request.slice(2)):request,...args);};`);
const tests = spawnSync(process.execPath, ["--require", alias, "--test", join(out, "features/sophie-ai-experiment/referenceSimulation.test.js")], { cwd: root, stdio: "inherit" });
if (tests.error) throw tests.error;
process.exit(tests.status ?? 1);
