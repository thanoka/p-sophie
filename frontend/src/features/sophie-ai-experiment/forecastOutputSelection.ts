"use client";
import { useSyncExternalStore } from "react";

export type ForecastOutputMode = "demo" | "simulation" | "live";
let mode: ForecastOutputMode = "simulation";
const listeners = new Set<() => void>();
export function selectForecastOutputMode(next: ForecastOutputMode) {
  if (!["demo", "simulation", "live"].includes(next)) throw Error("INVALID_FORECAST_SOURCE");
  mode = next; listeners.forEach(listener => listener());
}
export function getForecastOutputMode() { return mode; }
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
/** Session selection shared by the existing output page and Messenger. No data fallback. */
export function useForecastOutputMode(serverMode: ForecastOutputMode = "simulation") {
  return [useSyncExternalStore(subscribe, getForecastOutputMode, () => serverMode), selectForecastOutputMode] as const;
}
