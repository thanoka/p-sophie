const { spawnSync } = require("node:child_process");
const { resolve, join } = require("node:path");
const root = resolve(__dirname, "../../../..");
const out = join(root, "node_modules/.cache/advice-history-phase4");
const compile = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"),
  "src/features/sophie-ai-experiment/adviceHistoryRepository.test.tsx", "--outDir", out, "--rootDir", "src",
  "--module", "commonjs", "--moduleResolution", "node", "--target", "ES2022", "--jsx", "react-jsx", "--esModuleInterop", "--strict", "--skipLibCheck", "--noEmitOnError"], { cwd: root, stdio: "inherit" });
if (compile.error) throw compile.error;
if (compile.status !== 0) process.exit(compile.status ?? 1);
const result = spawnSync(process.execPath, ["--test", join(out, "features/sophie-ai-experiment/adviceHistoryRepository.test.js")], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
if (result.status === 0) {
  const { writeFileSync } = require("node:fs");
  const { loadMessengerAdviceDemo } = require(join(out, "features/sophie-ai-experiment/adviceMessengerDemo.js"));
  const { createAdviceHistoryRepository } = require(join(out, "features/sophie-ai-experiment/adviceHistoryRepository.js"));
  const snapshot = loadMessengerAdviceDemo("complete", "en");
  const repo = createAdviceHistoryRepository("demo");
  const id = snapshot.cards[0].adviceId;
  repo.create(snapshot, id, "2026-11-23T10:00:00+07:00");
  repo.transition(id, "rejected", "2026-11-23T10:01:00+07:00", "Synthetic example: review supplier timing");
  const example = join(out, "demo-history-example.json");
  writeFileSync(example, JSON.stringify(repo.list()[0], null, 2) + "\n");
  console.log(`Synthetic full History JSON: ${example}`);
}
process.exit(result.status ?? 1);
