import type { Metadata } from "next";
import { ForecastPreparation } from "@/features/intelligence/forecast-preparation";

export const metadata: Metadata = { title: "Forecast Data Preparation | StockSophie" };

export default function ForecastPreparationPage() {
  return <ForecastPreparation />;
}
