import { addDays, campaignStatus, daysBetween, isDate, round, total, type Campaign } from "./demo";

const bangkokClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function bangkokTimestamp(date: Date) {
  return bangkokClock.format(date).replace(" ", "T");
}

export const saleStatuses = ["paid", "refunded", "void", "cancelled"] as const;
export const posColumns = ["line_id", "sold_at", "menu_id", "channel", "quantity", "unit_price", "discount", "promotion_id", "status"] as const;
type SaleInput = Record<typeof posColumns[number], string>;

export type SaleLine = {
  id: string;
  soldAt: string;
  menuId: string;
  channel: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  promotionId: string;
  status: typeof saleStatuses[number];
  knownOn?: string;
  invoiceId?: string;
  invoiceKey?: string | null;
};

export function csvRows(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;
  const source = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

  function finishField() {
    row.push(field);
    field = "";
    closed = false;
  }

  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[index + 1] === '"') {
        field += '"';
        index++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "," || char === "\n") {
      finishField();
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) {
      quoted = true;
    } else if (char === '"' || closed) {
      throw new Error(`Invalid CSV quoting in record ${rows.length + 1}.`);
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error(`Unclosed quote in record ${rows.length + 1}.`);
  finishField();
  rows.push(row);
  return rows.filter(values => values.some(value => value.trim()));
}

export type ImportIssue = { record: number; message: string; cells: string[] };

export function normalizeChannel(channel: string) {
  return channel.trim().replace(/\s+/g, " ").toLowerCase();
}

export function reviewPosCsv(input: string, menuIds: string[], promotionIds: string[], existing: SaleLine[]) {
  const [header, ...rows] = csvRows(input);
  const columns = header?.map(value => value.trim().toLowerCase()) ?? [];
  const knownOnIndex = columns.indexOf("known_on");
  if (columns.length !== posColumns.length + Number(knownOnIndex >= 0) || posColumns.some(key => !columns.includes(key))) {
    throw new Error("CSV headers must match the POS template.");
  }
  if (!rows.length) throw new Error("The file has no sale lines.");

  const menu = new Set(menuIds);
  const promotions = new Set(promotionIds);
  const indices = posColumns.map(key => columns.indexOf(key));
  const issues: ImportIssue[] = [];
  const accepted: SaleLine[] = [];
  const byId = new Map(existing.map(line => [line.id, line]));
  let duplicates = 0;
  rows.forEach((row, index) => {
    try {
      if (row.length !== columns.length) throw new Error("The column count does not match the header.");
      const input = Object.fromEntries(posColumns.map((key, position) => [key, row[indices[position]]])) as SaleInput;
      const sale = parseSale(input, menu, promotions);
      const knownOn = row[knownOnIndex]?.trim();
      if (knownOn) {
        if (!isDate(knownOn) || knownOn < sale.soldAt.slice(0, 10)) throw new Error("Known-on date must be on or after the sale date.");
        sale.knownOn = knownOn;
      }
      const previous = byId.get(sale.id);
      if (!previous) {
        accepted.push(sale);
        byId.set(sale.id, sale);
      } else if (sameSale(previous, sale)) {
        duplicates++;
      } else {
        throw new Error(`Line '${sale.id}' already exists with different values.`);
      }
    } catch (error) {
      issues.push({ record: index + 2, message: error instanceof Error ? error.message : "Invalid sale line.", cells: row });
    }
  });
  return { accepted, duplicates, issues };
}

function sameSale(previous: SaleLine, next: SaleLine) {
  return JSON.stringify({ ...previous, channel: normalizeChannel(previous.channel) }) === JSON.stringify({ ...next, channel: normalizeChannel(next.channel) });
}

export function readSaleForm(form: FormData, menu: ReadonlySet<string>, promotions: ReadonlySet<string>) {
  const input = Object.fromEntries(posColumns.map(key => [key, String(form.get(key) ?? "")])) as SaleInput;
  return parseSale(input, menu, promotions);
}

function parseSale(input: SaleInput, menu: ReadonlySet<string>, promotions: ReadonlySet<string>): SaleLine {
  const [id, timestamp, menuId, rawChannel, units, price, reduction, promotionId, rawStatus] = posColumns.map(key => input[key].trim());
  const channel = rawChannel.replace(/\s+/g, " ");
  const date = timestamp.slice(0, 10);
  const time = timestamp.slice(11);
  const quantity = Number(units);
  const unitPrice = Number(price);
  const discount = Number(reduction);
  const status = saleStatuses.find(value => value === rawStatus.toLowerCase());
  if (!id || id.length > 100 || !channel || channel.length > 80) throw new Error("A line ID and channel are required.");
  if (!isDate(date) || !/[T ]/.test(timestamp[10] ?? "") || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)) {
    throw new Error("Use YYYY-MM-DD HH:MM[:SS] in the store's local time.");
  }
  if (!menu.has(menuId)) throw new Error(`Unknown menu ID '${menuId}'.`);
  if (promotionId && !promotions.has(promotionId)) throw new Error(`Unknown promotion ID '${promotionId}'.`);
  if (!/^\d{1,6}$/.test(units) || quantity < 1) throw new Error("Quantity must be a positive whole number.");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(price) || !/^\d{1,7}(\.\d{1,2})?$/.test(reduction) || discount > round(unitPrice * quantity)) {
    throw new Error("Use nonnegative prices and a line discount no larger than the line total.");
  }
  if (!status) throw new Error("Invalid status. Use paid, refunded, void, or cancelled.");
  return { id, soldAt: `${date}T${time.length === 5 ? `${time}:00` : time}`, menuId, channel, quantity, unitPrice, discount, promotionId, status };
}

