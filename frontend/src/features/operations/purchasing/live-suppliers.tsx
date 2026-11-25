"use client";
import { Empty, Modal, TableScroll } from "@/components/ui";
import { number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import type { LiveSupplier } from "./data";
export type SupplierDetailsData = {
  name: string; origin: "supabase" | "demo";
  supplies: (LiveSupplier["supplies"][number] & { unit?: string; minimumOrderUnit?: string })[];
};
/** Row-level popup reused by the single management table; no second supplier directory. */
export function SupplierDetails({ supplier, onClose }: { supplier: SupplierDetailsData; onClose: () => void }) {
  const { t } = useLanguage();
  return <Modal title={supplier.name} description={supplier.origin === "supabase" ? "Supabase · Read-only" : "DEMO · Browser-local"} onClose={onClose}>
    {supplier.supplies.length ? <SupplierIngredientTable supplies={supplier.supplies} /> : <Empty message={t("No supplier records are available.")} />}
  </Modal>;
}
export function SupplierIngredientTable({ supplies }: { supplies: SupplierDetailsData["supplies"] }) {
  const { t } = useLanguage();
  return <TableScroll label={t("Supplied ingredients")}><table>
    <thead><tr><th>{t("Ingredient")}</th><th>{t("Unit")}</th><th className="numeric">{t("Minimum order")}</th><th className="numeric">{t("Lead time (days)")}</th></tr></thead>
    <tbody>{supplies.map((item, index) => <tr key={index}>
      <td>{item.supply}</td><td>{item.unit ? t(item.unit) : "—"}</td><td className="numeric">{item.minimumOrder === null ? "—" : number(item.minimumOrder)}{item.minimumOrder !== null && item.minimumOrderUnit ? " " + t(item.minimumOrderUnit) : ""}</td>
      <td className="numeric">{item.leadTime === null ? "—" : number(item.leadTime)}</td>
    </tr>)}</tbody>
  </table></TableScroll>;
}
