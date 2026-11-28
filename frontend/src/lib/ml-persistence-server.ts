import "server-only";
import { prepareForecastPersistenceRows } from "../features/sophie-ai-experiment/mlForecastPersistence";
import { validatePreparedRows,type PreparedWeeklyRow } from "../features/sophie-ai-experiment/mlPersistenceContract";
interface TrustedWriter { from(table:"prepared_data"):{insert(rows:readonly PreparedWeeklyRow[]):PromiseLike<{error:unknown}>} }
/** No credentials created here. This adapter is NOT exposed through a browser/API route.
 * Caller must supply an approved server-only writer and verify authenticated owner.
 * Database deployment verification deliberately defaults to false.
 */
export async function persistPreparedData(options:{writer:TrustedWriter;rows:readonly PreparedWeeklyRow[];
  featureOrder:readonly string[];verifiedOwnerId:string;deploymentVerified?:boolean}) {
  if(options.deploymentVerified!==true)throw Error("ML_SCHEMA_AND_WRITER_NOT_APPROVED");
  validatePreparedRows(options.rows,options.featureOrder);
  if(options.rows.some(r=>r.owner_id!==options.verifiedOwnerId))throw Error("OWNER_MISMATCH");
  const result=await options.writer.from("prepared_data").insert(options.rows);
  if(result.error)throw Error("PREPARED_INSERT_REJECTED_NO_OVERWRITE");
  return {rows:options.rows.length,preparationRunId:options.rows[0].preparation_run_id};
}
// Forecast output writes intentionally require a separately validated model run;
// current V4 Simulation artifact cannot be published as leakage-safe Live output.

interface TrustedForecastWriter { from(table:"ml_data"):{insert(rows:readonly Record<string,unknown>[]):PromiseLike<{error:unknown}>} }
export async function persistForecastOutput(options:import("../features/sophie-ai-experiment/mlForecastPersistence").ForecastPersistencePreparation & {
 writer:TrustedForecastWriter; deploymentVerified?:boolean;
}) {
 if(options.deploymentVerified!==true)throw Error("ML_SCHEMA_AND_WRITER_NOT_APPROVED");
 const rows=prepareForecastPersistenceRows(options);
 const result=await options.writer.from("ml_data").insert(rows);
 if(result.error)throw Error("FORECAST_INSERT_REJECTED_NO_OVERWRITE");
 return {rows:rows.length,runId:options.forecast.run.runId};
}