export function newSaleLines(existing: SaleLine[], imported: SaleLine[]) {
  const byId = new Map(existing.map(line => [line.id, line]));
  return imported.filter(line => {
    const previous = byId.get(line.id);
    if (!previous) {
      byId.set(line.id, line);
      return true;
    }
    if (!sameSale(previous, line)) throw new Error(`Line '${line.id}' already exists with different values.`);
    return false;
  });
}

export function postedSales(lines: SaleLine[]) {
  return lines.flatMap(line => {
    if (line.status !== "paid" && line.status !== "refunded") return [];
    const sign = line.status === "paid" ? 1 : -1;
    return [{
      ...line, date: line.soldAt.slice(0, 10), units: sign * line.quantity,
      net: sign * round(line.quantity * line.unitPrice - line.discount), netDiscount: sign * line.discount,
    }];
  });
}

export function salesByDay(lines: SaleLine[]) {
  const groups = new Map<string, { date: string; menuId: string; channel: string; units: number; net: number; discount: number; lines: number }>();
  for (const line of postedSales(lines)) {
    const key = JSON.stringify([line.date, line.menuId, line.channel]);
    const group = groups.get(key) ?? { date: line.date, menuId: line.menuId, channel: line.channel, units: 0, net: 0, discount: 0, lines: 0 };
    group.units += line.units;
    group.net += line.net;
    group.discount += line.netDiscount;
    group.lines++;
    groups.set(key, group);
  }
  return [...groups.values()].map(group => ({ ...group, net: round(group.net), discount: round(group.discount) }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.menuId.localeCompare(b.menuId) || a.channel.localeCompare(b.channel));
}

export function salesFeatureRows(groups: ReturnType<typeof salesByDay>) {
  const key = (date: string, menuId: string, channel: string) => JSON.stringify([date, menuId, channel]);
  const unitsByDay = new Map(groups.map(row => [key(row.date, row.menuId, row.channel), row.units]));
  const firstDay = groups.at(-1)?.date;
  return groups.map(row => {
    const coverage = firstDay ? daysBetween(firstDay, row.date) + 1 : 0;
    const unitsAt = (offset: number) => unitsByDay.get(key(addDays(row.date, -offset), row.menuId, row.channel)) ?? 0;
    const recent = Array.from({ length: Math.min(coverage, 7) }, (_, index) => unitsAt(index));
    const average = total(recent) / recent.length;
    const deviation = Math.sqrt(total(recent.map(value => (value - average) ** 2)) / recent.length);
    const previous = coverage >= 14 ? total(Array.from({ length: 7 }, (_, index) => unitsAt(index + 7))) : null;
    return [row.date, row.menuId, row.channel, row.units, row.net, row.discount, row.lines, recent.length,
      round(average), round(deviation), previous === null ? "" : total(recent) - previous];
  });
}

export function salesHistoryFromPos(groups: ReturnType<typeof salesByDay>, days: number) {
  if (!groups.length) return undefined;
  const newest = groups[0].date;
  const byDay = new Map<string, { sales: number; units: number }>();
  for (const row of groups) {
    const day = byDay.get(row.date) ?? { sales: 0, units: 0 };
    day.sales += row.net;
    day.units += row.units;
    byDay.set(row.date, day);
  }
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(newest, index + 1 - days);
    return { date, ...(byDay.get(date) ?? { sales: 0, units: 0 }), waste: 0 };
  });
}

export function onCampaignDate(campaign: Campaign, date: string) {
  if (date < campaign.start || date > campaign.end) return false;
  const weekdays = campaign.weekdays?.trim().toLowerCase() ?? "";
  if (["", "all", "daily", "every day"].includes(weekdays)) return true;
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" })
    .format(new Date(date)).toLowerCase();
  return weekdays.split(",").some(day => day.trim().slice(0, 3) === weekday);
}

function onCampaignTime(campaign: Campaign, timestamp: string) {
  const date = timestamp.slice(0, 10);
  const time = timestamp.slice(11, 16);
  return onCampaignDate(campaign, date) &&
    (!campaign.startTime || time >= campaign.startTime) && (!campaign.endTime || time < campaign.endTime);
}

export function campaignStatusAt(campaign: Campaign, bangkokTime: string) {
  const status = campaignStatus(campaign, bangkokTime.slice(0, 10));
  return status === "Active" && !onCampaignTime(campaign, bangkokTime) ? "Outside promotion hours" : status;
}

export function withinCampaign(line: SaleLine, campaign: Campaign) {
  return campaign.menuIds.includes(line.menuId) && onCampaignTime(campaign, line.soldAt);
}

export function forecastFromSales(lines: SaleLine[]) {
  const posted = postedSales(lines);
  if (!posted.length) return null;
  const dates = posted.map(line => line.date).sort();
  const end = dates[dates.length - 1];
  const days = Math.min(28, daysBetween(dates[0], end) + 1);
  const start = addDays(end, 1 - days);
  const byMenu = new Map<string, { observed: number[]; recentUnits: number }>();
  for (const line of posted) {
    const week = Math.floor(daysBetween(line.date, end) / 7);
    if (week >= 6) continue;
    const record = byMenu.get(line.menuId) ?? { observed: Array<number>(6).fill(0), recentUnits: 0 };
    record.observed[5 - week] += line.units;
    if (line.date >= start) record.recentUnits += line.units;
    byMenu.set(line.menuId, record);
  }
  return {
    start, end, days, firstObserved: dates[0],
    dates: Array.from({ length: 8 }, (_, index) => addDays(end, (index - 5) * 7)),
    items: [...byMenu].map(([menuId, { observed, recentUnits }]) => {
      const weekly = Math.max(0, Math.round(recentUnits / days * 7));
      return { menuId, observed, projected: [weekly, weekly] };
    }),
  };
}
