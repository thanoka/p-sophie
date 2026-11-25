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

type StockDialog = { action: "all" } | { action: "confirm"; item: StockItem }
  | { action: "unconfirm"; item: StockItem; confirmedAt: string } | null;

export function DailyStock({ date, items, canManage, onChanged }: {
  date: string; items: StockItem[]; canManage: boolean; onChanged: (message: string) => void;
}) {
  const { t } = useLanguage();
  const [confirmations, setConfirmations] = useState<Awaited<ReturnType<typeof loadStockConfirmations>>>(null);
  const [dialog, setDialog] = useState<StockDialog>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const next = await loadStockConfirmations(getSupabaseClient(), date, controller.signal);
        if (!controller.signal.aborted) setConfirmations(next);
      } catch {
        if (!controller.signal.aborted) setConfirmations(null);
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

  return <div id="daily-stock" className="inventory-table-view" role="region" aria-label={t("Daily stock")}>
    <Panel title="Daily stock balance"
      actions={<>
        {canManage && confirmations &&
          <button type="button" className="button primary compact" disabled={!unconfirmed.length} onClick={() => setDialog({ action: "all" })}>
            <CheckCheck size={16} aria-hidden="true" />{t("Confirm all")}
          </button>}
        <button type="button" className="button compact" disabled={!items.length} onClick={exportClose}>
          <Download size={16} aria-hidden="true" />{t("Download daily stock CSV")}
        </button>
      </>}>
      {items.length ? <TableScroll label={t("Daily stock by SKU")}>
        <table className={styles.table}>
          <thead><tr>
            <th>{t("Ingredient")}</th><th>{t("Unit")}</th>
            <th className="numeric">{t("Opening stock")}</th><th className="numeric">{t("Stock in")}</th>
            <th className="numeric">{t("POS usage")}</th><th className="numeric">{t("Waste usage")}</th><th className="numeric">{t("Closing stock")}</th>
            {confirmations && <th>{t("Count status")}</th>}
          </tr></thead>
          <tbody>{items.map(item => {
            const confirmation = confirmationFor(item);
            return <tr key={item.id}>
              <th scope="row"><span className="stacked-data"><strong>{item.name}</strong><small>{item.id}</small></span></th>
              <td>{t(item.unit)}</td>
              <td className="numeric">{number(item.opening, 6)}</td><td className="numeric">{number(item.received, 6)}</td>
              <td className="numeric">{number(item.used, 6)}</td><td className="numeric">{number(item.wasted, 6)}</td>
              <td className="numeric">{item.closing < 0 ? <Badge tone="red">{number(item.closing, 6)}</Badge> : <strong>{number(item.closing, 6)}</strong>}</td>
              {confirmations && <td>{confirmation ? <div className={styles.countActions}>
                <Badge tone="green">{t("Confirmed")}</Badge>
                {canManage && <button type="button" className="button compact"
                  aria-label={t("Unconfirm closing stock for {1}", item.id)}
                  onClick={() => setDialog({ action: "unconfirm", item, confirmedAt: confirmation.confirmedAt })}>{t("Unconfirm")}</button>}
              </div>
                : canManage ? <button type="button" className="button compact"
                  aria-label={t("Confirm closing stock for {1}", item.id)} onClick={() => setDialog({ action: "confirm", item })}>{t("Confirm")}</button>
                  : <Badge>{t("Unconfirmed")}</Badge>}</td>}
            </tr>;
          })}</tbody>
        </table>
      </TableScroll> : <Empty message="No SKUs have a stock row for this date." />}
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
