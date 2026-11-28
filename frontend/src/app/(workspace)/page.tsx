import { Overview } from "@/features/overview";
import { SalesProvider } from "@/features/sales/sales-provider";

export default function HomePage() {
  return <SalesProvider><Overview /></SalesProvider>;
}
