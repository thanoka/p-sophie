import { csvRows } from "./forecastV4Csv";
import type { ForecastHorizonWeek, ForecastUnit, ForecastV4Run, ForecastWeeklyPoint } from "./forecastV4Contract";

export type ForecastSkuMapping = Readonly<Record<string, string>>;
// CSV has no unit column: callers must supply a verified menu catalog for this run.
export type ForecastSkuCatalog = Readonly<Record<string, { unit: ForecastUnit }>>;
export interface ForecastAdapterOptions {
  runId: string;
  modelVersion: string;
  dataAsOfDate: string;
  lastObservedWeek: string;
  firstForecastWeek: string;
  forecastEndDate: string;
  skuCatalog: ForecastSkuCatalog;
  skuMapping?: ForecastSkuMapping;
  sourceType: "model" | "demo";
  fixtureLabel?: "historical-synthetic-demo";
}

export const FORECAST_COLUMNS = ["week_start", "menu_id", "horizon_wk", "forecast_qty"] as const;

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function addDays(date: string, days: number) {
  if (!isIsoDate(date)) throw new Error("Invalid YYYY-MM-DD date.");
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function validateForecastSkuMenuId(menuSkuId: string, mapping?: ForecastSkuMapping) {
  // Both SKU-A-* and SKU-M-* are present in the source menu sheet.
  if (!/^SKU-[AM]-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(menuSkuId)) throw new Error(`Invalid menu SKU ID '${menuSkuId}'.`);
  if (mapping && (!Object.hasOwn(mapping, menuSkuId) || typeof mapping[menuSkuId] !== "string" || !mapping[menuSkuId].trim())) {
    throw new Error(`Missing workspace SKU mapping for '${menuSkuId}'.`);
  }
}

export function validateForecastRow(
  row: { menuSkuId: string; weekStart: string; weekEnd: string; horizonWeek: number; forecastQuantity: number },
  mapping?: ForecastSkuMapping,
) {
  validateForecastSkuMenuId(row.menuSkuId, mapping);
  if (!isIsoDate(row.weekStart) || !isIsoDate(row.weekEnd) || row.weekEnd !== addDays(row.weekStart, 6)) {
    throw new Error("Week start and week end must be valid YYYY-MM-DD 7-day periods.");
  }
  if (new Date(`${row.weekStart}T00:00:00Z`).getUTCDay() !== 1) throw new Error("Week start must be Monday.");
  if (!Number.isInteger(row.horizonWeek) || row.horizonWeek < 1 || row.horizonWeek > 8) {
    throw new Error("Forecast horizon must be an integer from 1 through 8 weeks.");
  }
  if (!Number.isFinite(row.forecastQuantity) || row.forecastQuantity < 0) throw new Error("Forecast quantity must be a finite nonnegative number.");
}

function numericCell(value: string) {
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) throw new Error("Missing or invalid numeric data.");
  return Number(text);
}

