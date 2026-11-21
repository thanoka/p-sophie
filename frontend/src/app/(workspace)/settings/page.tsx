import type { Metadata } from "next";
import { Settings } from "@/features/settings";

export const metadata: Metadata = { title: "Settings | StockSophie" };

export default function SettingsPage() {
  return <Settings />;
}
