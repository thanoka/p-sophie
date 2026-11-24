import assert from "node:assert/strict";
import { analyzeSnapshot } from "./adviceEngine";
import { getMockScenario, mockData, type Snapshot } from "./mockData";

const clone = (): Snapshot => JSON.parse(JSON.stringify(mockData));
const normal = analyzeSnapshot(clone());
assert.equal(normal.stock.find(item => item.id === "salmon")!.available, 1, "expired salmon cannot count as usable");
assert.equal(normal.excludedBatches, 1);
assert.equal(normal.shortages[0].shortage, 2);
assert.equal(normal.shortages[0].packs, 2);
assert.equal(normal.menuPlan.find(item => item.id === "grilled-veg")!.plates, 10);
assert.equal(normal.menuPlan.find(item => item.id === "potato-side")!.plates, 1, "shared butter must not be allocated twice");
for (const stock of normal.stock) {
  const consumed = normal.menuPlan.flatMap(item => item.lines).filter(line => line.ingredientId === stock.id).reduce((sum, line) => sum + line.used, 0);
  assert.ok(consumed <= Math.max(0, stock.available - stock.demand) + 1e-8, "extra production must respect forecast reservation");
  assert.ok(normal.remaining[stock.id] >= 0);
}

const noButter = clone();
noButter.batches = noButter.batches.filter(batch => batch.ingredientId !== "butter");
assert.ok(analyzeSnapshot(noButter).menuPlan.every(menu => menu.plates === 0 && menu.standalone === 0), "every BOM component constrains production");

const mismatch = clone();
mismatch.menu[0].recipe[0].unit = "g";
const blocked = analyzeSnapshot(mismatch);
assert.equal(blocked.completeDemand, false);
assert.ok(blocked.stock.every(item => item.packs === 0), "partial demand must not create purchase advice");
assert.ok(blocked.menuPlan.every(item => item.plates === 0));

const duplicate = clone();
duplicate.menu[1].recipe.push({ ingredientId: "butter", quantity: 0.01, unit: "kg" });
const doubleButter = analyzeSnapshot(duplicate);
assert.equal(doubleButter.menuPlan.find(item => item.id === "grilled-veg")!.standalone, 25, "duplicate BOM lines must be summed");

const unknown = clone();
unknown.menu[1].recipe.push({ ingredientId: "missing", quantity: 1, unit: "kg" });
assert.equal(analyzeSnapshot(unknown).completeDemand, false);
const emptyBom = clone();
emptyBom.menu[1].recipe = [];
assert.equal(analyzeSnapshot(emptyBom).completeDemand, false);
const incomplete = clone();
incomplete.menu[1].complete = false;
assert.equal(analyzeSnapshot(incomplete).completeDemand, false);

const moq = clone();
moq.ingredients[0].minimumPacks = 5;
assert.equal(analyzeSnapshot(moq).shortages[0].packs, 5);
const policy = clone();
policy.ingredients[0].leadDays = 90;
assert.equal(analyzeSnapshot(policy).stock[0].packs, 0, "do not extrapolate missing forecast days silently");
const invalid = clone();
invalid.batches[0].quantity = -1;
assert.throws(() => analyzeSnapshot(invalid), /Invalid batch/);
const duplicatedBatch = clone();
duplicatedBatch.batches.push({ ...duplicatedBatch.batches[0] });
assert.throws(() => analyzeSnapshot(duplicatedBatch), /Duplicate batch/);
const baseline = JSON.stringify(mockData);
analyzeSnapshot(mockData);
assert.equal(JSON.stringify(mockData), baseline, "analysis must not mutate its inputs");
const salmonExample = analyzeSnapshot(getMockScenario("salmon-example"));
const salmon = salmonExample.stock.find(item => item.id === "salmon")!;
assert.equal(salmon.available, 6.5);
assert.equal(salmon.need, 8);
assert.equal(salmon.shortage, 1.5);
assert.equal(salmon.orderQuantity, 2, "pack-rounded purchase quantity differs from shortage");
assert.equal(salmonExample.usableBatches.filter(batch => batch.ingredientId === "salmon").reduce((sum, batch) => sum + batch.quantity, 0), salmon.available);
assert.ok(analyzeSnapshot(getMockScenario("no-butter")).menuPlan.every(menu => menu.plates === 0));
assert.equal(JSON.stringify(mockData), baseline, "scenario construction must not mutate original fixture");
console.log("PASS: expiry, shortage, MOQ, shared BOM, missing/invalid BOM, forecast reservation, invalid batches, immutability");
