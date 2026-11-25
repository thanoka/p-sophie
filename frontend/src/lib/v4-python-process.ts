import "server-only";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import type { ForecastV4ModelInput } from "../features/sophie-ai-experiment/forecastV4Model";
import type { LocalV4Origin, LocalV4Output } from "../features/sophie-ai-experiment/localV4Inference";

/** Local Node runtime only. No shell, HTTP listener, browser model or credentials.
 * Call only through executeAuthenticatedLocalV4 with server-owned preparation. */
export async function predictWithLocalPython(input: ForecastV4ModelInput, origin: LocalV4Origin, signal?: AbortSignal): Promise<LocalV4Output> {
  return runPython([], JSON.stringify(input), origin, signal);
}

/** Fixed approved archive replay. No browser-supplied paths, features or Live mode. */
export async function predictReferenceSimulation(weeks: number, runId: string, signal?: AbortSignal) {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 8 || !/^[A-Za-z0-9_.:-]{1,120}$/.test(runId)) throw Error("INVALID_SIMULATION_REQUEST");
  return runPython(["--reference", "--weeks", String(weeks), "--run-id", runId, "--compare-colab", "--with-advice-sources"], "", "historical_simulation", signal);
}

async function runPython(args: string[], json: string, origin: LocalV4Origin, signal?: AbortSignal): Promise<LocalV4Output> {
  const projectRoot = resolve(process.cwd(), ".."); // Next.js runs from frontend/.
  const python = process.env.STOCKSOPHIE_PYTHON ?? resolve(projectRoot, "backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  const assets = process.env.STOCKSOPHIE_V4_ASSETS_DIR ?? resolve(homedir(), "Downloads");
  if (!isAbsolute(python) || !isAbsolute(assets)) throw new Error("ABSOLUTE_LOCAL_RUNTIME_PATHS_REQUIRED");
  if (Buffer.byteLength(json) > 2_000_000) throw new Error("BOUNDED_MODEL_INPUT_REQUIRED");
  const childEnvironment: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV ?? "development" };
  for (const name of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "USERPROFILE", "HOME", "LOCALAPPDATA"]) {
    if (process.env[name]) childEnvironment[name] = process.env[name];
  }
  childEnvironment.PYTHONIOENCODING = "utf-8";
  return new Promise((done, fail) => {
    // External local installation: do not trace/bundle .venv, archives or the project tree.
    const child = spawn(/* turbopackIgnore: true */ python, [resolve(projectRoot, "backend/run_v4.py"), "--assets-dir", assets, "--origin", origin, ...args], {
      cwd: projectRoot, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: childEnvironment,
    });
    let stdout = "", bytes = 0, settled = false;
    const finish = (error?: Error, output?: LocalV4Output) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener("abort", abort);
      if (error) { child.kill(); fail(error); } else done(output!);
    };
    const abort = () => finish(new Error("LOCAL_INFERENCE_ABORTED"));
    const timer = setTimeout(() => finish(new Error("LOCAL_INFERENCE_TIMEOUT")), 300_000);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.on("error", () => finish(new Error("LOCAL_PYTHON_RUNTIME_UNAVAILABLE")));
    child.stdin.on("error", () => finish(new Error("LOCAL_INFERENCE_INPUT_FAILED")));
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 1_000_000) finish(new Error("LOCAL_INFERENCE_OUTPUT_LIMIT")); else stdout += chunk;
    });
    // Drain diagnostics without logging raw rows, paths, environment or secrets.
    child.stderr.resume();
    child.on("close", code => {
      if (code !== 0) return finish(new Error("LOCAL_INFERENCE_FAILED"));
      try {
        const result = JSON.parse(stdout);
        if (result.error) throw new Error("Invalid prediction");
        finish(undefined, result as LocalV4Output);
      } catch { finish(new Error("INVALID_PYTHON_RESPONSE")); }
    });
    child.stdin.end(json);
  });
}
