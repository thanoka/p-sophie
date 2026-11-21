import type { Metadata } from "next";
import { PromotionCalendar } from "@/features/promotion-calendar";

export const metadata: Metadata = { title: "Promotion Calendar | StockSophie" };

export default function PromotionCalendarPage() {
  return <PromotionCalendar />;
}
