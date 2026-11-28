import { createSuggestAdviceFixture } from "./suggestAdviceFixtures";
import { analyzeForecastV4 } from "./suggestAdviceEngine";
import { adaptAdviceForMessenger, type AdviceLocale } from "./adviceMessengerAdapter";
export type AdviceDemoScenario = "complete" | "unknown_po" | "missing_bom" | "unit_mismatch";
export function loadMessengerAdviceDemo(scenario: AdviceDemoScenario, locale: AdviceLocale) {
  const input = createSuggestAdviceFixture();
  input.analysisId = `messenger-demo-${scenario}`;
  input.inventory.snapshotId = `fixture-snapshot-${scenario}`;
  if (scenario === "unknown_po") input.pendingPurchaseOrders = {};
  else if (scenario === "missing_bom") input.completeBomMenuSkuIds = [];
  else if (scenario === "unit_mismatch") input.bom = input.bom.map((row, i) => i === 0 ? { ...row, unit: "g" } : row);
  else if (scenario !== "complete") throw new Error("Unknown Messenger demo scenario");
  return adaptAdviceForMessenger(analyzeForecastV4(input), locale);
}
