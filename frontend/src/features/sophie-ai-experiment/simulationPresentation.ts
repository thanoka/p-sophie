import type { ForecastV4Run } from "./forecastV4Contract";
import type { AdviceLocale } from "./adviceMessengerAdapter";

/** Display only. Raw forecasts, advice and stored snapshots are never rounded. */
export function formatSimulationQuantity(value: number | null, locale: AdviceLocale = "en") {
  return value === null || !Number.isFinite(value) ? locale === "th" ? "ยังไม่ทราบ" : "Unknown" : new Intl.NumberFormat(locale === "th" ? "th-TH" : "en-US", { maximumFractionDigits: 2 }).format(value);
}

/** A view projection only; menu selection never narrows the Advice Engine scope. */
function buildSimulationForecastView(forecast: ForecastV4Run, selectedMenu: string) {
  const menus = [...new Set(forecast.forecasts.map(row => row.menuSkuId))].sort();
  const rows = forecast.forecasts.filter(row => selectedMenu === "all" || row.menuSkuId === selectedMenu);
  const weekly = new Map<string, number>();
  const menuTotals = new Map<string, number>();
  for (const row of rows) {
    weekly.set(row.weekStart, (weekly.get(row.weekStart) ?? 0) + row.forecastQuantity);
    menuTotals.set(row.menuSkuId, (menuTotals.get(row.menuSkuId) ?? 0) + row.forecastQuantity);
  }
  return { menus, rows, total: rows.reduce((sum, row) => sum + row.forecastQuantity, 0), points: [...weekly].sort(([a], [b]) => a.localeCompare(b)).map(([date, main]) => ({ date, main })), ranking: [...menuTotals].map(([menuSkuId, quantity]) => ({ menuSkuId, quantity })).sort((a, b) => b.quantity - a.quantity) };
}

const views = new WeakMap<ForecastV4Run, Map<string, ReturnType<typeof buildSimulationForecastView>>>();
/** Reuse display aggregations for the same validated run across page/Messenger. */
export function simulationForecastView(forecast: ForecastV4Run, selectedMenu = "all") {
  let selections = views.get(forecast);
  if (!selections) { selections = new Map(); views.set(forecast, selections); }
  let view = selections.get(selectedMenu);
  if (!view) { view = buildSimulationForecastView(forecast, selectedMenu); selections.set(selectedMenu, view); }
  return view;
}
