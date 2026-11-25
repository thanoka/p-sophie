"use client";

import { useEffect, useState } from "react";
import { Download, History, ShoppingCart } from "lucide-react";
import { SalesProvider, useSales } from "@/features/sales/sales-provider";
import { PosRegister } from "@/features/sales/pos-register";
import { Badge, Empty, Field, Panel, Select, TableScroll } from "@/components/ui";
import { downloadFeatures, isDate, money, number, total } from "@/lib/demo";
import { salesByDay, salesFeatureRows, type SaleLine } from "@/lib/pos";
import styles from "@/features/insights.module.css";
import posStyles from "./point-of-sale.module.css";
import { useLanguage } from "@/lib/language";

import { WorkspaceDemoPointOfSale } from "./workspace-demo-point-of-sale";
import { LivePosHistory } from "./live-pos-history";

const pageSize = 25;
type HistoryResult = { date: string; lines: SaleLine[] } | { date: string; error: string };

export function PointOfSale() {
  const { language } = useLanguage();
  const c = (en:string, th:string) => language === "th" ? th : en;
  const [source, setSource] = useState<"live" | "demo" | "supabase">("live");
  return <>
    <div className="filter-bar"><label className="field"><span>{c("POS data source","\u0e41\u0e2b\u0e25\u0e48\u0e07\u0e02\u0e49\u0e2d\u0e21\u0e39\u0e25 POS")}</span><Select aria-label="POS data source" value={source} onChange={event => setSource(event.target.value as typeof source)}>
      <option value="live">{c("Supabase checkout and history","\u0e02\u0e32\u0e22\u0e2b\u0e19\u0e49\u0e32\u0e23\u0e49\u0e32\u0e19\u0e41\u0e25\u0e30\u0e1b\u0e23\u0e30\u0e27\u0e31\u0e15\u0e34 Supabase")}</option>
      <option value="supabase">Supabase - READ ONLY</option><option value="demo">Workspace - DEMO - Local</option>
    </Select></label></div>
    {source === "live" && <SalesProvider><SupabasePointOfSale /></SalesProvider>}
    {source === "demo" && <WorkspaceDemoPointOfSale />}
    {source === "supabase" && <LivePosHistory />}
  </>;
}

