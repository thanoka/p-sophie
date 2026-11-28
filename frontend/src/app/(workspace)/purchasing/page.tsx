import type { Metadata } from "next";
import { Purchasing } from "@/features/operations/purchasing/purchasing";

export const metadata: Metadata = { title: "Orders & Suppliers | StockSophie" };
export default function PurchasingPage() { return <Purchasing />; }
