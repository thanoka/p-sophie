import { isDate } from "./demo";
import { csvRows, normalizeChannel, type ImportIssue, type SaleLine } from "./pos";

export const contextColumns = ["type", "date", "end_date", "known_on", "menu_id", "channel", "value", "offer_id", "start_time", "end_time", "conditions"] as const;
const availabilityStates = ["open", "closed", "stockout", "missing"] as const;

type Scope = { date: string; knownOn: string; menuId: string; channel: string };
export type ContextRow = Scope & (
  | { type: "availability"; status: typeof availabilityStates[number] }
  | { type: "holiday"; name: string }
  | { type: "offer"; id: string; end: string; startTime: string; endTime: string; conditions: string; offered: boolean }
);

export type SourceInput = {
  id: string;
  name: string;
  importedAt: string;
  schemaVersion: number;
  original: Blob;
  issues: ImportIssue[];
  duplicates: number;
} & ({ kind: "pos"; records: SaleLine[] } | { kind: "context"; records: ContextRow[] });

export async function sourceMetadata(file: File) {
  const original = new Blob([await file.arrayBuffer()], { type: file.type || "text/csv" });
  return { id: crypto.randomUUID(), name: file.name, importedAt: new Date().toISOString(), schemaVersion: 1, original };
}

export function contextFromSources(sources: SourceInput[]) {
  return sources.flatMap(source => source.kind === "context" ? source.records : []);
}

export function salesFromSources(sales: SaleLine[], sources: SourceInput[]) {
  const combined = new Map(sales.map(line => [line.id, line]));
  for (const source of sources) {
    if (source.kind !== "pos") continue;
    for (const line of source.records) {
      if (!combined.has(line.id)) combined.set(line.id, line);
    }
  }
  return [...combined.values()];
}

export function reviewContextCsv(input: string, menuIds: string[], previous: ContextRow[]) {
  const [header, ...rows] = csvRows(input);
  const columns = header?.map(value => value.trim().toLowerCase()) ?? [];
  if (columns.length !== contextColumns.length || contextColumns.some(key => !columns.includes(key))) {
    throw new Error("CSV headers must match the context template.");
  }
  if (!rows.length) throw new Error("The file has no context records.");
  const indices = contextColumns.map(key => columns.indexOf(key));
  const menus = new Set(menuIds);
  const records: ContextRow[] = [];
  const issues: ImportIssue[] = [];
  const byKey = new Map(previous.map(row => [contextKey(row), row]));
  let duplicates = 0;

  rows.forEach((cells, index) => {
    try {
      if (cells.length !== columns.length) throw new Error("The column count does not match the header.");
      const [type, date, end, knownOn, menuId, rawChannel, value, id, startTime, endTime, conditions] = indices.map(i => cells[i].trim());
      const channel = normalizeChannel(rawChannel);
      if (!isDate(date) || !isDate(knownOn)) throw new Error("Date and known-on date must use YYYY-MM-DD.");
      if (!channel || (menuId !== "*" && !menus.has(menuId))) throw new Error("Enter a valid menu ID and channel or use *.");
      const scope = { date, knownOn, menuId, channel };
      const row = parseContextRow(scope, { type, value, id, end, startTime, endTime, conditions });
      const key = contextKey(row);
      const existing = byKey.get(key);
      if (!existing) {
        records.push(row);
        byKey.set(key, row);
      } else if (JSON.stringify(existing) === JSON.stringify(row)) {
        duplicates++;
      } else {
        throw new Error("Conflicting context records share a scope and known-on date.");
      }
    } catch (error) {
      issues.push({ record: index + 2, message: error instanceof Error ? error.message : "Invalid context record.", cells });
    }
  });
  return { records, issues, duplicates };
}

function parseContextRow(scope: Scope, fields: { type: string; value: string; id: string; end: string; startTime: string; endTime: string; conditions: string }): ContextRow {
  const { type, value, id, end, startTime, endTime, conditions } = fields;
  if (type === "availability") {
    const status = availabilityStates.find(option => option === value.toLowerCase());
    if (!status) throw new Error("Use open, closed, stockout, or missing for availability.");
    return { ...scope, type, status };
  }
  if (type === "holiday") {
    if (!value) throw new Error("Enter a name for the holiday.");
    return { ...scope, type, name: value };
  }
  if (type === "offer") {
    if (!id || !isDate(end) || end < scope.date || !["offered", "withdrawn"].includes(value.toLowerCase())) {
      throw new Error("Enter an offer ID, valid date range, and offered or withdrawn status.");
    }
    const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if ((startTime || endTime) && (!clock.test(startTime) || !clock.test(endTime) || startTime >= endTime)) {
      throw new Error("Offer hours must be an increasing HH:MM pair or both blank.");
    }
    return { ...scope, type, id, end, startTime, endTime, conditions, offered: value.toLowerCase() === "offered" };
  }
  throw new Error("Context type must be availability, holiday, or offer.");
}

function contextKey(row: ContextRow) {
  const identity = row.type === "offer" ? row.id : row.type === "holiday" ? `${row.date}:${row.name}` : row.date;
  return JSON.stringify([row.type, row.menuId, row.channel, identity, row.knownOn]);
}
