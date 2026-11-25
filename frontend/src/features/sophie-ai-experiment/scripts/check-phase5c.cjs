const { resolve, join } = require("node:path");
const { spawnSync } = require("node:child_process");
const root = resolve(__dirname, "../../../..");
const ts = require(join(root, "node_modules/typescript"));
const out = join(root, "node_modules/.cache/phase5c-tests");
const options = { outDir: out, rootDir: resolve(root, ".."), module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, resolveJsonModule: true, strict: true, skipLibCheck: true, noEmitOnError: true, baseUrl: root, paths: { "@/*": ["src/*"] } };
const program = ts.createProgram([join(root, "src/features/sophie-ai-experiment/sophieMessengerController.test.tsx"), join(root, "next-env.d.ts")], options);
const emit = program.emit();
const diagnostics = [...ts.getPreEmitDiagnostics(program), ...emit.diagnostics];
if (diagnostics.length) { console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCanonicalFileName: f => f, getCurrentDirectory: () => root, getNewLine: () => "\n" })); process.exit(1); }
const tests = spawnSync(process.execPath, ["--test", join(out, "frontend/src/features/sophie-ai-experiment/sophieMessengerController.test.js")], { cwd: root, stdio: "inherit" });
if (tests.error) throw tests.error;
process.exit(tests.status ?? 1);
