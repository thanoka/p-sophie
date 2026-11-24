"use client";
import { useEffect, useSyncExternalStore } from "react";
import { getSupabaseClient } from "../../lib/supabase";
import type { SimulationResult } from "./referenceSimulation";

type State = { result: SimulationResult | null; loading: boolean; error: string | null; weeks: number };
const empty: State = { result: null, loading: false, error: null, weeks: 8 };
let state = empty, owner: string | null = null, generation = 0;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();
function publish(next: State) { state = next; listeners.forEach(notify => notify()); }
function clear() { generation++; controller?.abort(); controller = null; owner = null; publish(empty); }
function subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; }

/** Session memory only; shared by the simulation Forecast and existing Messenger. */
export function useSimulationForecast() {
  const value = useSyncExternalStore(subscribe, () => state, () => empty);
  useEffect(() => {
    let active = true;
    try {
      const auth = getSupabaseClient().auth;
      const subscription = auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || owner && owner !== session?.user.id) clear();
      }).data.subscription;
      void auth.getUser().then(({ data, error }) => { if (active && (error || !data.user || owner && owner !== data.user.id)) clear(); }).catch(() => { if (active) clear(); });
      return () => { active = false; subscription.unsubscribe(); };
    } catch { clear(); }
  }, []);
  async function run(weeks: number) {
    if (state.loading) return;
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 8) throw Error("INVALID_SIMULATION_HORIZON");
    const request = ++generation;
    publish({ result: null, loading: true, error: null, weeks });
    try {
      const auth = getSupabaseClient().auth;
      const identity = await auth.getUser();
      if (identity.error || !identity.data.user) throw Error("AUTHENTICATION_REQUIRED");
      if (request !== generation) return;
      owner = identity.data.user.id; controller = new AbortController();
      const response = await fetch("/api/forecast-data/simulation/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ weeks }), cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(310000)]) });
      if (!response.ok) throw Error(response.status === 401 ? "AUTHENTICATION_REQUIRED" : response.status === 429 ? "SIMULATION_BUSY" : "SIMULATION_INFERENCE_UNAVAILABLE");
      const result = await response.json() as SimulationResult;
      if (result.mode !== "simulation" || result.sourceLabel !== "SIMULATION" || result.origin !== "historical_simulation" || result.liveEnabled !== false || result.forecast?.run.horizonWeeks !== weeks || result.forecast.forecasts.length !== 43 * weeks) throw Error("INVALID_SIMULATION_RESPONSE");
      if (result.advice && (result.advice.forecastRunId !== result.forecast.run.runId || result.advice.asOfDate !== result.forecast.run.dataAsOfDate)) throw Error("INVALID_SIMULATION_RESPONSE");
      if (request === generation) publish({ result, loading: false, error: null, weeks });
    } catch (error) {
      if (request === generation) publish({ result: null, loading: false, weeks, error: error instanceof Error && ["AUTHENTICATION_REQUIRED", "SIMULATION_BUSY", "INVALID_SIMULATION_RESPONSE"].includes(error.message) ? error.message : "SIMULATION_INFERENCE_UNAVAILABLE" });
    }
  }
  function setWeeks(weeks: number) {
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 8) throw Error("INVALID_SIMULATION_HORIZON");
    if (!state.loading) publish({ ...state, weeks });
  }
  return { ...value, run, setWeeks };
}
