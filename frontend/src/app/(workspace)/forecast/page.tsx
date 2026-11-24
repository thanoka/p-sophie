import type { Metadata } from "next";
import { Forecast } from "@/features/intelligence/forecast";

export const metadata: Metadata = { title: "Demand Forecast | StockSophie" };

export default function ForecastPage() {
  return <Forecast />;
}
