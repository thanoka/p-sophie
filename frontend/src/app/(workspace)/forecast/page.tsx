import type { Metadata } from "next";
import { Forecast } from "@/features/forecast";
import { ForecastSourceView } from "@/features/sophie-ai-experiment/ForecastSourceView";
import { DailyForecast } from "@/features/daily-forecast";

export const metadata: Metadata = { title: "Demand Forecast | StockSophie" };

export default async function ForecastPage({ searchParams }: { searchParams: Promise<{ source?: string | string[] }> }) {
  const { source } = await searchParams;
  if (source !== "workspace" && source !== "simulation") return <DailyForecast />;
  return <ForecastSourceView initialSource={source === "workspace" ? "workspace" : "simulation"}><Forecast /></ForecastSourceView>;
}
