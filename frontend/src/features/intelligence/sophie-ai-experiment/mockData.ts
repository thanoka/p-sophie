import type { TranslationMessage } from "../../../lib/translation";

export type Ingredient = { id: string; name: string; unit: string; leadDays: number; reviewDays: number; safetyDays: number; packSize: number; minimumPacks: number; purchaseLabel?: string };
export type Batch = { id: string; ingredientId: string; quantity: number; expiry: string };
export type Menu = { id: string; name: string; complete: boolean; recipe: { ingredientId: string; quantity: number; unit: string }[] };
export type Snapshot = { asOf: string; horizonDays: number; demandWindow?: "horizon" | "cover"; notes?: TranslationMessage[]; incompleteForecastCoverage?: boolean; ingredients: Ingredient[]; batches: Batch[]; menu: Menu[]; forecast: { menuId: string; plates: number }[] };

// Independent scenario: never reads or writes DemoProvider, inventory, orders, or model files.
export const mockData: Snapshot = {
  asOf: "2026-11-22", horizonDays: 7,
  ingredients: [
    { id: "salmon", name: "Salmon Fillet", unit: "kg", leadDays: 4, reviewDays: 2, safetyDays: 1, packSize: 1, minimumPacks: 2 },
    { id: "potato", name: "Potatoes", unit: "kg", leadDays: 4, reviewDays: 2, safetyDays: 1, packSize: 2, minimumPacks: 1 },
    { id: "veg", name: "Mixed vegetables", unit: "kg", leadDays: 4, reviewDays: 2, safetyDays: 1, packSize: 1, minimumPacks: 1 },
    { id: "butter", name: "Butter", unit: "kg", leadDays: 4, reviewDays: 2, safetyDays: 1, packSize: 0.5, minimumPacks: 1 },
  ],
  batches: [
    { id: "SAL-01", ingredientId: "salmon", quantity: 1, expiry: "2026-11-25" },
    { id: "POT-01", ingredientId: "potato", quantity: 6, expiry: "2026-12-05" },
    { id: "VEG-01", ingredientId: "veg", quantity: 3, expiry: "2026-11-23" },
    { id: "VEG-02", ingredientId: "veg", quantity: 5, expiry: "2026-11-28" },
    { id: "BUT-01", ingredientId: "butter", quantity: 0.5, expiry: "2026-12-02" },
    { id: "SAL-EXPIRED", ingredientId: "salmon", quantity: 9, expiry: "2026-11-21" },
  ],
  menu: [
    { id: "salmon-plate", name: "Salmon and potatoes", complete: true, recipe: [{ ingredientId: "salmon", quantity: 0.25, unit: "kg" }, { ingredientId: "potato", quantity: 0.15, unit: "kg" }, { ingredientId: "butter", quantity: 0.02, unit: "kg" }] },
    { id: "grilled-veg", name: "Grilled vegetables", complete: true, recipe: [{ ingredientId: "veg", quantity: 0.2, unit: "kg" }, { ingredientId: "butter", quantity: 0.01, unit: "kg" }] },
    { id: "potato-side", name: "Butter-roasted potatoes", complete: true, recipe: [{ ingredientId: "potato", quantity: 0.2, unit: "kg" }, { ingredientId: "butter", quantity: 0.01, unit: "kg" }] },
  ],
  forecast: [{ menuId: "salmon-plate", plates: 12 }, { menuId: "grilled-veg", plates: 10 }, { menuId: "potato-side", plates: 5 }],
};

export type MockScenario = "salmon-example" | "normal" | "no-butter";

export function getMockScenario(scenario: MockScenario): Snapshot {
  if (scenario === "normal") return mockData;
  const example: Snapshot = {
    ...mockData,
    ingredients: mockData.ingredients.map(item => item.id === "salmon" ? { ...item, name: "Salmon Fillet" } : item),
    batches: mockData.batches.map(batch => ({ ...batch, quantity: batch.id === "SAL-01" ? 6.5 : batch.id === "BUT-01" ? 1 : batch.id === "POT-01" ? 12 : batch.quantity })),
    forecast: mockData.forecast.map(item => item.menuId === "salmon-plate" ? { ...item, plates: 32 } : item),
  };
  return scenario === "no-butter" ? { ...example, batches: example.batches.filter(batch => batch.ingredientId !== "butter") } : example;
}
