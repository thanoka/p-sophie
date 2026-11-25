import { SalesProvider } from "@/features/sales/sales-provider";
import type { Metadata } from "next";
import { MenuMargins } from "@/features/sales/menu";

export const metadata: Metadata = { title: "Menu & Margins | StockSophie" };

export default function MenuPage() {
  return <SalesProvider><MenuMargins /></SalesProvider>;
}
