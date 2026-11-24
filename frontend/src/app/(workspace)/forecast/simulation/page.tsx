import { redirect } from "next/navigation";
// Keep existing Messenger/bookmark links; there is one Forecast interface.
export default function SimulationPage() { redirect("/forecast/?source=simulation"); }
