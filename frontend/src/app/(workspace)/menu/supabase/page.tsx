import { SalesProvider } from "@/features/sales/sales-provider";
import type { Metadata } from "next";
import { MenuMargins } from "@/features/sales/menu";

export const metadata: Metadata = { title: "Supabase Menu | StockSophie" };

export default function SupabaseMenuPage() {
  return <SalesProvider><MenuMargins /></SalesProvider>;
}
