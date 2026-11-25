import type { Metadata } from "next";
import { LiveOperations } from "@/features/operations/live-operations";

export const metadata: Metadata = { title: "Historical Operations | StockSophie" };

export default function OperationsHistoryPage() { return <LiveOperations historical />; }
