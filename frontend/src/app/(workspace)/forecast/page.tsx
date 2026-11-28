import type { Metadata } from "next";
import { DailyForecast } from "@/features/daily-forecast";

export const metadata: Metadata = { title: "Demand Forecast | StockSophie" };

export default function ForecastPage() {
  return <DailyForecast />;
}
