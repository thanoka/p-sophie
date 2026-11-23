const { spawnSync } = require("node:child_process");
const { resolve, join } = require("node:path");
const { mkdirSync, writeFileSync } = require("node:fs");
const root = resolve(__dirname, "../../../..");
const out = join(root, "node_modules/.cache/forecast-v4-phase1");
const source = "src/features/sophie-ai-experiment";
const result = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"),
  `${source}/forecastV4Adapter.test.ts`, `${source}/ForecastV4Demo.tsx`, "--outDir", out,
  "--module", "commonjs", "--moduleResolution", "node", "--target", "ES2022", "--jsx", "react-jsx",
  "--esModuleInterop", "--resolveJsonModule", "--strict", "--skipLibCheck", "--noEmitOnError"], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const compiled = out;
const tests = spawnSync(process.execPath, ["--test", join(compiled, "forecastV4Adapter.test.js")], { cwd: root, stdio: "inherit" });
if (tests.error) throw tests.error;
if (tests.status !== 0) process.exit(tests.status ?? 1);
const { createElement } = require(join(root, "node_modules/react"));
const { renderToStaticMarkup } = require(join(root, "node_modules/react-dom/server"));
const { ForecastV4Demo } = require(join(compiled, "ForecastV4Demo.js"));
mkdirSync(out, { recursive: true });
const preview = join(out, "forecast-v4-demo.html");
writeFileSync(preview, '<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forecast V4 Historical/Synthetic Demo</title><body>' + renderToStaticMarkup(createElement(ForecastV4Demo)) + '</body></html>');
console.log(`Standalone demo preview: ${preview}`);
