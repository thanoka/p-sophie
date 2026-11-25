import "server-only";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dateOnly } from "@/features/sophie-ai-experiment/supabaseDataAdapter";
import { dailyIngredientNeeds } from "./daily-ingredient-needs";
import type { DailyForecastResult } from "./daily-forecast-contract";

// Owner confirmation in this conversation: existing POS contains no cancellations/refunds.
// Negative quantities still stop training rather than silently removing new refunds.
const noCancellationsConfirmed = true;
const running = new Set<string>();
const root = process.env.STOCKSOPHIE_DAILY_STORAGE_DIR ? resolve(process.env.STOCKSOPHIE_DAILY_STORAGE_DIR) : resolve(process.cwd(), "../backend/runs/daily");
function ownerDirectory(owner: string) {
  if (!/^[a-f0-9-]{36}$/i.test(owner)) throw Error("INVALID_FORECAST_OWNER");
  return resolve(root, owner);
}
export async function readDailyForecast(owner: string): Promise<DailyForecastResult | null> {
  try { return JSON.parse(await readFile(resolve(ownerDirectory(owner), "latest.json"), "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

type Row = Record<string, unknown>;
async function readRows(client: SupabaseClient, table: string, columns: string, order: string[], signal: AbortSignal, cutoff?: string): Promise<Row[]> {
  const rows: Row[] = [];
  async function page(offset: number) {
    let query = client.from(table).select(columns, { count: "exact" });
    if (cutoff) query = query.lt("Order_DateTime", cutoff);
    for (const column of order) query = query.order(column, { ascending: true });
    const response = await query.range(offset, offset + 999).abortSignal(signal);
    if (response.error) throw Error(`DATABASE_READ_FAILED:${table}`);
    if (response.count === null || !Array.isArray(response.data)) throw Error(`INCOMPLETE_DATABASE_READ:${table}`);
    return { count: response.count, rows: response.data as unknown as Row[] };
  }
  const first = await page(0), expected = first.count;
  if (expected > 500_000) throw Error("DATABASE_ROW_LIMIT_EXCEEDED");
  rows.push(...first.rows);
  // Read independent pages in bounded batches. Keep the original page order.
  for (let offset = 1000; offset < expected; offset += 8000) {
    const pages = await Promise.all(Array.from({ length: Math.min(8, Math.ceil((expected - offset) / 1000)) }, (_, index) => page(offset + index * 1000)));
    for (const result of pages) {
      if (result.count !== expected) throw Error("DATABASE_CHANGED_DURING_READ_RETRY");
      rows.push(...result.rows);
    }
  }
  if (rows.length !== expected) throw Error(`INCOMPLETE_DATABASE_READ:${table}`);
  return rows;
}

function train(rows: Row[], asOfDate: string, horizonDays: number, artifactDirectory: string, signal: AbortSignal) {
  const project = resolve(process.cwd(), "..");
  const python = process.env.STOCKSOPHIE_PYTHON ?? resolve(project, "backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  if (!isAbsolute(python)) throw Error("ABSOLUTE_PYTHON_PATH_REQUIRED");
  return new Promise<DailyForecastResult>((done, fail) => {
    const processHandle = spawn(python, [resolve(project, "backend/run_daily.py"), "--output-dir", artifactDirectory], { windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", size = 0, settled = false;
    const finish = (error?: Error, result?: DailyForecastResult) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal.removeEventListener("abort", abort);
      if (error) { processHandle.kill(); fail(error); } else done(result!);
    };
    const abort = () => finish(Error("DAILY_FORECAST_ABORTED"));
    const timer = setTimeout(() => finish(Error("DAILY_FORECAST_TIMEOUT")), 300_000);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    processHandle.on("error", () => finish(Error("PYTHON_RUNTIME_UNAVAILABLE")));
    processHandle.stdin.on("error", () => finish(Error("DAILY_INPUT_FAILED")));
    processHandle.stdout.setEncoding("utf8");
    processHandle.stdout.on("data", chunk => { size += Buffer.byteLength(chunk); if (size > 4_000_000) finish(Error("DAILY_OUTPUT_TOO_LARGE")); else stdout += chunk; });
    processHandle.stderr.resume();
    processHandle.on("close", code => {
      try {
        const result = JSON.parse(stdout);
        if (code !== 0 || result.error) return finish(Error(typeof result.error === "string" && /^[A-Z_0-9]+$/.test(result.error) ? result.error : "DAILY_TRAINING_FAILED"));
        if (result.schemaVersion !== "daily-1" || result.asOfDate !== asOfDate || !Array.isArray(result.predictions) || result.predictions.length !== result.menuCount * horizonDays) throw Error();
        finish(undefined, result);
      } catch { finish(Error("INVALID_DAILY_MODEL_RESPONSE")); }
    });
    processHandle.stdin.end(JSON.stringify({ rows, asOfDate, horizonDays, noCancellationsConfirmed }));
  });
}

export async function runDailyForecast(client: SupabaseClient, owner: string, horizonDays: number, requestSignal: AbortSignal) {
  if (!Number.isInteger(horizonDays) || horizonDays < 1 || horizonDays > 56) throw Error("DAILY_HORIZON_1_TO_56_REQUIRED");
  const directory = ownerDirectory(owner);
  if (running.has(owner)) throw Error("DAILY_FORECAST_BUSY");
  running.add(owner);
  try {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(360_000)]);
    const today = dateOnly(new Date());
    // The DB contains future reference records. Select only instants available now.
    const rows = await readRows(client, "POS", '"Order_DateTime","Invoice_Key","Menu_SKU_ID","Quantity","Order_Type","Promotion_ID"', ["Order_DateTime", "Invoice_Key", "Menu_SKU_ID", "Quantity", "Order_Type", "Promotion_ID"], signal, new Date().toISOString());
    if (!rows.length) throw Error("NO_DATABASE_SALES_AVAILABLE");
    const asOfDate = rows.reduce((latest, row) => { const day = dateOnly(row.Order_DateTime); return day > latest ? day : latest; }, "");
    const runId = randomUUID();
    const artifactDirectory = resolve(directory, runId);
    const result = await train(rows, asOfDate, horizonDays, artifactDirectory, signal);
    const warnings = [...result.warnings];
    if (asOfDate === today) warnings.push("Today's sales may be incomplete. This run uses only transactions available at run time.");
    if (asOfDate < today) warnings.push(`Latest database sales are from ${asOfDate}; no missing days have been invented.`);
    let ingredients: DailyForecastResult["ingredients"] = [];
    try {
      const [bom, masters, stock] = await Promise.all([
        readRows(client, "BOM", '"Menu_SKU_ID","Ingredient_SKU_ID","Quantity","UOM"', ["Menu_SKU_ID", "Ingredient_SKU_ID"], signal),
        readRows(client, "SKU_Master", '"SKU_ID","SKU_Name","Base_Unit","Supplier_Name","Cost_Per_Base_Unit"', ["SKU_ID"], signal),
        readRows(client, "SKU", '"Date","SKU_ID","Closing_Stock","Base_Unit"', ["Date", "SKU_ID"], signal),
      ]);
      const needs = dailyIngredientNeeds(result.predictions, bom, masters, stock, asOfDate);
      ingredients = needs.ingredients; warnings.push(...needs.warnings);
    } catch { warnings.push("Ingredient source reads failed. Purchase quantities are unavailable."); }
    const completed: DailyForecastResult = { ...result, runId, generatedAt: new Date().toISOString(), warnings, ingredients };
    await mkdir(directory, { recursive: true });
    await writeFile(resolve(artifactDirectory, "result.json"), JSON.stringify(completed));
    const temporary = resolve(directory, `latest-${runId}.json`);
    await writeFile(temporary, JSON.stringify(completed));
    await rename(temporary, resolve(directory, "latest.json"));
    return completed;
  } finally { running.delete(owner); }
}
