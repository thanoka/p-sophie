import { adaptAdviceForMessenger, type AdviceCardKind, type MessengerAdviceCard, type MessengerAdviceSnapshot } from "./adviceMessengerAdapter";
import { dateOnly, text } from "./supabaseDataAdapter";

export type HistoryMode = "demo" | "simulation" | "live";
export type HistoryOrigin = { mode: "demo" | "live"; simulationId: null } | { mode: "simulation"; simulationId: string };
export type HistoryStatus = "viewed" | "acknowledged" | "approved" | "rejected";
export interface HistoryEvent {
  status: HistoryStatus;
  occurredAt: string;
  /** Null means no authenticated/operator identity was supplied. Never invent a user. */
  actor: string | null;
  reason: string | null;
}
export interface AdviceHistoryEntry {
  schemaVersion: "1.0.0";
  historyId: string;
  adviceId: string;
  adviceType: AdviceCardKind;
  forecastRunId: string;
  modelVersion: string;
  asOfDate: string;
  snapshotId: string;
  sourceType: "model" | "demo";
  mode: HistoryMode;
  simulationId: string | null;
  recordedAt: string;
  updatedAt: string;
  status: HistoryStatus;
  advice: MessengerAdviceCard;
  snapshot: MessengerAdviceSnapshot;
  events: HistoryEvent[];
}
export interface DemoHistoryStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export const demoHistoryStorageKey = "stocksophie-advice-history-demo-v1";
export function historyStorageKey(mode: HistoryMode, simulationId: string | null = null) {
  if (mode === "demo" && simulationId === null) return demoHistoryStorageKey;
  if (mode === "simulation" && simulationId) return `stocksophie-advice-history-simulation-v1:${encodeURIComponent(text(simulationId))}`;
  throw new Error("Live History cannot use browser persistence; valid simulation ID required for simulation storage");
}
const statuses: HistoryStatus[] = ["viewed", "acknowledged", "approved", "rejected"];
const kinds: AdviceCardKind[] = ["shortage", "surplus", "reorder", "warning", "data_quality"];
const nextStatuses: Record<HistoryStatus, HistoryStatus[]> = { viewed: ["acknowledged", "approved", "rejected"], acknowledged: ["approved", "rejected"], approved: [], rejected: [] };
export function historyTimestamp(value: string) {
  text(value); dateOnly(value);
  if (!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error("History timestamp must include timezone");
  return value;
}
function optionalText(value: string | null | undefined, max: number): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || value.trim().length > max) throw new Error("Invalid history actor/reason");
  return value.trim() || null;
}
function validateSnapshot(snapshot: MessengerAdviceSnapshot, mode: HistoryMode) {
  if (!snapshot || snapshot.schemaVersion !== "1.0.0" || !["en", "th"].includes(snapshot.locale)) throw new Error("Unsupported history snapshot");
  const result = snapshot.engineResult;
  if (!result || result.schemaVersion !== "1.0.0" || !["model", "demo"].includes(result.sourceType) || !["supabase", "fixture"].includes(result.dataSource)) throw new Error("Invalid history source");
  if ((mode !== "live") !== snapshot.demo || snapshot.demo !== (result.sourceType === "demo") || (mode === "live" && result.dataSource !== "supabase")) throw new Error("Demo/Simulation/Live History isolation violation");
  text(result.modelVersion); text(snapshot.forecastRunId); text(snapshot.inventorySnapshotId); historyTimestamp(snapshot.generatedAt);
  for (const value of [snapshot.asOfDate, snapshot.periodStart, snapshot.periodEnd]) if (dateOnly(value) !== value) throw new Error("Invalid history date");
  if (snapshot.analysisId !== result.analysisId || snapshot.generatedAt !== result.generatedAt || snapshot.asOfDate !== result.asOfDate || snapshot.forecastRunId !== result.forecastRunId || snapshot.inventorySnapshotId !== result.inventorySnapshotId || snapshot.periodStart !== result.periodStart || snapshot.periodEnd !== result.periodEnd) throw new Error("History provenance mismatch");
  const quantity = (value: unknown) => { if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER)) throw new Error("Invalid saved calculation quantity"); };
  for (const item of result.ingredients) {
    for (const value of [item.availableStock, item.demand.quantity, item.shortage.quantity, item.surplus.quantity, item.pendingPurchaseOrder.quantityBase, item.reorder.quantityBase, item.reorder.purchaseUnits, item.reorder.packSizeBase, item.reorder.minimumPurchaseUnits, item.reorder.leadDays, item.reorder.safetyDays, item.reorder.netShortage]) quantity(value);
    for (const part of item.demand.contributions) for (const value of [part.forecastQuantity, part.bomQuantity, part.ingredientQuantity]) { if (value === null) throw new Error("Missing saved contribution"); quantity(value); }
  }
  // Validate shape/identity against the existing adapter rather than inventing a second advice contract.
  const normalized = adaptAdviceForMessenger(result, snapshot.locale);
  if (snapshot.snapshotKey !== normalized.snapshotKey || !Array.isArray(snapshot.cards) || new Set(snapshot.cards.map(card => card.adviceId)).size !== snapshot.cards.length || JSON.stringify(snapshot.cards) !== JSON.stringify(normalized.cards)) throw new Error("Invalid history card snapshot");
}
function historyId(mode: HistoryMode, simulationId: string | null, adviceId: string) { return JSON.stringify(mode === "simulation" ? [mode, simulationId, adviceId] : [mode, adviceId]); }
function validateEntry(entry: AdviceHistoryEntry, mode: HistoryMode, simulationId: string | null) {
  validateSnapshot(entry.snapshot, mode);
  if (entry.schemaVersion !== "1.0.0" || entry.mode !== mode || entry.simulationId !== simulationId || entry.historyId !== historyId(mode, simulationId, entry.adviceId) || !kinds.includes(entry.adviceType) || !statuses.includes(entry.status)) throw new Error("Invalid history entry or execution namespace");
  const card = entry.snapshot.cards.find(card => card.adviceId === entry.adviceId);
  if (!card || JSON.stringify(card) !== JSON.stringify(entry.advice) || entry.adviceType !== card.kind || entry.forecastRunId !== entry.snapshot.forecastRunId || entry.modelVersion !== entry.snapshot.engineResult.modelVersion || entry.asOfDate !== entry.snapshot.asOfDate || entry.snapshotId !== entry.snapshot.inventorySnapshotId || entry.sourceType !== entry.snapshot.engineResult.sourceType) throw new Error("History entry provenance mismatch");
  if (!Array.isArray(entry.events) || !entry.events.length || entry.events[0].status !== "viewed") throw new Error("Missing history audit trail");
  let previous: HistoryEvent | undefined;
  for (const event of entry.events) {
    historyTimestamp(event.occurredAt);
    if (!statuses.includes(event.status) || optionalText(event.actor, 200) !== event.actor || optionalText(event.reason, 500) !== event.reason) throw new Error("Invalid audit event");
    if (previous && (!nextStatuses[previous.status].includes(event.status) || Date.parse(event.occurredAt) < Date.parse(previous.occurredAt))) throw new Error("Invalid audit transition/time");
    previous = event;
  }
  if (entry.recordedAt !== entry.events[0].occurredAt || entry.updatedAt !== previous!.occurredAt || entry.status !== previous!.status) throw new Error("History summary does not match audit events");
}
export interface HistoryFilter { status?: HistoryStatus; adviceType?: AdviceCardKind; forecastRunId?: string; sort?: "newest" | "oldest" }
/** Storage-neutral async port. A future Supabase implementation must enforce the
 * same namespace/idempotency rules and server-authenticated audit writes. */
