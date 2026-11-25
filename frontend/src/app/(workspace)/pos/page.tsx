import { SalesProvider } from "@/features/sales/sales-provider";
import type { Metadata } from "next";
import { PointOfSale } from "@/features/sales/point-of-sale";

export const metadata: Metadata = { title: "POS Sales | StockSophie" };

export default function PosPage() {
  return <SalesProvider><PointOfSale /></SalesProvider>;
}
