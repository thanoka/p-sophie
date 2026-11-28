import type { Metadata } from "next";
import { MLSupplementExport } from "@/features/sophie-ai-experiment/MLSupplementExport";
import { ForecastPreparation } from "@/features/forecast-preparation";

export const metadata: Metadata = { title: "Forecast Data Preparation | StockSophie" };

export default function ForecastPreparationPage() {
  return <><MLSupplementExport/><ForecastPreparation /></>;
}
