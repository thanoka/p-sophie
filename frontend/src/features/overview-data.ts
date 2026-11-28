import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/demo";

export type DashboardPeriod = 7 | 30 | 90;

export type DashboardSales = {
  history: { date: string; sales: number; units: number }[];
  menuUnits: { menuId: string | null; units: number }[];
};

export async function readDashboardSales(client: SupabaseClient, days: DashboardPeriod, today: string, signal: AbortSignal) {
  const { data, error } = await client.rpc("sales_dashboard", { period_days: days, through_date: today }).abortSignal(signal);
  if (error) throw error;
  const result = data as DashboardSales | null;
  if (!result || !Array.isArray(result.history) || result.history.length !== days * 2 || !Array.isArray(result.menuUnits) ||
    result.history.some((day, index) => day.date !== addDays(today, index + 1 - days * 2) ||
      !Number.isFinite(day.sales) || !Number.isFinite(day.units)) ||
    result.menuUnits.some(item => (item.menuId !== null && typeof item.menuId !== "string") || !Number.isFinite(item.units))) {
    throw new Error("Supabase returned incomplete dashboard sales.");
  }
  return result;
}
