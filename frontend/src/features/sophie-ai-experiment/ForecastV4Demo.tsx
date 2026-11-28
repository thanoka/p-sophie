import { loadForecastV4Demo } from "./forecastV4DemoData";

// Standalone experiment component: deliberately not mounted in any application route.
export function ForecastV4Demo() {
  const { run, forecasts } = loadForecastV4Demo();
  return <section aria-label="Forecast V4 Historical/Synthetic Demo" style={{ fontFamily: "system-ui", padding: 24 }}>
    <h1>Forecast V4 — Historical/Synthetic Demo</h1>
    <p role="note">ข้อมูลสถานการณ์จำลอง ไม่ใช่ยอดพยากรณ์ปัจจุบัน ห้ามใช้กับ Inventory จริงปี 2026</p>
    <p>Model: {run.modelVersion} · As-of: {run.dataAsOfDate} · Horizon: {run.horizonWeeks} weeks</p>
    <p>Run: {run.runId} · {run.firstForecastWeek} – {run.forecastEndDate} · {forecasts.length} records</p>
    <div style={{ overflowX: "auto" }}><table cellPadding={8}>
      <caption>Historical/Synthetic Demo — menu sales units only</caption>
      <thead><tr><th scope="col">Menu SKU</th><th scope="col">Week start</th><th scope="col">Week end</th><th scope="col">Horizon</th><th scope="col">Forecast units</th></tr></thead>
      <tbody>{forecasts.map(point => <tr key={`${point.menuSkuId}:${point.weekStart}`}>
        <th scope="row">{point.menuSkuId}</th><td>{point.weekStart}</td><td>{point.weekEnd}</td>
        <td>{point.horizonWeek}</td><td>{point.forecastQuantity.toFixed(3)}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
