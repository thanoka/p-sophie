"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "../../lib/language";
import { SimulationForecastPanel } from "./SimulationForecastPanel";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import styles from "./simulation-panel.module.css";

export type ForecastViewSource = "workspace" | "simulation";
export function forecastSource(value: string | string[] | undefined): ForecastViewSource {
  return value === "simulation" ? "simulation" : "workspace";
}
export function forecastSourceKey(key: string, current: ForecastViewSource): ForecastViewSource | null {
  if (key === "Home") return "workspace";
  if (key === "End") return "simulation";
  return key === "ArrowLeft" || key === "ArrowRight" ? current === "workspace" ? "simulation" : "workspace" : null;
}

function WorkspaceSourceNote() {
  const { forecast, window, horizon } = useSharedAnalysis();
  const { language } = useLanguage();
  return <p className={styles.sourceNote}>WORKSPACE DEMO · {forecast.kind === "pos" ? "Imported workspace POS · recent daily average" : "Original sample projections"} · {language === "th" ? "วันอ้างอิง" : "As-of"}: {forecast.dates[5]} · {window.from} – {window.to} · {horizon} {language === "th" ? "วัน" : "days"} · {forecast.items.length} {language === "th" ? "รหัสเมนู (ก่อนกรอง)" : "menu IDs before filters"}.
    {forecast.kind === "pos" && <> {language === "th" ? "ประวัติที่ใช้" : "History used"}: {forecast.start} – {forecast.end} ({forecast.days} days).</>}
    {" "}{language === "th" ? "หน่วยเมนู ไม่ใช่ Python V4 หรือ Supabase Live" : "Menu units. Not Python V4 or Supabase Live."}</p>;
}

/** Presentation selection only: neither source feeds or overwrites the other. */
export function ForecastSourceView({ initialSource = "workspace", children }: { initialSource?: ForecastViewSource; children: ReactNode }) {
  const { language } = useLanguage();
  const c = (en: string, th: string) => language === "th" ? th : en;
  const [source, setSource] = useState(initialSource);
  const [visitedSimulation, setVisitedSimulation] = useState(initialSource === "simulation");
  const tabs = useRef<Partial<Record<ForecastViewSource, HTMLButtonElement>>>({});
  useEffect(() => {
    setSource(initialSource);
    if (initialSource === "simulation") setVisitedSimulation(true);
  }, [initialSource]);
  useEffect(() => {
    const restore = () => {
      const next = forecastSource(new URLSearchParams(window.location.search).get("source") ?? undefined);
      setSource(next); if (next === "simulation") setVisitedSimulation(true);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function choose(next: ForecastViewSource) {
    setSource(next); if (next === "simulation") setVisitedSimulation(true);
    const url = new URL(window.location.href);
    if (next === "simulation") url.searchParams.set("source", next); else url.searchParams.delete("source");
    window.history.replaceState(null, "", url);
  }
  return <div className={styles.sourceView}>
    <div className={styles.sourceRail}>
      <div className="segmented" role="tablist" aria-label={c("Forecast data source", "แหล่งข้อมูลพยากรณ์")}>
        {(["workspace", "simulation"] as const).map(value => <button key={value} type="button" role="tab" id={`forecast-source-${value}`} aria-controls={`forecast-panel-${value}`} aria-selected={source === value} aria-pressed={source === value} tabIndex={source === value ? 0 : -1} ref={element => { tabs.current[value] = element ?? undefined; }} onClick={() => choose(value)} onKeyDown={event => {
          const next = forecastSourceKey(event.key, value);
          if (next) { event.preventDefault(); choose(next); tabs.current[next]?.focus(); }
        }}>{value === "workspace" ? c("Workspace · DEMO", "เวิร์กสเปซ · DEMO") : "LightGBM V4 · SIMULATION"}</button>)}
      </div>
      <span>{c("Sources have different dates, menus and methods. Totals are not directly comparable.", "ข้อมูลแต่ละแหล่งต่างช่วงเวลา เมนู และวิธีคำนวณ จึงเทียบยอดตรงกันไม่ได้")}</span>
    </div>
    <section id="forecast-panel-workspace" role="tabpanel" aria-labelledby="forecast-source-workspace" hidden={source !== "workspace"} className={styles.sourcePanel}>
      <WorkspaceSourceNote />
      {children}
    </section>
    <section id="forecast-panel-simulation" role="tabpanel" aria-labelledby="forecast-source-simulation" hidden={source !== "simulation"} className={styles.sourcePanel}>
      {visitedSimulation && <SimulationForecastPanel forecastPage />}
    </section>
  </div>;
}
