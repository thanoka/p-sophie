import type { VerifiedSchema } from "./supabaseForecastRepository";
import { dateOnly, type Row, type TableName } from "./supabaseDataAdapter";

export interface UniqueKeyEvidence {
  table: TableName;
  schema: "public";
  columns: readonly string[];
  constraintName: string;
  constraintType: "primary_key" | "unique_constraint";
  allColumnsNotNull: true;
  /** Trusted owner/export reference; never infer a DB constraint from sampled values. */
  schemaExportReference: string;
  verifiedAt: string;
}
export type SchemaEvidence = Partial<Record<TableName, UniqueKeyEvidence>>;
export function requireVerifiedPaginationKeys(schema: VerifiedSchema, evidence: SchemaEvidence, tables: readonly TableName[]) {
  for (const table of tables) {
    const metadata = schema[table], proof = evidence[table];
    if (!metadata || !metadata.uniqueKey.length || new Set(metadata.uniqueKey).size !== metadata.uniqueKey.length || metadata.uniqueKey.some(key => !metadata.columns.includes(key))) throw new Error(`Unverified pagination columns: ${table}`);
    if (!proof || proof.table !== table || proof.schema !== "public" || !["primary_key", "unique_constraint"].includes(proof.constraintType) || proof.allColumnsNotNull !== true || !proof.constraintName.trim() || !proof.schemaExportReference.trim() || JSON.stringify(proof.columns) !== JSON.stringify(metadata.uniqueKey)) throw new Error(`Authorized PK/Unique constraint evidence required: ${table}`);
    dateOnly(proof.verifiedAt);
    if (!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(proof.verifiedAt)) throw new Error("Constraint evidence needs offset-aware verification time");
  }
}
/** Only falsifies an assumed key; a passing bounded sample never verifies a constraint. */
export function rejectDuplicateSampleKeys(rows: readonly Row[], keys: readonly string[]) {
  if (!keys.length || new Set(keys).size !== keys.length) throw new Error("Unique ordering key required");
  const seen = new Set<string>();
  for (const row of rows) {
    const values = keys.map(key => { if (row[key] == null || !["string", "number"].includes(typeof row[key]) || (typeof row[key] === "number" && !Number.isFinite(row[key]))) throw new Error("Null/invalid pagination key"); return row[key]; });
    const encoded = JSON.stringify(values);
    if (seen.has(encoded)) throw new Error("Duplicate key in bounded sample; pagination is unsafe");
    seen.add(encoded);
  }
}
