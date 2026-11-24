"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Empty, Field, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { addDays, demo, downloadBlob, downloadCsv, number } from "@/lib/demo";
import { contextColumns, contextFromSources, reviewContextCsv, salesFromSources, sourceMetadata, type SourceInput } from "@/lib/forecast-input";
import { buildPreparation, featureCsv, preparationChannels, preparationVersion,
  type PreparationConfig, type PreparedDataset } from "@/lib/forecast-preparation";
import { listDatasets, listSources, saveDataset, saveSource } from "@/lib/forecast-storage";
import { posColumns } from "@/lib/pos";
import { useLanguage } from "@/lib/language";
import styles from "@/features/insights.module.css";

function downloadHistory(menuId: string) {
  const rows = Array.from({ length: 42 }, (_, index) => {
    const date = addDays(demo.asOf, index - 41);
    return [`PREP-${index + 1}`, `${date} 18:00`, menuId, "Dine-in", 4 + index % 7, 25, 0, "", "paid", date];
  }).filter((_, index) => ![9, 11, 12, 15].includes(index));
  downloadCsv("stocksophie-preparation-sales-example.csv", [[...posColumns, "known_on"], ...rows]);
}

function downloadContext(menuId: string) {
  const start = addDays(demo.asOf, -41);
  const knownOn = addDays(demo.asOf, -7);
  const future = addDays(demo.asOf, 2);
  downloadCsv("stocksophie-preparation-context-example.csv", [[...contextColumns],
    ["availability", addDays(start, 9), "", addDays(start, 9), menuId, "dine-in", "missing", "", "", "", ""],
    ["availability", addDays(start, 11), "", addDays(start, 10), "*", "*", "closed", "", "", "", ""],
    ["availability", addDays(start, 12), "", addDays(start, 12), menuId, "dine-in", "open", "", "", "", ""],
    ["availability", addDays(start, 15), "", addDays(start, 15), menuId, "dine-in", "stockout", "", "", "", ""],
    ["holiday", future, "", knownOn, "*", "*", "Sample local festival", "", "", "", ""],
    ["offer", future, addDays(future, 2), knownOn, menuId, "dine-in", "offered", "DEMO-SUMMER", "17:00", "20:00", "10% off selected dishes"],
  ]);
}

function downloadDatasetCsv(dataset: PreparedDataset) {
  const safe = (value: string | number) => typeof value === "string" && /^[=+\-@\s]/.test(value) ? `'${value}` : value;
  downloadCsv(`stocksophie-${dataset.config.mode}-${dataset.id}.csv`, featureCsv(dataset).map(row => row.map(safe)));
}

