import data from "@/data/demo.json";
import salesHistory from "@/data/sales.json";

import { outstandingQuantity, type PurchaseOrder } from "../../../backend/modules/operations/purchasing";

export const demo = data;
export const zones = ["Chilled", "Dry", "Frozen"] as const;
export type Zone = (typeof zones)[number];
export type Ingredient = (typeof data.ingredients)[number];
export type Batch = (typeof data.batches)[number] & { receivedOn?: string; receivedQuantity?: number; orderId?: string };
export type MenuItem = (typeof data.menu)[number] & {
  storedPrice?: number;
  storedCost?: number;
  storedIngredientCost?: number;
  status?: string;
  availableFrom?: string;
  availableThrough?: string;
};
export type Waste = (typeof data.waste)[number] & { batchExpiry?: string; batchReceivedOn?: string };
export type Assumptions = typeof data.assumptions;
export type DiscountType = "percent" | "amount";
export type Campaign = Omit<(typeof data.campaigns)[number], "status" | "image"> & {
  status: "Pending" | "Approved" | "Rejected" | "Ended" | "Inactive" | "Deleted";
  discountType?: DiscountType;
  image?: string;
  startTime?: string;
  endTime?: string;
  occasion?: string;
  weekdays?: string;
  menuQuantities?: Record<string, number>;
  minimumBasket?: number;
  offerScope?: "preset" | "order";
};

export type Adjustment = {
  id: string;
  name: string;
  before: number;
  after: number;
  reason: string;
  date: string;
};

export type Order = PurchaseOrder;

export const money = (value: number, digits = 2) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits,
}).format(value);
export const number = (value: number, digits = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
export const percent = (value: number) => `${value.toFixed(1)}%`;
export const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
export const change = (current: number, previous: number) => previous === 0 ? null : (current - previous) / previous * 100;
export const daysUntil = (date: string) => Math.round((Date.parse(date) - Date.parse(demo.asOf)) / 86_400_000);
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export function isDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && addDays(date, 0) === date;
}

export function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
export const dateLabel = (date: string, year = false, locale = "en-US") => new Intl.DateTimeFormat(locale, {
  month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}), timeZone: "UTC",
}).format(new Date(date));

export function rangeLabel(from: string, to: string, locale = "en-US") {
  if (from === to) return dateLabel(to, true, locale);
  const start = from.slice(0, 7) === to.slice(0, 7) ? dateLabel(from, false, locale) : dateLabel(from, from.slice(0, 4) !== to.slice(0, 4), locale);
  return `${start} – ${dateLabel(to, true, locale)}`;
}

export function priceMenu(item: MenuItem, ingredients: Ingredient[], assumptions: Assumptions, markup = item.markup) {
  const useStored = markup === item.markup;
  const recipeCost = total(item.recipe.map(line => line.quantity * (ingredients.find(ingredient => ingredient.id === line.ingredientId)?.cost ?? 0)));
  const ingredientCost = item.storedIngredientCost ?? recipeCost;
  const cost = item.storedCost ?? ingredientCost * assumptions.overhead;
  const calculatedPrice = Math.max(0.99, Math.ceil(cost * (1 + (markup ?? 0) / 100) - 1e-9) - 0.01);
  const price = (useStored ? item.storedPrice : undefined) ?? item.fixedPrice ?? round(calculatedPrice);
  const profit = price - cost;
  return { ingredientCost, cost, price, profit, margin: profit / price * 100, foodCost: ingredientCost / price * 100 };
}

export function campaignEconomics(items: MenuItem[], ingredients: Ingredient[], assumptions: Assumptions, discount: number,
  discountType: DiscountType = "percent", quantities?: Readonly<Record<string, number>>) {
  const lines = items.map(item => {
    const { price, ingredientCost, cost } = priceMenu(item, ingredients, assumptions);
    const units = quantities?.[item.id] ?? 1;
    return { price: round(price) * units, ingredientCost: ingredientCost * units, cost: cost * units };
  });
  const regularCents = total(lines.map(line => Math.round(line.price * 100)));
  const regularPrice = regularCents / 100;
  const ingredientCost = total(lines.map(line => line.ingredientCost));
  const cost = total(lines.map(line => line.cost));
  const offerCents = discountType === "amount"
    ? Math.max(0, regularCents - Math.round(discount * 100))
    : Math.max(0, regularCents - Math.round(regularCents * discount / 100 + 1e-9));
  const price = offerCents / 100;
  const profit = price - cost;
  const margin = price > 0 ? profit / price * 100 : 0;
  const foodCost = price > 0 ? ingredientCost / price * 100 : 0;
  const regularMargin = regularPrice > 0 ? (regularPrice - cost) / regularPrice * 100 : 0;
  let runningRegular = 0;
  let allocated = 0;
  const itemPrices = lines.map(line => {
    runningRegular += Math.round(line.price * 100);
    // Allocate each cumulative share in cents so the displayed item prices match the offer total.
    const share = regularCents > 0 ? Math.round(runningRegular * offerCents / regularCents) : 0;
    const itemPrice = (share - allocated) / 100;
    allocated = share;
    return { regularPrice: line.price, price: itemPrice };
  });
  return {
    regularPrice, price, profit, margin, foodCost, regularMargin, itemPrices,
    eligible: price > 0 && margin >= assumptions.minimumPromoMargin && foodCost <= assumptions.foodCostLimit,
    extraVolume: profit > 0 ? Math.max(0, (regularPrice - cost) / profit - 1) * 100 : null,
  };
}

