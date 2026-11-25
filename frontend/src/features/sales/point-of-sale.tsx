"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Download, Plus } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, Modal, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { downloadCsv, downloadFeatures, localDate, money, number, round, total } from "@/lib/demo";
import { newSaleLines, reviewPosCsv, posColumns, readSaleForm, salesByDay, salesFeatureRows, saleStatuses } from "@/lib/pos";
import { salesFromSources, sourceMetadata } from "@/lib/forecast-input";
import { saveSource } from "@/lib/forecast-storage";
import styles from "@/features/insights.module.css";
import posStyles from "./point-of-sale.module.css";
import { useLanguage, type Translate } from "@/lib/language";

import { LivePosHistory } from "./live-pos-history";

const pageSize = 25;

const saleErrorPatterns = [
  [/^Unknown menu ID '([\s\S]*)'\.$/, "Unknown menu ID '{1}'."],
  [/^Unknown promotion ID '([\s\S]*)'\.$/, "Unknown promotion ID '{1}'."],
  [/^Line '([\s\S]*)' already exists with different values\.$/, "Line '{1}' already exists with different values."],
  [/^Invalid CSV quoting in record (\d+)\.$/, "Invalid CSV quoting in record {1}."],
  [/^Unclosed quote in record (\d+)\.$/, "Unclosed quote in record {1}."],
] as const;

function saleError(error: unknown, fallback: string, t: Translate) {
  if (!(error instanceof Error)) return t(fallback);
  const record = /^Record (\d+): ([\s\S]*)$/.exec(error.message);
  const message = record?.[2] ?? error.message;
  let translated = t(message);
  for (const [pattern, copy] of saleErrorPatterns) {
    const match = pattern.exec(message);
    if (match) {
      translated = t(copy, match[1]);
      break;
    }
  }
  return record ? t("Record {1}: {2}", record[1], translated) : translated;
}

export function PointOfSale() {
  const [source, setSource] = useState<"demo" | "supabase">("demo");
  return <>
    <div className="filter-bar"><label className="field"><span>POS data source</span><Select aria-label="POS data source" value={source} onChange={event => setSource(event.target.value as "demo" | "supabase")}><option value="demo">Workspace - DEMO - Local</option><option value="supabase">Supabase - READ ONLY</option></Select></label></div>
    <div hidden={source !== "demo"}><DemoPointOfSale /></div>
    {source === "supabase" && <LivePosHistory />}
  </>;
}