export interface AdviceHistoryRepository {
  readonly mode: HistoryMode;
  readonly simulationId: string | null;
  list(filter?: HistoryFilter): Promise<AdviceHistoryEntry[]>;
  create(snapshot: MessengerAdviceSnapshot, adviceId: string, occurredAt: string, actor?: string | null, origin?: HistoryOrigin): Promise<AdviceHistoryEntry>;
  transition(adviceId: string, status: HistoryStatus, occurredAt: string, reason?: string | null, actor?: string | null): Promise<AdviceHistoryEntry>;
}
/** Local demo or memory only. No SDK, database, network, migration or order side effects. */
export function createAdviceHistoryRepository(mode: HistoryMode, storage?: DemoHistoryStorage, simulationId: string | null = null) {
  if (!["demo", "simulation", "live"].includes(mode) || (mode === "simulation" ? !simulationId || text(simulationId) !== simulationId : simulationId !== null)) throw new Error("Explicit valid execution mode/simulation ID required");
  if (storage && mode === "live") throw new Error("Browser storage is demo-only or simulation-only; Live uses memory in this phase");
  const storageKey = storage ? historyStorageKey(mode, simulationId) : null;
  let memory: AdviceHistoryEntry[] = [];
  function read(): AdviceHistoryEntry[] {
    let rows = memory;
    if (storage) {
      const serialized = storage.getItem(storageKey!);
      if (serialized === null) rows = [];
      else { const payload = JSON.parse(serialized); if (payload.schemaVersion !== "1.0.0" || payload.mode !== mode || (payload.simulationId ?? null) !== simulationId || !Array.isArray(payload.entries)) throw new Error("Invalid History storage namespace; existing data was preserved"); rows = payload.entries; }
    }
    const seen = new Set<string>();
    // Backward-compatible read of existing v1 Demo entries, without rewriting or deleting them.
    rows = rows.map(row => mode === "demo" && row.mode === "demo" && row.simulationId === undefined ? { ...row, simulationId: null } : row);
    for (const row of rows) { validateEntry(row, mode, simulationId); if (seen.has(row.adviceId)) throw new Error("Duplicate stored Advice ID"); seen.add(row.adviceId); }
    return structuredClone(rows);
  }
  function write(rows: AdviceHistoryEntry[]) {
    // Persist before changing memory: quota/permission failures never report a successful save.
    if (storage) storage.setItem(storageKey!, JSON.stringify({ schemaVersion: "1.0.0", mode, simulationId, entries: rows }));
    memory = structuredClone(rows);
  }
  return {
    mode,
    simulationId,
    list(filter: HistoryFilter = {}) {
      if (filter.status && !statuses.includes(filter.status)) throw new Error("Invalid History status filter");
      if (filter.adviceType && !kinds.includes(filter.adviceType)) throw new Error("Invalid History type filter");
      if (filter.sort && !["newest", "oldest"].includes(filter.sort)) throw new Error("Invalid History sorting");
      const direction = filter.sort === "oldest" ? 1 : -1;
      return read().filter(row => (!filter.status || row.status === filter.status) && (!filter.adviceType || row.adviceType === filter.adviceType) && (!filter.forecastRunId || row.forecastRunId === filter.forecastRunId)).sort((a, b) => direction * (Date.parse(a.recordedAt) - Date.parse(b.recordedAt)) || a.adviceId.localeCompare(b.adviceId));
    },
    create(snapshot: MessengerAdviceSnapshot, adviceId: string, occurredAt: string, actor: string | null = null, origin: HistoryOrigin = { mode: "demo", simulationId: null }) {
      if (origin.mode !== mode || origin.simulationId !== simulationId) throw new Error("Explicit History origin must match repository namespace; no inferred promotion to Simulation/Live");
      validateSnapshot(snapshot, mode); historyTimestamp(occurredAt); const operator = optionalText(actor, 200);
      const advice = snapshot.cards.find(card => card.adviceId === adviceId);
      if (!advice) throw new Error("Advice ID not present in supplied snapshot");
      const rows = read(), existing = rows.find(row => row.adviceId === adviceId);
      if (existing) return existing; // Preserve first saved computation and decision; never overwrite with a rerender.
      const entry: AdviceHistoryEntry = { schemaVersion: "1.0.0", historyId: historyId(mode, simulationId, adviceId), adviceId, adviceType: advice.kind, forecastRunId: snapshot.forecastRunId, modelVersion: snapshot.engineResult.modelVersion, asOfDate: snapshot.asOfDate, snapshotId: snapshot.inventorySnapshotId, sourceType: snapshot.engineResult.sourceType, mode, simulationId, recordedAt: occurredAt, updatedAt: occurredAt, status: "viewed", advice: structuredClone(advice), snapshot: structuredClone(snapshot), events: [{ status: "viewed", occurredAt, actor: operator, reason: null }] };
      validateEntry(entry, mode, simulationId); write([...rows, entry]); return structuredClone(entry);
    },
    transition(adviceId: string, status: HistoryStatus, occurredAt: string, reason?: string | null, actor: string | null = null) {
      if (!statuses.includes(status)) throw new Error("Invalid History status");
      historyTimestamp(occurredAt); const note = optionalText(reason, 500), operator = optionalText(actor, 200);
      const rows = read(), entry = rows.find(row => row.adviceId === adviceId);
      if (!entry) throw new Error("History entry not found");
      if (entry.status === status) return entry; // Idempotent retry, never duplicate audit events.
      if (!nextStatuses[entry.status].includes(status)) throw new Error("History decision is final; invalid status transition");
      if (Date.parse(occurredAt) < Date.parse(entry.updatedAt)) throw new Error("History time cannot go backwards");
      entry.events.push({ status, occurredAt, actor: operator, reason: note }); entry.status = status; entry.updatedAt = occurredAt;
      validateEntry(entry, mode, simulationId); write(rows); return structuredClone(entry);
    },
  };
}

/** Adapts the existing tested local repository; no second History system. */
export function asAsyncAdviceHistoryRepository(local: ReturnType<typeof createAdviceHistoryRepository>): AdviceHistoryRepository {
  return { mode: local.mode, simulationId: local.simulationId,
    list: async filter => local.list(filter),
    create: async (snapshot, adviceId, occurredAt, actor, origin) => local.create(snapshot, adviceId, occurredAt, actor, origin),
    transition: async (adviceId, status, occurredAt, reason, actor) => local.transition(adviceId, status, occurredAt, reason, actor),
  };
}
