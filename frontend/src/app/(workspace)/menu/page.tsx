import type { Metadata } from "next";
import { MenuMargins } from "@/features/menu";

export const metadata: Metadata = { title: "Menu & Margins | StockSophie" };

export default function MenuPage() {
  return <MenuMargins />;
}