function DemoPointOfSale() {
  const { formatDate, t } = useLanguage();
  const { state, update, notify } = useDemo();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dailyLimit, setDailyLimit] = useState(pageSize);
  const [logLimit, setLogLimit] = useState(pageSize);
  const daily = salesByDay(state.sales);
  const netSales = money(total(daily.map(row => row.net)));
  const menu = new Map(state.menu.map(item => [item.id, item.name]));
  const campaigns = new Map(state.campaigns.map(item => [item.id, item.name]));
  const log = [...state.sales].sort((a, b) => b.soldAt.localeCompare(a.soldAt));

  async function importSales(file: File) {
    setError("");
    setLoading(true);
    try {
      if (file.size > 1_000_000) throw new Error("Choose a CSV under 1 MB.");
      const source = await sourceMetadata(file);
      const contents = await source.original.text();
      const entry = await saveSource(sources => {
        try {
          const review = reviewPosCsv(contents, [...menu.keys()], [...campaigns.keys()], salesFromSources(state.sales, sources));
          return { ...source, kind: "pos", records: review.accepted, issues: review.issues, duplicates: review.duplicates };
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "The file could not be imported.";
          return { ...source, kind: "pos", records: [], issues: [{ record: 0, message, cells: [] }], duplicates: 0 };
        }
      });
      const fileIssue = entry.issues.find(issue => issue.record === 0);
      if (fileIssue) throw new Error(fileIssue.message);
      if (entry.records.length) {
        update(previous => {
          const ids = new Set(previous.sales.map(line => line.id));
          return { ...previous, sales: [...previous.sales, ...entry.records.filter(line => !ids.has(line.id))] };
        });
        notify(t("Imported {1} sale lines.", number(entry.records.length)));
      } else if (entry.duplicates && !entry.issues.length) {
        notify("These sale lines are already imported.");
      }
      if (entry.issues.length) setError(t("{1} records were rejected. Open data preparation to review and correct them.", entry.issues.length));
    } catch (cause) {
      setError(saleError(cause, "The file could not be imported.", t));
    } finally {
      setLoading(false);
    }
  }

  function downloadTemplate() {
    downloadCsv("stocksophie-pos-example.csv", [[...posColumns],
      ["EX-001", "2026-06-29 18:15", "beef-burger", "Dine-in", 2, 20, 4, "CP-102", "paid"],
      ["EX-002", "2026-06-30 12:30", "rib-eye", "Takeaway", 3, 40, 0, "", "paid"],
      ["EX-003", "2026-06-30 13:30", "rib-eye", "Takeaway", 1, 40, 0, "", "refunded"],
      ["EX-004", "2026-06-30 18:30", "beef-burger", "Dine-in", 1, 20, 2, "CP-102", "cancelled"],
    ]);
  }

  function exportFeatures() {
    downloadFeatures("pos", ["date", "menu_id", "channel", "net_units", "net_sales_usd", "net_discount_usd", "posted_lines",
      "rolling_days", "mean_daily_units", "daily_units_stddev", "week_over_week_unit_change"], salesFeatureRows(daily));
  }

  return <div className={`${styles.page} ${posStyles.page}`}>
    <PageHeading title={t("POS sales")} description={t("Record or import sale lines and review net sales by day, menu item, and channel.")}
      actions={<>
        <div className={posStyles.headlineTotal}><span>{t("Net sales")}</span><strong>{netSales}</strong></div>
        <Link className="button" href="/"><ArrowLeft size={17} aria-hidden="true" />{t("Back to Home")}</Link>
        <button type="button" className="button primary" disabled={loading || !menu.size} onClick={() => setAdding(true)}><Plus size={17} aria-hidden="true" />{t("Add sale line")}</button>
      </>} />
    <Panel title={t("Import POS CSV")} actions={<>
      <Link href="/forecast/prepare/" className="button">{t("Data preparation")}</Link>
      <button type="button" className="button" onClick={downloadTemplate}><Download size={16} aria-hidden="true" />{t("Download sample CSV")}</button>
    </>}>
      <div className="panel-form form-stack">
        <Field label={t("Upload POS CSV")} hint={t("Use a unique ID for each sale or refund line. Enter timestamps in store time and amounts in USD.")}>
          <input type="file" accept=".csv,text/csv" disabled={loading} onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importSales(file);
          }} />
        </Field>
        {loading && <p role="status" data-feedback="loading">{t("Reading sale lines…")}</p>}
        {error && <p className="notice warning" role="alert">{error}</p>}
        <p className="form-hint">{t("Original files and rejected records are saved with their import history.")} {t("Add an optional known_on column (YYYY-MM-DD) if a sale became available later than its sale date.")}</p>
        <details><summary>{t("Menu and promotion IDs")}</summary>
          <p className="form-hint">{t("Menu items:")} {[...menu].map(([id, name]) => `${name} (${id})`).join(" · ")}</p>
          <p className="form-hint">{t("Promotions:")} {[...campaigns].map(([id, name]) => `${name} (${id})`).join(" · ")}{t(". Leave the promotion ID blank for regular sales.")}</p>
        </details>
      </div>
    </Panel>
    <Panel title={t("Daily sales")} description={t("{1} net units · {2} net sales", number(total(daily.map(row => row.units))), netSales)}
      actions={<button type="button" className="button" disabled={!daily.length} onClick={exportFeatures}><Download size={16} aria-hidden="true" />{t("Export POS features")}</button>}>
      {daily.length ? <TableScroll label={t("Daily POS sales")}><table>
        <thead><tr><th>{t("Date")}</th><th>{t("Menu item")}</th><th>{t("Channel")}</th><th className="numeric">{t("Net units")}</th><th className="numeric">{t("Net sales")}</th></tr></thead>
        <tbody>{daily.slice(0, dailyLimit).map(row => <tr key={JSON.stringify([row.date, row.menuId, row.channel])}>
          <td>{formatDate(row.date, true)}</td><td>{menu.get(row.menuId) ?? row.menuId}</td><td>{t(row.channel)}</td>
          <td className="numeric">{number(row.units)}</td><td className="numeric">{money(row.net)}</td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message={t("Add or import paid or refunded lines to see daily sales.")} />}
      {daily.length > dailyLimit && <div className="panel-form"><button className="button" type="button" onClick={() => setDailyLimit(dailyLimit + pageSize)}>{t("Show more daily totals")}</button></div>}
    </Panel>
    <Panel title={t("Sale lines")} description={t("Refunds reduce net sales. Voided and cancelled lines stay in the log.")}>
      {log.length ? <TableScroll label={t("Recorded sale lines")}><table>
        <thead><tr><th>{t("ID")}</th><th>{t("Store time")}</th><th>{t("Menu item")}</th><th>{t("Channel")}</th><th className="numeric">{t("Qty")}</th><th className="numeric">{t("Unit price")}</th><th className="numeric">{t("Discount")}</th><th>{t("Promotion")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>{log.slice(0, logLimit).map(line => <tr key={line.id}>
          <td>{line.id}</td><td>{line.soldAt.replace("T", " ")}</td><td>{menu.get(line.menuId) ?? line.menuId}</td><td>{t(line.channel)}</td>
          <td className="numeric">{line.quantity}</td><td className="numeric">{money(line.unitPrice)}</td><td className="numeric">{money(line.discount)}</td>
          <td>{campaigns.get(line.promotionId) ?? (line.promotionId || "—")}</td><td className={posStyles.saleStatus} data-sale-status={line.status}><Badge>{t(line.status)}</Badge></td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message={t("No sale lines recorded yet.")} />}
      {log.length > logLimit && <div className="panel-form"><button className="button" type="button" onClick={() => setLogLimit(logLimit + pageSize)}>{t("Show more sale lines")}</button></div>}
    </Panel>
    {adding && <SaleDialog onClose={() => setAdding(false)} />}
  </div>;
}

function draftNetSales(form: HTMLFormElement) {
  const fields = new FormData(form);
  const units = Number(fields.get("quantity"));
  const price = Number(fields.get("unit_price"));
  const discount = Number(fields.get("discount"));
  const status = fields.get("status");
  if (!fields.get("unit_price") || !Number.isInteger(units) || units <= 0 || price < 0 || discount < 0 || discount > round(units * price)) return null;
  const net = round(units * price - discount);
  if (status === "paid") return net;
  if (status === "refunded") return -net;
  return 0;
}

function SaleDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const [error, setError] = useState("");
  const [netSales, setNetSales] = useState<number | null>(null);
  const [lineId] = useState(() => `POS-${crypto.randomUUID().slice(0, 8)}`);

  return <Modal title={t("Add sale line")} description={t("Use a separate line ID for each sale or refund.")} onClose={onClose}>
    <form className={`form-stack ${posStyles.saleForm}`} onChange={event => setNetSales(draftNetSales(event.currentTarget))} onSubmit={event => {
      event.preventDefault();
      try {
        const line = readSaleForm(new FormData(event.currentTarget), new Set(state.menu.map(item => item.id)), new Set(state.campaigns.map(item => item.id)));
        const additions = newSaleLines(state.sales, [line]);
        if (!additions.length) throw new Error("This sale line is already recorded.");
        update(previous => ({ ...previous, sales: [...previous.sales, ...additions] }));
        notify("Sale line saved.");
        onClose();
      } catch (cause) {
        setError(saleError(cause, "The sale line could not be saved.", t));
      }
    }}>
      <div className="field-grid">
        <Field label={t("Line ID")}><input name="line_id" defaultValue={lineId} maxLength={100} required /></Field>
        <Field label={t("Date and time (store time)")}><input name="sold_at" type="datetime-local" defaultValue={`${localDate()}T${new Date().toTimeString().slice(0, 5)}`} required /></Field>
      </div>
      <div className="field-grid">
        <Field label={t("Menu item")}><Select name="menu_id" defaultValue="" required>
          <option value="" disabled>{t("Choose a menu item")}</option>
          {state.menu.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select></Field>
        <Field label={t("Sales channel")}><input name="channel" placeholder={t("Dine-in")} maxLength={80} required /></Field>
      </div>
      <div className="field-grid three">
        <Field label={t("Quantity")}><input name="quantity" type="number" min="1" max="999999" step="1" defaultValue="1" required /></Field>
        <Field label={t("Unit price (USD)")}><input name="unit_price" type="number" min="0" step="0.01" required /></Field>
        <Field label={t("Line discount (USD)")}><input name="discount" type="number" min="0" step="0.01" defaultValue="0" required /></Field>
      </div>
      <div className="field-grid">
        <Field label={t("Promotion (optional)")}><Select name="promotion_id" defaultValue="">
          <option value="">{t("Regular sale")}</option>
          {state.campaigns.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select></Field>
        <Field label={t("Status")}><Select name="status" defaultValue="paid">{saleStatuses.map(status => <option key={status} value={status}>{t(status[0].toUpperCase() + status.slice(1))}</option>)}</Select></Field>
      </div>
      {error && <p className="notice warning" role="alert">{error}</p>}
      <div className={`dialog-actions ${posStyles.saleActions}`}>
        <div className={posStyles.saleTotal}><span>{t("Net sales")}</span><output>{netSales === null ? "—" : money(netSales)}</output></div>
        <button className="button" type="button" onClick={onClose}>{t("Cancel")}</button><button className="button primary" type="submit">{t("Save sale line")}</button>
      </div>
    </form>
  </Modal>;
}
