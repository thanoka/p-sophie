import fixture from "../../data/demo.json";
import type { Snapshot } from "./mockData";

export type SharedHorizon = 7 | 14;
export type WorkspaceInput = Pick<typeof fixture, "ingredients" | "batches" | "menu"> & { orders?: { status: string }[] };

// Read-only adapter of the original workspace fixtures/state; no new forecast model.
export function buildWorkspaceSnapshot(state: WorkspaceInput, horizon: SharedHorizon): Snapshot {
  const byIngredient = new Map(state.ingredients.map(item => [item.id, item]));
  return {
    asOf: fixture.asOf,
    horizonDays: horizon,
    demandWindow: "horizon",
    notes: state.orders?.some(order => order.status === "Approved")
      ? ["Some demo replenishments are not received. They are excluded from shortages because receipt dates are unconfirmed."] : [],
    ingredients: state.ingredients.map(item => ({
      id: item.id, name: item.name, unit: item.unit, leadDays: item.leadDays,
      reviewDays: 0, safetyDays: 0,
      // Original restockQuantity rounds up base units, with minimumOrder in base units.
      // Supplier pack sizes are not available; do not present this as real packs.
      packSize: 1, minimumPacks: Math.ceil(item.minimumOrder), purchaseLabel: "base units",
    })),
    batches: state.batches.map(batch => ({ ...batch })),
    menu: state.menu.map(item => ({
      id: item.id, name: item.name, complete: item.recipe.length > 0,
      recipe: item.recipe.map(line => ({ ...line, unit: byIngredient.get(line.ingredientId)?.unit ?? "UNKNOWN" })),
    })),
    // Include missing/deleted menu mappings, so the engine blocks incomplete demand.
    forecast: fixture.forecast.items.map(item => ({ menuId: item.menuId, plates: item.projected.slice(0, horizon / 7).reduce((sum, value) => sum + value, 0) })),
  };
}

export function forecastWindow(horizon: SharedHorizon) {
  return { from: new Date(Date.parse(fixture.asOf) + 86400000).toISOString().slice(0, 10), to: fixture.forecast.dates[5 + horizon / 7] };
}