export function adaptForecastFutureWeeklyCsv(input: string, options: ForecastAdapterOptions): ForecastV4Run {
  const [header, ...rows] = csvRows(input);
  const columns = header?.map(value => value.trim().toLowerCase()) ?? [];
  if (FORECAST_COLUMNS.some(column => !columns.includes(column)) || new Set(columns).size !== columns.length || columns.includes("")) {
    throw new Error(`Forecast CSV headers must include unique columns: ${FORECAST_COLUMNS.join(", ")}.`);
  }
  if (!rows.length) throw new Error("Forecast CSV has no data rows.");
  if (![options.dataAsOfDate, options.lastObservedWeek, options.firstForecastWeek, options.forecastEndDate].every(isIsoDate)) {
    throw new Error("Forecast metadata dates must use valid YYYY-MM-DD values.");
  }
  if (!options.runId?.trim() || !options.modelVersion?.trim()) throw new Error("Run ID and model version are required.");
  if (!["demo", "model"].includes(options.sourceType) ||
      (options.fixtureLabel !== undefined && (options.fixtureLabel !== "historical-synthetic-demo" || options.sourceType !== "demo"))) {
    throw new Error("Invalid source type or demo label.");
  }
  if (!options.skuCatalog || !Object.keys(options.skuCatalog).length) throw new Error("A verified SKU catalog is required.");
  const horizon = (Date.parse(options.forecastEndDate) - Date.parse(options.firstForecastWeek) + 86400000) / (7 * 86400000);
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 8) throw new Error("Declared forecast horizon must be 1 through 8 complete weeks.");
  if (new Date(options.lastObservedWeek).getUTCDay() !== 1 || options.dataAsOfDate !== addDays(options.lastObservedWeek, 6) ||
      options.firstForecastWeek !== addDays(options.dataAsOfDate, 1)) {
    throw new Error("Metadata must follow last observed Monday, as-of Sunday, first forecast Monday.");
  }
  if (options.skuMapping) {
    const targets = Object.values(options.skuMapping);
    if (targets.some(value => typeof value !== "string" || !value.trim()) || new Set(targets).size !== targets.length) {
      throw new Error("Workspace SKU mapping must have nonempty unique target IDs.");
    }
    for (const sku of Object.keys(options.skuMapping)) {
      if (!Object.hasOwn(options.skuCatalog, sku)) throw new Error(`Unknown mapped SKU '${sku}'.`);
    }
  }
  const indices = Object.fromEntries(FORECAST_COLUMNS.map(column => [column, columns.indexOf(column)])) as Record<typeof FORECAST_COLUMNS[number], number>;
  const issues: string[] = [];
  const forecasts: ForecastWeeklyPoint[] = [];
  const seen = new Set<string>();
  rows.forEach((cells, index) => {
    try {
      if (cells.length !== columns.length) throw new Error("The forecast column count does not match the header.");
      const menuSkuId = cells[indices.menu_id].trim();
      const weekStart = cells[indices.week_start].trim();
      const horizonWeek = numericCell(cells[indices.horizon_wk]);
      const forecastQuantity = numericCell(cells[indices.forecast_qty]);
      const weekEnd = addDays(weekStart, 6);
      validateForecastRow({ menuSkuId, weekStart, weekEnd, horizonWeek, forecastQuantity }, options.skuMapping);
      if (!Object.hasOwn(options.skuCatalog, menuSkuId)) throw new Error(`Unknown menu SKU '${menuSkuId}'.`);
      const unit = options.skuCatalog[menuSkuId].unit;
      if (unit !== "units" || (columns.includes("unit") && cells[columns.indexOf("unit")].trim() !== unit)) {
        throw new Error("Missing or incompatible menu quantity unit.");
      }
      if (horizonWeek > horizon || weekStart !== addDays(options.firstForecastWeek, (horizonWeek - 1) * 7)) {
        throw new Error("Forecast week does not match its horizon and declared date range.");
      }
      const key = `${menuSkuId}:${weekStart}`;
      if (seen.has(key)) throw new Error("Duplicate forecast row for SKU/week.");
      seen.add(key);
      forecasts.push({ menuSkuId, workspaceMenuId: options.skuMapping?.[menuSkuId] ?? null, weekStart, weekEnd,
        horizonWeek: horizonWeek as ForecastHorizonWeek, forecastQuantity, unit });
    } catch (error) {
      issues.push(`row ${index + 2}: ${error instanceof Error ? error.message : "Invalid forecast row."}`);
    }
  });
  // Never silently accept partial SKU/week coverage. Seasonal menus need an agreed schedule in Phase 2.
  for (const sku of Object.keys(options.skuCatalog)) {
    for (let week = 1; week <= horizon; week++) {
      if (!seen.has(`${sku}:${addDays(options.firstForecastWeek, (week - 1) * 7)}`)) issues.push(`Missing forecast for ${sku}, horizon ${week}.`);
    }
  }
  if (issues.length) throw new Error(`Forecast validation failed: ${issues.join("; ")}`);
  return {
    run: { runId: options.runId, modelVersion: options.modelVersion, targetTransform: "log1p", forecastMethod: "recursive",
      sourceType: options.sourceType, status: options.sourceType === "demo" ? "historical_synthetic_demo" : "ready",
      dataAsOfDate: options.dataAsOfDate, lastObservedWeek: options.lastObservedWeek, firstForecastWeek: options.firstForecastWeek,
      forecastEndDate: options.forecastEndDate, horizonWeeks: horizon as ForecastHorizonWeek,
      fixtureLabel: options.sourceType === "demo" ? "historical-synthetic-demo" : null, sourceFile: "forecast_future_weekly.csv" },
    forecasts: forecasts.sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.menuSkuId.localeCompare(b.menuSkuId)),
  };
}