export function campaignStatus(campaign: Campaign, today = demo.asOf) {
  if (campaign.status === "Deleted" || campaign.status === "Pending") return campaign.status;
  if (campaign.status !== "Approved" || campaign.end < today) return "Inactive";
  return campaign.start > today ? "Coming soon" : "Active";
}

export function campaignSchedule(campaign: Pick<Campaign, "startTime" | "endTime" | "occasion">, allDay = "All day") {
  return [campaign.startTime && campaign.endTime ? `${campaign.startTime}–${campaign.endTime}` : allDay, campaign.occasion].filter(Boolean).join(" · ");
}

export function onHand(ingredientId: string, batches: Batch[]) {
  return round(total(batches.filter(batch => batch.ingredientId === ingredientId && daysUntil(batch.expiry) >= 0).map(batch => batch.quantity)));
}

export function storageUsed(zone: string, ingredients: Ingredient[], batches: Batch[]) {
  return total(batches.map(batch => {
    const ingredient = ingredients.find(record => record.id === batch.ingredientId && record.zone === zone);
    return ingredient ? batch.quantity * ingredient.area : 0;
  }));
}

export function incomingSpace(zone: string, ingredients: Ingredient[], orders: Order[]) {
  return total(orders.filter(order => order.status === "Approved").map(order => {
    const ingredient = ingredients.find(record => record.id === order.ingredientId && record.zone === zone);
    return ingredient ? outstandingQuantity(order) * ingredient.area : 0;
  }));
}

export function restockQuantity(ingredient: Ingredient, batches: Batch[]) {
  const quantity = onHand(ingredient.id, batches);
  if (quantity > ingredient.dailyUse * ingredient.leadDays) return 0;
  return Math.ceil(Math.max(ingredient.minimumOrder, ingredient.dailyUse * (ingredient.leadDays + 2) - quantity));
}

export function salesFor(days: number, newWaste: Waste[], pos?: { date: string; sales: number; units: number; waste: number }[]) {
  const history = pos ?? salesHistory;
  const current = history.slice(-days);
  const prior = history.slice(-days * 2, -days);
  const start = current[0].date;
  const end = current[current.length - 1].date;
  const chunk = days === 90 ? 7 : 1;
  const wasteByDate = new Map<string, number>();
  for (const record of newWaste) {
    wasteByDate.set(record.date, (wasteByDate.get(record.date) ?? 0) + record.cost);
  }
  const points = [];
  for (let i = 0; i < current.length; i += chunk) {
    const records = current.slice(i, i + chunk);
    points.push({
      date: records[0].date,
      sales: total(records.map(point => point.sales)),
      comparison: total(prior.slice(i, i + chunk).map(point => point.sales)),
      waste: round(total(records.map(point => point.waste + (wasteByDate.get(point.date) ?? 0)))),
    });
  }
  return {
    start, end, points,
    sales: total(current.map(point => point.sales)),
    priorSales: total(prior.map(point => point.sales)),
    units: total(current.map(point => point.units)),
    priorUnits: total(prior.map(point => point.units)),
    waste: round(total(points.map(point => point.waste))),
    priorWaste: round(total(prior.map(point => point.waste + (pos ? wasteByDate.get(point.date) ?? 0 : 0)))),
  };
}

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
  downloadBlob(filename, new Blob([csv], { type: "text/csv;charset=utf-8" }));
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadFeatures(name: string, headers: string[], rows: (string | number)[][]) {
  const generated = new Date().toISOString();
  downloadCsv(`stocksophie-${name}-features-${generated.replaceAll(":", "-")}.csv`, [
    [...headers, "generated_at_utc"],
    ...rows.map(row => [...row.map(value => typeof value === "string" && /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value), generated]),
  ]);
}
