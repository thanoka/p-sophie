import { SalesProvider } from "@/features/sales/sales-provider";
import type { Metadata } from "next";
import { PromotionCalendar } from "@/features/sales/promotion-calendar";

export const metadata: Metadata = { title: "Promotion Calendar | StockSophie" };

export default function PromotionCalendarPage() {
  return <SalesProvider><PromotionCalendar /></SalesProvider>;
}
