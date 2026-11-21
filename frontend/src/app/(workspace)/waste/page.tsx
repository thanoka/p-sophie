import type { Metadata } from "next";
import { WasteReport } from "@/features/waste-report";

export const metadata: Metadata = { title: "Waste Report | StockSophie" };

export default function WastePage() {
  return <WasteReport />;
}
