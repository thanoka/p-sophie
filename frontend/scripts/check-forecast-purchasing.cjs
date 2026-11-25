const ts = require('typescript'), fs = require('fs');
for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, f);
require('../src/features/purchasing/forecast-purchasing-data.test.ts');
require('../src/lib/daily-ingredient-needs.test.ts');

