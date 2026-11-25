"use client";
import { useEffect, useState } from "react";
import { Panel, TableScroll } from "../../components/ui";
import { useLanguage } from "../../lib/language";
import { dateOnly } from "../sophie-ai-experiment/supabaseDataAdapter";
import type { PosHistory } from "./pos-history";
export function LivePosHistory() {
  const { language } = useLanguage();
  const [data, setData] = useState<PosHistory | null>(null), [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0), [day, setDay] = useState("");
  useEffect(() => {
    const controller = new AbortController(); setData(null); setError("");
    void (async () => {
      try {
        const response = await fetch("/api/pos/history/", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw Error(response.status === 401 ? "AUTHENTICATION_REQUIRED" : response.status === 403 ? "PERMISSION_DENIED" : "POS_READ_FAILED");
        const payload = await response.json() as PosHistory;
        if (payload.source !== "supabase" || payload.complete !== false || !Array.isArray(payload.rows)) throw Error("INVALID_RESPONSE");
        if (!controller.signal.aborted) setData(payload);
      } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "POS_READ_FAILED"); }
    })(); return () => controller.abort();
  }, [refresh]);
  const rows = data?.rows.filter(row => !day || dateOnly(row.soldAt) === day) ?? [];
  const locale = language === "th" ? "th-TH" : "en-GB";
  const time = (value: string) => new Intl.DateTimeFormat(locale, { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "medium" }).format(new Date(value));
  return <Panel title="Supabase POS history - READ ONLY" actions={<button type="button" className="button" onClick={() => setRefresh(n => n + 1)}>Refresh</button>}>
    <div className="panel-form form-stack">
      <p className="notice">RLS-visible preview of up to 100 latest source rows. No pagination: POS unique key is not verified. This is not complete history or Forecast input.</p>
      <p>Raw recorded quantities only. Units, cancellation/refund semantics and net revenue are not verified. No net totals are calculated. Demo records stay separate.</p>
      <label className="field"><span>Filter this preview by Bangkok date</span><input type="date" value={day} onChange={event => setDay(event.target.value)} /></label>
      {error && <p role="alert" className="notice warning">{error} - No Demo fallback. Sign in or check read permissions, then retry.</p>}
      {!data && !error && <p role="status">Loading Supabase history...</p>}
      {data && <>
        <p>Read as of: {time(data.asOf)} - Asia/Bangkok</p>
        <p role="status">Rows sampled / future excluded / invalid or unknown timestamp excluded: {data.sampledRows} / {data.excludedFuture} / {data.invalidRows}{data.truncated ? " - More source rows exist; preview coverage is incomplete." : ""}</p>
        {!rows.length ? <p>No visible matching rows in this preview. This does not prove the table is empty.</p> : <TableScroll label="Supabase POS preview"><table><thead><tr><th>Bangkok time</th><th>Menu SKU</th><th>Raw quantity (unit unverified)</th><th>Promotion ID</th></tr></thead><tbody>{rows.map((row, index) => <tr key={index}><td>{time(row.soldAt)}</td><td>{row.menuSkuId}</td><td className="numeric">{new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(row.quantity)}</td><td>{row.promotionId ?? "-"}</td></tr>)}</tbody></table></TableScroll>}
      </>}
    </div>
  </Panel>;
}
