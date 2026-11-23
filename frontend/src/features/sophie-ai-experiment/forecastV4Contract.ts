export type ForecastRunId = string;
export type ModelVersion = string;
export type MenuSkuId = string;
export type WorkspaceMenuId = string;
export type ForecastStatus = "ready" | "historical_synthetic_demo" | "invalid";
export type ForecastSourceType = "model" | "demo";
export type ForecastHorizonWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type ForecastUnit = "units";

export interface ForecastRunMetadata {
  runId: ForecastRunId;
  modelVersion: ModelVersion;
  targetTransform: "log1p";
  forecastMethod: "recursive";
  sourceType: ForecastSourceType;
  status: ForecastStatus;
  dataAsOfDate: string;
  lastObservedWeek: string;
  firstForecastWeek: string;
  forecastEndDate: string;
  horizonWeeks: ForecastHorizonWeek;
  fixtureLabel: "historical-synthetic-demo" | null;
  sourceFile: "forecast_future_weekly.csv";
};

export interface ForecastWeeklyPoint {
  menuSkuId: MenuSkuId;
  workspaceMenuId: WorkspaceMenuId | null;
  weekStart: string;
  weekEnd: string;
  horizonWeek: ForecastHorizonWeek;
  forecastQuantity: number;
  unit: ForecastUnit;
};

export interface ForecastV4Run {
  run: ForecastRunMetadata;
  forecasts: ForecastWeeklyPoint[];
};

export type InventorySnapshotIdentity = {
  asOfDate: string;
  sourceType: ForecastSourceType;
  inventorySnapshotId?: string;
};

export function validateForecastInventoryAsOf(
  forecast: ForecastV4Run,
  inventory: InventorySnapshotIdentity,
): void {
  if (forecast.run.status === "invalid") throw new Error("Invalid forecast cannot be combined with inventory.");
  for (const date of [forecast.run.dataAsOfDate, inventory.asOfDate]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date) throw new Error("Invalid as-of date.");
  }
  if (forecast.run.dataAsOfDate !== inventory.asOfDate) {
    throw new Error(
      `Forecast as-of date ${forecast.run.dataAsOfDate} does not match inventory snapshot ${inventory.asOfDate}. ` +
      "Refusing to combine incompatible forecast and inventory snapshots.",
    );
  }
  if (forecast.run.sourceType !== inventory.sourceType ||
      (forecast.run.status === "historical_synthetic_demo" && inventory.sourceType !== "demo")) {
    throw new Error("Demo forecasts may only be combined with demo inventory snapshots.");
  }
}
