"use client";

import { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Download, Save } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, Panel, TableScroll } from "@/components/ui";
import { buildDailyStock, stockStartDate } from "@/lib/daily-stock";
import { addDays, downloadFeatures, isDate, localDate, number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import styles from "./operations/inventory/daily-stock.module.css";

export function DailyStock() {
  const { state, update } = useDemo();
  const { formatDate, t } = useLanguage();
  const today = localDate();
  const lastDate = today < stockStartDate ? stockStartDate : today;
  const [date, setDate] = useState(lastDate);
  const validDate = isDate(date) && date >= stockStartDate && date <= lastDate;
  const report = useMemo(() => validDate ? buildDailyStock(state, date) : null, [state, date, validDate]);
  const ready = !!report && report.rows.length > 0 && !report.missingRecipes.length;
  const names = new Map(state.ingredients.map(item => [item.id, item.name]));

  function saveClose() {
    if (!ready || report.isSaved) return;
    update(previous => {
      const current = buildDailyStock(previous, date);
      if (!current.rows.length || current.missingRecipes.length || current.isSaved) return previous;
      return {
        ...previous,
        stockCloses: [...previous.stockCloses.filter(close => close.date !== date), { date, rows: current.rows }],
      };
    });
  }

  function exportClose() {
    if (!ready) return;
    downloadFeatures(`daily-stock-${date}`, ["date", "ingredient_sku", "ingredient", "unit", "opening_stock", "stock_in", "usage", "waste_usage", "closing_stock"],
      report.rows.map(row => [date, row.ingredientId, names.get(row.ingredientId) ?? row.ingredientId, row.unit, row.opening, row.stockIn, row.usage, row.waste, row.closing]));
  }

  return <div id="daily-stock" className="inventory-table-view" role="region" aria-label={t("Daily stock")}>
    <Panel title={t("Daily stock balance")} description={t("Closing stock = opening stock + stock in − POS usage − waste.")}
      actions={<>
        <button type="button" className="button compact" disabled={!ready} onClick={exportClose}><Download size={16} aria-hidden="true" />{t("Download daily stock CSV")}</button>
        <button type="button" className="button primary" disabled={!ready || report.isSaved} onClick={saveClose}><Save size={16} aria-hidden="true" />{t(report?.needsUpdate ? "Update closing balances" : "Save closing balances")}</button>
      </>}>
      <div className={styles.toolbar}>
        <div className={styles.date}>
          <button type="button" className="icon-button outline" aria-label={t("Previous stock day")} disabled={!validDate || date === stockStartDate} onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={18} aria-hidden="true" /></button>
          <Field label={t("Stock date")}>
            <input type="date" value={date} min={stockStartDate} max={lastDate} onChange={event => setDate(event.target.value)} />
          </Field>
          <button type="button" className="icon-button outline" aria-label={t("Next stock day")} disabled={!validDate || date === lastDate} onClick={() => setDate(addDays(date, 1))}><ChevronRight size={18} aria-hidden="true" /></button>
        </div>
        {report && <div className={styles.status} role="status">
          <Badge tone={report.isSaved ? "green" : report.needsUpdate ? "red" : "info"}>
            {report.isSaved && <Check size={13} aria-hidden="true" />}
            {t(report.isSaved ? "Close saved" : report.needsUpdate ? "Saved close needs updating" : "Calculated preview")}
          </Badge>
          <span>{date === stockStartDate ? t("Opening stock from the sample inventory")
            : t(report.carriedClose ? "Opening stock from saved close on {1}" : "Opening stock calculated through {1}", formatDate(addDays(date, -1), true))}</span>
        </div>}
      </div>
      {report?.missingRecipes.length ? <p className={styles.warning} role="alert">{t("Complete the BOM for these sold items before saving closing balances: {1}", report.missingRecipes.join(", "))}</p> : null}
      {!report ? <Empty message={t("Select a stock date from {1} through {2}.", formatDate(stockStartDate, true), formatDate(lastDate, true))} />
        : <TableScroll label={t("Daily stock by SKU")}>
          <table className={styles.table}>
            <thead><tr>
              <th>{t("Ingredient")}</th><th>{t("Unit")}</th>
              <th className="numeric">{t("Opening stock")}</th><th className="numeric">{t("Stock in")}</th>
              <th className="numeric">{t("POS usage")}</th><th className="numeric">{t("Waste usage")}</th><th className="numeric">{t("Closing stock")}</th>
            </tr></thead>
            <tbody>{report.rows.map(row => <tr key={row.ingredientId}>
              <th scope="row"><span className="stacked-data"><strong>{names.get(row.ingredientId) ?? row.ingredientId}</strong><small>{row.ingredientId}</small></span></th>
              <td>{t(row.unit)}</td>
              <td className="numeric">{number(row.opening, 6)}</td><td className="numeric">{number(row.stockIn, 6)}</td>
              <td className="numeric">{number(row.usage, 6)}</td><td className="numeric">{number(row.waste, 6)}</td>
              <td className="numeric">{row.closing < 0 ? <Badge tone="red">{number(row.closing, 6)}</Badge> : <strong>{number(row.closing, 6)}</strong>}</td>
            </tr>)}</tbody>
          </table>
        </TableScroll>}
      <p className={styles.note}>{t("Reporting starts on {1}. POS usage uses paid quantities and current recipes. The balances are for reporting.", formatDate(stockStartDate, true))}</p>
    </Panel>
  </div>;
}