export function ForecastPreparation() {
  const { t, formatDate } = useLanguage();
  const { state, notify } = useDemo();
  const [sources, setSources] = useState<SourceInput[]>([]);
  const [datasets, setDatasets] = useState<PreparedDataset[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [config, setConfig] = useState<{ start?: string; cutoff?: string } & Omit<PreparationConfig, "start" | "cutoff">>(
    { mode: "forecast", menuId: "", channel: "", weeks: 1, compareOffers: true });
  const [preview, setPreview] = useState<PreparedDataset | null>(null);
  const sales = salesFromSources(state.sales, sources);
  const context = contextFromSources(sources);
  const channels = preparationChannels(sales, context);
  const latestSale = sales.map(line => line.soldAt.slice(0, 10)).sort().at(-1) ?? demo.asOf;
  const activeConfig: PreparationConfig = { ...config, weeks: config.mode === "test" ? 1 : config.weeks,
    compareOffers: config.mode === "forecast" && config.compareOffers, start: config.start ?? addDays(latestSale, -41), cutoff: config.cutoff ?? addDays(latestSale, 1) };
  const sortedSources = [...sources].sort((a, b) => b.importedAt.localeCompare(a.importedAt));
  const sortedDatasets = [...datasets].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sampleMenu = state.menu[0];

  useEffect(() => {
    let active = true;
    Promise.all([listSources(), listDatasets()]).then(([storedSources, savedDatasets]) => {
      if (!active) return;
      setSources(storedSources);
      setDatasets(savedDatasets);
      setReady(true);
    }).catch(() => { if (active) setError("Forecast archive is unavailable."); });
    return () => { active = false; };
  }, []);

  function changeConfig(fields: Partial<PreparationConfig>) {
    setConfig(previous => ({ ...previous, ...fields }));
    setPreview(null);
  }

  async function importContext(file: File) {
    setBusy(true);
    setError("");
    try {
      if (file.size > 1_000_000) throw new Error("Choose a CSV under 1 MB.");
      const source = await sourceMetadata(file);
      const contents = await source.original.text();
      const entry = await saveSource(previous => {
        try {
          const review = reviewContextCsv(contents, state.menu.map(item => item.id), contextFromSources(previous));
          return { ...source, kind: "context", ...review };
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "The file could not be imported.";
          return { ...source, kind: "context", records: [], duplicates: 0, issues: [{ record: 0, message, cells: [] }] };
        }
      });
      setSources(await listSources());
      setPreview(null);
      notify(t("Context import archived: {1} accepted, {2} rejected.", entry.records.length, entry.issues.length), entry.issues.length ? "warning" : "success");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The file could not be imported.");
    } finally {
      setBusy(false);
    }
  }

  function generate() {
    setError("");
    const preparation = buildPreparation(sales, sources, state.menu.map(item => item.id), activeConfig);
    setPreview({ ...preparation, id: crypto.randomUUID(), createdAt: new Date().toISOString(), version: preparationVersion, sourceIds: sources.map(source => source.id) });
  }

  async function keepPreview(dataset: PreparedDataset) {
    setBusy(true);
    setError("");
    try {
      await saveDataset(dataset);
      setDatasets(previous => [...previous, dataset]);
      notify("Prepared dataset saved.");
    } catch {
      setError("The prepared dataset could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return <div className={styles.page}>
    <PageHeading title={t("Data preparation")} description={t("Validate sources and build versioned datasets for testing or forecasting.")}
      actions={<><Link className="button" href="/forecast/"><ArrowLeft size={17} aria-hidden="true" />{t("Demand forecast")}</Link><Link className="button" href="/pos/">{t("POS sales")}</Link></>} />
    {error && <p role="alert" className="notice warning">{t(error)}</p>}
    <Panel title={t("Import history and context")} description={t("Import sales from POS. Add a context CSV for availability, holidays, and planned offers.")}
      actions={sampleMenu && <><button className="button" type="button" onClick={() => downloadHistory(sampleMenu.id)}>{t("Sample sales history")}</button>
        <button className="button" type="button" onClick={() => downloadContext(sampleMenu.id)}>{t("Sample context CSV")}</button></>}>
      <div className="panel-form form-stack">
        <Field label={t("Upload context CSV")} hint={t("Use * for all menus or channels. known_on is the first date the information was available, in store time.")}>
          <input type="file" accept=".csv,text/csv" disabled={!ready || busy} onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void importContext(file);
          }} />
        </Field>
        {sampleMenu && <p className="form-hint">{t("The sample files use {1} and the dine-in channel. Import both to try a historical split.", sampleMenu.name)}</p>}
        {sources.some(source => source.issues.length) && <p className="form-hint">{t("Correct rejected rows in the original file and import it again. Exact duplicates are skipped.")}</p>}
        {sortedSources.length ? <ul className="dialog-list">{sortedSources.map(source => <li key={source.id}>
          <div><strong>{source.name}</strong><small>{t(source.kind === "pos" ? "POS sales" : "Context")} · {source.importedAt.slice(0, 19).replace("T", " ")} UTC · {t("Schema {1}", source.schemaVersion)}</small>
            <small>{t("{1} accepted · {2} rejected · {3} duplicates", source.records.length, source.issues.length, source.duplicates)}</small></div>
          <div className="row-buttons">
            <button type="button" className="button compact" onClick={() => downloadBlob(source.name, source.original)}>{t("Download original")}</button>
            {source.issues.length > 0 && <details><summary>{t("Rejected records")}</summary>
              <ul>{source.issues.slice(0, 10).map(issue => <li key={issue.record}>{issue.record ? `${issue.record} · ` : ""}{t(issue.message)}</li>)}</ul>
              <button type="button" className="button compact" onClick={() => downloadCsv(`rejected-${source.id}.csv`, [["record", "reason", "original_cells"],
                ...source.issues.map(issue => [issue.record, issue.message, JSON.stringify(issue.cells)])])}>{t("Download rejected CSV")}</button>
            </details>}
          </div>
        </li>)}</ul> : <p className="form-hint">{t("No source files archived yet.")}</p>}
      </div>
    </Panel>
    <Panel title={t("Dataset setup")} description={t("The cutoff is the first forecast day. Historical sales only use dates before it.")}>
      <form className="panel-form form-stack" onSubmit={event => { event.preventDefault(); generate(); }}>
        <div className="field-grid">
          <Field label={t("Dataset mode")}><Select value={config.mode} onChange={event => changeConfig({ mode: event.target.value === "test" ? "test" : "forecast" })}>
            <option value="forecast">{t("Forecast")}</option><option value="test">{t("Historical test")}</option>
          </Select></Field>
          {config.mode === "forecast" && <Field label={t("Forecast horizon")}><Select value={config.weeks} onChange={event => changeConfig({ weeks: event.target.value === "2" ? 2 : 1 })}>
            <option value={1}>{t("1 week")}</option><option value={2}>{t("2 weeks")}</option>
          </Select></Field>}
        </div>
        <div className="field-grid">
          <Field label={t("History start")}><input type="date" value={activeConfig.start} onChange={event => changeConfig({ start: event.target.value })} required /></Field>
          <Field label={t("Data cutoff")}><input type="date" value={activeConfig.cutoff} onChange={event => changeConfig({ cutoff: event.target.value })} required /></Field>
        </div>
        <div className="field-grid">
          <Field label={t("Menu item")}><Select value={config.menuId} onChange={event => changeConfig({ menuId: event.target.value })}>
            <option value="">{t("All menu items")}</option>{state.menu.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></Field>
          <Field label={t("Sales channel")} hint={t("Leave blank to use the channels in the sources.")}>
            <input value={config.channel} list="preparation-channels" onChange={event => changeConfig({ channel: event.target.value })} />
            <datalist id="preparation-channels">{channels.map(channel => <option key={channel} value={channel} />)}</datalist>
          </Field>
        </div>
        {config.mode === "forecast" && <label><input type="checkbox" checked={config.compareOffers} onChange={event => changeConfig({ compareOffers: event.target.checked })} /> {t("Include a scenario without offers")}</label>}
        <div className="form-end"><button type="submit" className="button primary" disabled={!ready || busy}>{t("Build dataset")}</button></div>
      </form>
    </Panel>
    {preview && <PreparationPreview dataset={preview} saved={datasets.some(dataset => dataset.id === preview.id)} busy={busy} onSave={() => void keepPreview(preview)} />}
    <Panel title={t("Saved datasets")} description={t("Use the CSV for model input and the JSON snapshot for quality and source details.")}>
      {sortedDatasets.length ? <ul className="dialog-list panel-form">{sortedDatasets.map(dataset => <li key={dataset.id}>
        <div><strong>{t(dataset.config.mode === "test" ? "Historical test" : "Forecast")} · {formatDate(dataset.config.cutoff, true)}</strong>
          <small>{dataset.id.slice(0, 8)} · v{dataset.version} · {t("{1} feature rows", number(dataset.features.length))}</small></div>
        <div className="row-buttons">
          <button type="button" className="button compact" onClick={() => downloadDatasetCsv(dataset)}><Download size={16} aria-hidden="true" />{t("Features CSV")}</button>
          <button type="button" className="button compact" onClick={() => downloadBlob(`stocksophie-${dataset.id}.json`, new Blob([JSON.stringify(dataset, null, 2)], { type: "application/json" }))}>{t("Snapshot JSON")}</button>
        </div>
      </li>)}</ul> : <Empty message={t("No datasets saved yet.")} />}
    </Panel>
  </div>;
}

function PreparationPreview({ dataset, saved, busy, onSave }: { dataset: PreparedDataset; saved: boolean; busy: boolean; onSave: () => void }) {
  const { formatDate, t } = useLanguage();
  const quality = dataset.quality;
  const splits = ["train", "validation", "test"] as const;
  return <>
    <Panel title={t("Readiness and data quality")} description={t("{1} feature rows", number(dataset.features.length))}
      actions={<button type="button" className="button primary" disabled={saved || busy || !!quality.errors.length} onClick={onSave}>{t(saved ? "Dataset saved" : "Save prepared dataset")}</button>}>
      <div className="panel-form form-stack">
        {quality.errors.length ? <ul className="notice warning" role="alert">{quality.errors.map(message => <li key={message}>{t(message)}</li>)}</ul>
          : <p className="notice">{t("Ready. Cutoff, duplicate, and target checks passed.")}</p>}
        <p className="form-hint">{t("{1} missing days · {2} stockout days · {3} cold-start rows · {4} excluded weeks", quality.missingDays, quality.stockoutDays, quality.coldStartRows, quality.excludedWeeks)}</p>
        {dataset.config.mode === "test" && <p className="form-hint">{splits.map(split => `${t(split)}: ${dataset.features.filter(row => "split" in row && row.split === split).length}`).join(" · ")}</p>}
        {quality.warnings.length > 0 && <ul>{quality.warnings.map(message => <li key={message}>{t(message)}</li>)}</ul>}
      </div>
    </Panel>
    {dataset.daily.length > 0 && <Panel title={t("Daily and weekly history")} description={t("The preview shows recent days and weeks. The saved JSON includes every record.")}>
      <TableScroll label={t("Weekly data quality")}><table>
        <thead><tr>{["Week starting", "Menu ID", "Channel", "Open days", "Missing days", "Stockout days", "Complete"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
        <tbody>{dataset.weekly.slice(0, 12).map(row => <tr key={JSON.stringify([row.menuId, row.channel, row.start])}>
          <td>{formatDate(row.start)}</td><td>{row.menuId}</td><td>{t(row.channel)}</td><td>{row.openDays}</td><td>{row.missingDays}</td><td>{row.stockoutDays}</td><td>{t(row.complete ? "Yes" : "No")}</td>
        </tr>)}</tbody>
      </table></TableScroll>
      <details className="panel-form"><summary>{t("Daily sales coverage")}</summary>
        <TableScroll label={t("Daily sales coverage")}><table>
          <thead><tr>{["Date", "Menu ID", "Channel", "Status", "Net units"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
          <tbody>{dataset.daily.slice(0, 21).map(row => <tr key={JSON.stringify([row.menuId, row.channel, row.date])}>
            <td>{formatDate(row.date)}</td><td>{row.menuId}</td><td>{t(row.channel)}</td><td>{t(row.status)}</td><td>{row.units ?? "—"}</td>
          </tr>)}</tbody>
        </table></TableScroll>
      </details>
    </Panel>}
    {dataset.features.length > 0 && <Panel title={t("Feature preview")}>
      <TableScroll label={t("Feature preview")}><table>
        <thead><tr>{["Target week", "Menu ID", "Channel", "Scenario", "Previous week units", "Daily average", "Holiday days", "Offer days"].map(label => <th key={label}>{t(label)}</th>)}
          {dataset.config.mode === "test" && <th>{t("Actual target units")}</th>}</tr></thead>
        <tbody>{dataset.features.slice(0, 12).map(row => <tr key={JSON.stringify([row.menuId, row.channel, row.start, row.scenario])}>
          <td>{formatDate(row.start)}</td><td>{row.menuId}</td><td>{t(row.channel)}</td><td>{t("split" in row ? row.split : row.scenario)}</td>
          <td>{row.lagWeek1 ?? "—"}</td><td>{row.meanDailyUnits ?? "—"}</td><td>{row.holidayDays}</td><td>{row.offerDays}</td>{"targetUnits" in row && <td>{row.targetUnits}</td>}
        </tr>)}</tbody>
      </table></TableScroll>
    </Panel>}
  </>;
}
