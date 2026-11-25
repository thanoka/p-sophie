import type { Metadata } from "next";
import { LiveOperations } from "@/features/operations/live-operations";

export const metadata: Metadata = { title: "Operations in Supabase | StockSophie" };

export default function OperationsPage() {
  return <LiveOperations />;
}
