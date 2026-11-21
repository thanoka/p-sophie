import type { Metadata } from "next";
import { Inventory } from "@/features/inventory";

export const metadata: Metadata = { title: "Storage Room | StockSophie" };

export default function InventoryPage() {
  return <Inventory />;
}
