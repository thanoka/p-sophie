export type DailyPrediction = { date: string; menuSkuId: string; quantity: number };
export type DailyIngredient = { id: string; name: string; unit: string; demand: number | null; stock: number | null; shortage: number | null; supplier: string | null; unitCost: number | null };
export type DailyForecastResult = {
  schemaVersion: "daily-1"; source: "database"; status: "ready"; runId: string; generatedAt: string;
  modelType: string; asOfDate: string; from: string; to: string; horizonDays: number; menuCount: number;
  trainingRows: number; trainingThrough: string; sourceSHA256: string;
  audit: { rowsRead: number; rowsIncluded: number; futureRowsExcluded: number; firstSalesDate: string; lastSalesDate: string };
  validation: { from: string; through: string; rows: number; mae: number; wape: number | null; seasonalBaselineMae: number | null; modelMaeOnBaselineRows: number | null };
  predictions: DailyPrediction[]; warnings: string[]; ingredients: DailyIngredient[];
};
