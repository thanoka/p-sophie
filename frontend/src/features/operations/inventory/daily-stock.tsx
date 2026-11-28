"use client";

import { useEffect, useState } from "react";
import { CheckCheck, Download } from "lucide-react";
import { Badge, Empty, Panel, TableScroll } from "@/components/ui";
import { downloadCsv, number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { loadStockConfirmations, type StockItem } from "./data";
import { ConfirmAllStockDialog, ConfirmStockDialog, UnconfirmStockDialog } from "./daily-stock-dialogs";
import styles from "./daily-stock.module.css";

const quantityColumns = [
  { key: "opening", label: "Opening stock" },
  { key: "received", label: "Stock in" },
  { key: "used", label: "POS usage" },
  { key: "wasted", label: "Waste usage" },
  { key: "closing", label: "Closing stock" },
] as const;

type StockDialog = { action: "all" } | { action: "confirm"; item: StockItem }
  | { action: "unconfirm"; item: StockItem; confirmedAt: string } | null;

export function DailyStock({ date, items, canManage, onChanged }: {
  date: string; items: StockItem[]; canManage: boolean; onChanged: (message: string) => void;
}) {
  const { formatDate, t } = useLanguage();
  const [confirmationResult, setConfirmationResult] = useState<Awaited<ReturnType<typeof loadStockConfirmations>> | "failed">();
  const confirmations = confirmationResult instanceof Map ? confirmationResult : undefined;
  const [dialog, setDialog] = useState<StockDialog>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const next = await loadStockConfirmations(getSupabaseClient(), date, controller.signal);
        if (!controller.signal.aborted) setConfirmationResult(next);
      } catch {
        if (!controller.signal.aborted) setConfirmationResult("failed");
      }
    }
    void load();
    return () => controller.abort();
  }, [date]);

  function confirmationFor(item: StockItem) {
    const confirmation = confirmations?.get(item.id);
    return confirmation?.quantity === item.closing ? confirmation : undefined;
  }
  const unconfirmed = items.filter(item => !confirmationFor(item));

  function finish(message: string) {
    setDialog(null);
    onChanged(message);
  }

  function exportClose() {
    downloadCsv("daily-stock-" + date + ".csv", [
      ["date", "ingredient_sku", "ingredient", "unit", "opening_stock", "stock_in", "usage", "waste_usage", "closing_stock"],
      ...items.map(item => [date, item.id, item.name, item.unit, item.opening, item.received, item.used, item.wasted, item.closing]),
    ]);
  }

  return <div id="daily-stock" className={styles.dailyStock} role="region" aria-label={t("Daily stock")}>
    <Panel title="Daily stock balance" description={t("Stock date · {1}", formatDate(date, true))}
      actions={<>
        {canManage && confirmations &&
          <button type="button" className="button primary compact" disabled={!unconfirmed.length} onClick={() => setDialog({ action: "all" })}>
            <CheckCheck size={16} aria-hidden="true" />{t("Confirm all")}
          </button>}
        <button type="button" className="button compact" disabled={!items.length} onClick={exportClose}>
          <Download size={16} aria-hidden="true" />{t("Download daily stock CSV")}
        </button>
      </>}>
      {canManage && confirmationResult === "failed" && <p className="notice warning" role="alert">
        {t("Could not load stock confirmations. Refresh to try again.")}
      </p>}
      {items.length ? <>
        <dl className={styles.summary}>
          <div><dt>{t("Ingredients")}</dt><dd>{number(items.length)}</dd></div>
          {confirmations && <>
            <div className={styles.confirmedSummary}><dt>{t("Confirmed")}</dt><dd>{number(items.length - unconfirmed.length)}</dd></div>
            <div><dt>{t("Unconfirmed")}</dt><dd>{number(unconfirmed.length)}</dd></div>
          </>}
        </dl>
        <TableScroll label={t("Daily stock by SKU")} className={styles.balanceScroll}>
          <table className={styles.balanceTable} role="table">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">{t("Ingredient")}</th>
              {quantityColumns.map(({ key, label }) => <th key={key} scope="col" role="columnheader"
                className={key === "closing" ? "numeric " + styles.closingHeader : "numeric"}>{t(label)}</th>)}
              <th scope="col" role="columnheader">{t("Count status")}</th>
            </tr></thead>
            <tbody role="rowgroup">{items.map(item => {
              const confirmation = confirmationFor(item);
              return <tr key={item.id} role="row">
                <th scope="row" role="rowheader" className={styles.ingredientCell}>
                  <strong>{item.name}</strong>
                  <small>{item.id} <span aria-hidden="true">·</span> {t(item.unit)}</small>
                </th>
                {quantityColumns.map(({ key, label }) => <td key={key} role="cell"
                  className={key === "closing" ? "numeric " + styles.closingCell : "numeric"}
                  data-negative={key === "closing" && item.closing < 0 ? "true" : undefined}>
                  <span className={styles.cellLabel} aria-hidden="true">{t(label)}</span>
                  <span className={styles.quantity}>{number(item[key], 6)}</span>
                </td>)}
                <td role="cell" className={styles.countCell}>
                  <span className={styles.cellLabel} aria-hidden="true">{t("Count status")}</span>
                  {!confirmations ? <span>—</span> : confirmation ? <div className={styles.countActions}>
                    <Badge tone="green">{t("Confirmed")}</Badge>
                    {canManage && <button type="button" className="button compact"
                      aria-label={t("Unconfirm closing stock for {1}", item.id)}
                      onClick={() => setDialog({ action: "unconfirm", item, confirmedAt: confirmation.confirmedAt })}>{t("Unconfirm")}</button>}
                  </div> : canManage ? <button type="button" className="button compact"
                    aria-label={t("Confirm closing stock for {1}", item.id)}
                    onClick={() => setDialog({ action: "confirm", item })}>{t("Confirm")}</button>
                    : <Badge>{t("Unconfirmed")}</Badge>}
                </td>
              </tr>;
            })}</tbody>
          </table>
        </TableScroll>
      </> : <Empty message="No SKUs have a stock row for this date." />}
    </Panel>
    {dialog?.action === "all" && <ConfirmAllStockDialog date={date} items={unconfirmed} onClose={() => setDialog(null)}
      onSaved={() => finish("All closing counts confirmed.")} />}
    {dialog?.action === "confirm" &&
      <ConfirmStockDialog date={date} item={dialog.item} onClose={() => setDialog(null)} onSaved={() => finish("Closing stock confirmed.")} />}
    {dialog?.action === "unconfirm" &&
      <UnconfirmStockDialog date={date} item={dialog.item} confirmedAt={dialog.confirmedAt} onClose={() => setDialog(null)}
        onSaved={() => finish("Closing count reopened.")} />}
  </div>;
}
