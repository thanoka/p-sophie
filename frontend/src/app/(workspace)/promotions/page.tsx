import type { Metadata } from "next";
import { Promotions } from "@/features/sales/promotions";

export const metadata: Metadata = { title: "Promotions | StockSophie" };

export default function PromotionsPage() {
  return <Promotions />;
}
