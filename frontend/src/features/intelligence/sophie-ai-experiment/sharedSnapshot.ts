import fixture from "../../../data/demo.json";
import { addDays, total } from "../../../lib/demo";
import { forecastFromSales, type SaleLine } from "../../../lib/pos";
import type { Snapshot } from "./mockData";

export type SharedHorizon = 7 | 14;
export type WorkspaceInput = Pick<typeof fixture, "ingredients" | "batches" | "menu"> & {
  orders?: { status: string }[];
  sales?: SaleLine[];
};

export function selectWorkspaceForecast(sales: SaleLine[]) {
  const pos = forecastFromSales(sales);
  return pos ? { kind: "pos" as const, ...pos } : { kind: "sample" as const, ...fixture.forecast };
}

// Read-only adapter of the original workspace fixtures/state; no new forecast model.
export function buildWorkspaceSnapshot(state: WorkspaceInput, horizon: SharedHorizon, forecast = selectWorkspaceForecast(state.sales ?? [])): Snapshot {
  const byIngredient = new Map(state.ingredients.map(item => [item.id, item]));
  const forecastMenuIds = new Set(forecast.items.map(item => item.menuId));
  const missingMenus = forecast.kind === "pos" ? state.menu.filter(item => !forecastMenuIds.has(item.id)) : [];
  const notes: NonNullable<Snapshot["notes"]> = [];
  if (state.orders?.some(order => order.status === "Approved")) {
    notes.push(["Some demo replenishments are not received. They are excluded from shortages because receipt dates are unconfirmed."]);
  }
  if (missingMenus.length) {
    notes.push(["The POS forecast does not cover {1} workspace menu item(s).", missingMenus.length]);
  }
  return {
    asOf: fixture.asOf,
    horizonDays: horizon,
    demandWindow: "horizon",
    notes,
    ...(missingMenus.length > 0 ? { incompleteForecastCoverage: true } : {}),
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
    forecast: forecast.items.map(item => ({ menuId: item.menuId, plates: total(item.projected.slice(0, horizon / 7)) })),
  };
}

export function forecastWindow(horizon: SharedHorizon, forecast: Pick<typeof fixture.forecast, "dates"> = fixture.forecast) {
  return { from: addDays(forecast.dates[5], 1), to: forecast.dates[5 + horizon / 7] };
}
