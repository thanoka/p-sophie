import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyIngredientNeeds } from "./daily-ingredient-needs";

const predictions = [{ date: "2026-11-27", menuSkuId: "MENU-A", quantity: 10.5 }, { date: "2026-11-28", menuSkuId: "MENU-A", quantity: 2 }];
const bom = [{ Menu_SKU_ID: "MENU-A", Ingredient_SKU_ID: "I-A", Quantity: 0.2, UOM: "kg" }];
const masters = [{ SKU_ID: "I-A", SKU_Name: "Ingredient A", Base_Unit: "kg", Supplier_Name: "Database supplier", Cost_Per_Base_Unit: 4 }];
const stock = [{ Date: "2026-11-26", SKU_ID: "I-A", Closing_Stock: 1, Base_Unit: "kg" }];

test("daily purchasing uses forecast quantities, DB recipes, exact stock and supplier", () => {
  const result = dailyIngredientNeeds(predictions, bom, masters, stock, "2026-11-26");
  assert.equal(result.ingredients[0].demand, 2.5);
  assert.equal(result.ingredients[0].shortage, 1.5);
  assert.equal(result.ingredients[0].supplier, "Database supplier");
  assert.deepEqual(result.warnings, []);
});
test("stale stock, unit mismatches and missing recipes stay unavailable", () => {
  assert.equal(dailyIngredientNeeds(predictions, bom, masters, stock, "2026-11-25").ingredients[0].stock, null);
  assert.equal(dailyIngredientNeeds(predictions, [{ ...bom[0], UOM: "g" }], masters, stock, "2026-11-26").ingredients[0].demand, null);
  assert.equal(dailyIngredientNeeds([...predictions, { ...predictions[0], menuSkuId: "MISSING" }], bom, masters, stock, "2026-11-26").ingredients[0].shortage, null);
  assert.deepEqual(dailyIngredientNeeds(predictions, [], [], [], "2026-11-26").ingredients, []);
});
test("ambiguous stock or masters never double-count balances", () => {
  assert.equal(dailyIngredientNeeds(predictions, bom, masters, [...stock, ...stock], "2026-11-26").ingredients[0].stock, null);
  assert.equal(dailyIngredientNeeds(predictions, bom, [...masters, ...masters], stock, "2026-11-26").ingredients[0].demand, null);
});