function SupabasePointOfSale() {
  const { formatDate, t } = useLanguage();
  const { state, bangkokTime, readHistory } = useSales();
  const today = bangkokTime.slice(0, 10);
  const [view, setView] = useState<"register" | "history">("register");
  const [dailyLimit, setDailyLimit] = useState(pageSize);
  const [logLimit, setLogLimit] = useState(pageSize);
  const [pickedDate, setPickedDate] = useState<string>();
  const [history, setHistory] = useState<HistoryResult>();
  const [refresh, setRefresh] = useState(0);
  const historyDate = pickedDate ?? today;
  const validDate = isDate(historyDate);
  const result = history?.date === historyDate ? history : undefined;
  const lines = result && "lines" in result ? result.lines : [];
  const daily = salesByDay(lines);
  const netSales = money(total(daily.map(row => row.net)));
  const menu = new Map(state.menu.map(item => [item.id, item.name]));
  const campaigns = new Map(state.campaigns.map(item => [item.id, item.name]));
  const log = [...lines].sort((a, b) => b.soldAt.localeCompare(a.soldAt));

  useEffect(() => {
    if (view !== "history" || !validDate) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function loadHistory() {
      try {
        const lines = await readHistory(historyDate, signal);
        if (!signal.aborted) setHistory({ date: historyDate, lines });
      } catch (error) {
        if (!signal.aborted) setHistory({
          date: historyDate, error: error instanceof Error ? error.message : "Historical sales could not be loaded.",
        });
      }
    }

    void loadHistory();
    return () => controller.abort();
  }, [view, historyDate, validDate, refresh, readHistory]);

  function selectHistoryDate(date: string | undefined) {
    setPickedDate(date);
    setHistory(undefined);
    setDailyLimit(pageSize);
    setLogLimit(pageSize);
  }

  function refreshHistory() {
    setHistory(undefined);
    setRefresh(version => version + 1);
  }

  function exportFeatures() {
    downloadFeatures("pos", ["date", "menu_id", "channel", "net_units", "net_sales_usd", "net_discount_usd", "posted_lines",
      "rolling_days", "mean_daily_units", "daily_units_stddev", "week_over_week_unit_change"], salesFeatureRows(daily));
  }

  return <div className={styles.page}>
    <header className={posStyles.heading}>
      <h1>{t("Point of Sale")}</h1>
      <div className="segmented" role="group" aria-label={t("POS view")}>
        <button type="button" aria-pressed={view === "register"} aria-controls="pos-register"
          onClick={() => setView("register")}><ShoppingCart size={17} aria-hidden="true" />{t("Sell")}</button>
        <button type="button" aria-pressed={view === "history"} aria-controls="pos-history"
          onClick={() => setView("history")}><History size={17} aria-hidden="true" />{t("Sales history")}</button>
      </div>
    </header>
    <div id="pos-register" hidden={view !== "register"}>
      <PosRegister onSaved={refreshHistory} />
    </div>
    <div id="pos-history" hidden={view !== "history"}>
      <div className={styles.page}>
        <Panel title={t("Daily sales")} description={result && "lines" in result ? t("{1} net units · {2} net sales", number(total(daily.map(row => row.units))), netSales) : undefined}
          actions={<div className={posStyles.historyTools}>
            <Field label={t("Date")}><input type="date" value={historyDate} onChange={event => selectHistoryDate(event.target.value)} /></Field>
            {historyDate !== today && <button type="button" className="button" onClick={() => selectHistoryDate(undefined)}>{t("Today")}</button>}
            <button type="button" className="button" disabled={!daily.length} onClick={exportFeatures}><Download size={16} aria-hidden="true" />{t("Export POS features")}</button>
          </div>}>
          {!validDate ? <Empty message={t("Choose a date to view sales.")} />
            : !result ? <p className="empty" role="status">{t("Loading sales history…")}</p>
            : "error" in result ? <div className="panel-form form-stack">
              <p className="notice warning" role="alert">{t(result.error)}</p>
              <button type="button" className="button" onClick={refreshHistory}>{t("Retry")}</button>
            </div>
            : daily.length ? <TableScroll label={t("Daily POS sales")}><table>
            <thead><tr><th>{t("Date")}</th><th>{t("Menu item")}</th><th>{t("Channel")}</th><th className="numeric">{t("Net units")}</th><th className="numeric">{t("Net sales")}</th></tr></thead>
            <tbody>{daily.slice(0, dailyLimit).map(row => <tr key={JSON.stringify([row.date, row.menuId, row.channel])}>
              <td>{formatDate(row.date, true)}</td><td>{menu.get(row.menuId) ?? row.menuId}</td><td>{t(row.channel)}</td>
              <td className="numeric">{number(row.units)}</td><td className="numeric">{money(row.net)}</td>
            </tr>)}</tbody>
          </table></TableScroll> : <Empty message={t("No sales recorded on this date.")} />}
          {daily.length > dailyLimit && <div className="panel-form"><button className="button" type="button" onClick={() => setDailyLimit(dailyLimit + pageSize)}>{t("Show more daily totals")}</button></div>}
        </Panel>
        {log.length > 0 && <Panel title={t("Sale lines")} description={t("Refunds reduce net sales. Voided and cancelled lines stay in the log.")}>
          <TableScroll label={t("Recorded sale lines")}><table>
            <thead><tr><th>{t("ID")}</th><th>{t("Store time")}</th><th>{t("Menu item")}</th><th>{t("Channel")}</th><th className="numeric">{t("Qty")}</th><th className="numeric">{t("Unit price")}</th><th className="numeric">{t("Discount")}</th><th>{t("Promotion")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>{log.slice(0, logLimit).map(line => <tr key={line.id}>
              <td>{line.invoiceKey ?? line.id}</td><td>{line.soldAt.replace("T", " ")}</td><td>{menu.get(line.menuId) ?? line.menuId}</td><td>{t(line.channel)}</td>
              <td className="numeric">{line.quantity}</td><td className="numeric">{money(line.unitPrice)}</td><td className="numeric">{money(line.discount)}</td>
              <td>{campaigns.get(line.promotionId) ?? (line.promotionId || "—")}</td><td className={posStyles.saleStatus} data-sale-status={line.status}><Badge>{t(line.status)}</Badge></td>
            </tr>)}</tbody>
          </table></TableScroll>
          {log.length > logLimit && <div className="panel-form"><button className="button" type="button" onClick={() => setLogLimit(logLimit + pageSize)}>{t("Show more sale lines")}</button></div>}
        </Panel>}
      </div>
    </div>
  </div>;
}
