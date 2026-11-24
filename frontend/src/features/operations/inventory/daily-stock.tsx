"use client";

import { Download } from "lucide-react";
import { Badge, Panel, TableScroll } from "@/components/ui";
import { downloadCsv, number } from "@/lib/demo";
import type { StockSnapshot } from "./data";
import { useLanguage } from "@/lib/language";
import styles from "./daily-stock.module.css";

export function DailyStock({ snapshot }: { snapshot: StockSnapshot }) {
  const { t } = useLanguage();
  const { date, items } = snapshot;

  function exportClose() {
    downloadCsv("daily-stock-" + date + ".csv", [
      ["date", "ingredient_sku", "ingredient", "unit", "opening_stock", "stock_in", "usage", "waste_usage", "closing_stock"],
      ...items.map(item => [date, item.id, item.name, item.unit, item.opening, item.received, item.used, item.wasted, item.closing]),
    ]);
  }

  return <div id="daily-stock" className="inventory-table-view" role="region" aria-label={t("Daily stock")}>
    <Panel title="Daily stock balance"
      actions={<button type="button" className="button compact" onClick={exportClose}><Download size={16} aria-hidden="true" />{t("Download daily stock CSV")}</button>}>
      <TableScroll label={t("Daily stock by SKU")}>
        <table className={styles.table}>
          <thead><tr>
            <th>{t("Ingredient")}</th><th>{t("Unit")}</th>
            <th className="numeric">{t("Opening stock")}</th><th className="numeric">{t("Stock in")}</th>
            <th className="numeric">{t("POS usage")}</th><th className="numeric">{t("Waste usage")}</th><th className="numeric">{t("Closing stock")}</th>
          </tr></thead>
          <tbody>{items.map(item => <tr key={item.id}>
            <th scope="row"><span className="stacked-data"><strong>{item.name}</strong><small>{item.id}</small></span></th>
            <td>{t(item.unit)}</td>
            <td className="numeric">{number(item.opening, 6)}</td><td className="numeric">{number(item.received, 6)}</td>
            <td className="numeric">{number(item.used, 6)}</td><td className="numeric">{number(item.wasted, 6)}</td>
            <td className="numeric">{item.closing < 0 ? <Badge tone="red">{number(item.closing, 6)}</Badge> : <strong>{number(item.closing, 6)}</strong>}</td>
          </tr>)}</tbody>
        </table>
      </TableScroll>
    </Panel>
  </div>;
}
