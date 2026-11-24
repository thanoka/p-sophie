import type { Metadata } from "next";
import { Forecast } from "@/features/forecast";
import { ForecastSourceView } from "@/features/sophie-ai-experiment/ForecastSourceView";

export const metadata: Metadata = { title: "Demand Forecast | StockSophie" };

export default async function ForecastPage({ searchParams }: { searchParams: Promise<{ source?: string | string[] }> }) {
  const { source } = await searchParams;
  return <ForecastSourceView initialSource={source === "simulation" ? "simulation" : "workspace"}><Forecast /></ForecastSourceView>;
}
