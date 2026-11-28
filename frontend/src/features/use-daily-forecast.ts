"use client";
import { useEffect, useSyncExternalStore } from "react";
import { getSupabaseClient } from "@/lib/supabase";
import type { DailyForecastResult } from "@/lib/daily-forecast-contract";

type State = { result: DailyForecastResult | null; activity: "loading" | "running" | null; error: string | null };
const empty: State = { result: null, activity: null, error: null };
let state = empty, refreshPromise: Promise<void> | null = null, generation = 0;
let accountId: string | null | undefined;
const listeners = new Set<() => void>();
function publish(next: State) { state = next; listeners.forEach(listener => listener()); }
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function clear() { generation++; refreshPromise = null; publish(empty); }
async function load(horizonDays?: number) {
  if (refreshPromise) return refreshPromise;
  const current = generation;
  publish({ ...state, activity: horizonDays === undefined ? "loading" : "running", error: null });
  refreshPromise = (async () => {
    try {
      const response = await fetch("/api/forecast-data/daily/", { method: horizonDays === undefined ? "GET" : "POST", cache: "no-store",
        ...(horizonDays === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ horizonDays }) }) });
      const body = await response.json();
      if (!response.ok) throw Error(body.error ?? "DAILY_FORECAST_UNAVAILABLE");
      if (current === generation) publish({ result: body.result, activity: null, error: null });
    } catch (error) {
      if (current === generation) publish({ ...state, activity: null, error: error instanceof Error ? error.message : "DAILY_FORECAST_UNAVAILABLE" });
    } finally { if (current === generation) refreshPromise = null; }
  })();
  return refreshPromise;
}
export function useDailyForecast() {
  const value = useSyncExternalStore(subscribe, () => state, () => empty);
  useEffect(() => {
    void load();
    const { data } = getSupabaseClient().auth.onAuthStateChange((_event, session) => {
      const nextId = session?.user.id ?? null;
      if (accountId === nextId) return;
      if (accountId !== undefined || nextId === null) clear();
      accountId = nextId;
      if (nextId !== null) void load();
    });
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refresh);
    return () => { data.subscription.unsubscribe(); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  return { ...value, loading: value.activity !== null, run: (days: number) => load(days), refresh: () => load() };
}
