import { SalesProvider } from "@/features/sales/sales-provider";
import type { Metadata } from "next";
import { Promotions } from "@/features/sales/promotions";

export const metadata: Metadata = { title: "Promotions | StockSophie" };

export default function PromotionsPage() {
  return <SalesProvider pos><Promotions /></SalesProvider>;
}
