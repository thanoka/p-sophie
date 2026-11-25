import type { SimulationResult } from "../sophie-ai-experiment/referenceSimulation";

/** Keep source quantities and unknowns intact; never join the sample workspace by name. */
export function forecastPurchaseRows(result: SimulationResult | null) {
  if (!result?.advice || result.advice.forecastRunId !== result.forecast.run.runId || result.advice.asOfDate !== result.forecast.run.dataAsOfDate) return [];
  return result.advice.ingredients.map(item => ({
    ...item,
    orderQuantity: result.advice!.completeDemand && item.demand.status === "exact" && item.pendingPurchaseOrder.status === "known" && item.reorder.status === "calculated" ? item.reorder.quantityBase : null,
  }));
}
