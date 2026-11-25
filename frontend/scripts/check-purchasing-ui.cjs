const { spawnSync } = require("node:child_process");
const { resolve, join } = require("node:path");
const { writeFileSync, copyFileSync, readdirSync, mkdirSync } = require("node:fs");
const root = resolve(__dirname, "..");
const out = join(root, "node_modules/.cache/purchasing-ui-tests");
const ts = require(join(root, "node_modules/typescript"));
const options = { outDir: out, rootDir: resolve(root, ".."), module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, resolveJsonModule: true, strict: true, skipLibCheck: true, noEmitOnError: true, baseUrl: root, paths: { "@/*": ["src/*"] } };
const program = ts.createProgram([join(root, "src/features/operations/purchasing/purchasing.test.tsx"), join(root, "src/features/operations/purchasing/purchase-lifecycle.test.ts"), join(root, "next-env.d.ts")], options);
const emit = program.emit(); const diagnostics = [...ts.getPreEmitDiagnostics(program), ...emit.diagnostics];
if (diagnostics.length) { console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCanonicalFileName: f => f, getCurrentDirectory: () => root, getNewLine: () => "\n" })); process.exit(1); }
// Mirror the existing Next @/ alias for SSR component tests, only in this child.
const alias = join(out, "alias.cjs");
// Mirror existing CSS modules for the original Workspace providers in SSR tests.
for (const file of readdirSync(join(root, "src"), { recursive: true }).filter(file => file.endsWith(".css"))) {
  const target = join(out, "frontend/src", file); mkdirSync(require("node:path").dirname(target), { recursive: true });
  copyFileSync(join(root, "src", file), target);
}
writeFileSync(alias, `require.extensions['.css']=(module)=>{module.exports=new Proxy({},{get:(_,key)=>key==='__esModule'?false:String(key)});};const Module=require('node:module'),path=require('node:path');const load=Module._load;Module._load=function(request,...args){if(request==='next/navigation')return {useRouter:()=>({push:()=>{}}),useSearchParams:()=>new URLSearchParams(globalThis.purchasingTestQuery||''),usePathname:()=>'/purchasing/'};return load.call(this,request,...args);};const original=Module._resolveFilename;Module._resolveFilename=function(request,...args){return original.call(this,request.startsWith('@/')?path.join(__dirname,"frontend/src",request.slice(2)):request,...args);};`);
const tests = spawnSync(process.execPath, ["--require", alias, "--test", join(out, "frontend/src/features/operations/purchasing/purchasing.test.js"), join(out, "frontend/src/features/operations/purchasing/purchase-lifecycle.test.js")], { cwd: root, stdio: "inherit" });
if (tests.error) throw tests.error;
process.exit(tests.status ?? 1);
