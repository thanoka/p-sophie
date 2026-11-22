import { addDays, demo, isDate, type Batch, type Ingredient, type MenuItem, type Waste } from "./demo";
import type { SaleLine } from "./pos";

type Movement = { stockIn: number; usage: number; waste: number };

export type DailyStockRow = Movement & {
  ingredientId: string;
  unit: string;
  opening: number;
  closing: number;
};

export type DailyStockClose = { date: string; rows: DailyStockRow[] };

type StockSources = {
  ingredients: Ingredient[];
  menu: MenuItem[];
  batches: Batch[];
  waste: Waste[];
  sales: SaleLine[];
  stockCloses: DailyStockClose[];
};

export const stockStartDate = demo.asOf;
const quantity = (value: number) => Math.round(value * 1_000_000) / 1_000_000 + 0;

function movementsFor(state: StockSources, date: string) {
  const ingredients = new Set(state.ingredients.map(item => item.id));
  const menu = new Map(state.menu.map(item => [item.id, item]));
  const previous = new Map<string, Movement>();
  const current = new Map<string, Movement>();
  const baseline = new Map<string, number>();
  const wasteSinceStart = new Map<string, number>();
  const missingRecipes = new Set<string>();

  function add(day: string, ingredient: string, kind: keyof Movement, amount: number) {
    if (day > date || !ingredients.has(ingredient)) return;
    const totals = day === date ? current : previous;
    const row = totals.get(ingredient) ?? { stockIn: 0, usage: 0, waste: 0 };
    row[kind] += amount;
    totals.set(ingredient, row);
  }

  for (const record of state.waste) {
    if (!isDate(record.date) || record.date < stockStartDate) continue;
    const batchKey = JSON.stringify([record.ingredientId, record.batchId]);
    wasteSinceStart.set(batchKey, (wasteSinceStart.get(batchKey) ?? 0) + record.quantity);
    add(record.date, record.ingredientId, "waste", record.quantity);
  }

  for (const batch of state.batches) {
    const batchKey = JSON.stringify([batch.ingredientId, batch.id]);
    // Older inventories stored remaining quantity only. Restore the recorded waste
    // before adding a receipt or opening balance so the report subtracts it once.
    const original = quantity(batch.quantity + (wasteSinceStart.get(batchKey) ?? 0));
    if (batch.receivedOn && isDate(batch.receivedOn) && batch.receivedOn >= stockStartDate) {
      add(batch.receivedOn, batch.ingredientId, "stockIn", batch.receivedQuantity ?? original);
    } else {
      baseline.set(batch.ingredientId, (baseline.get(batch.ingredientId) ?? 0) + original);
    }
  }

  for (const sale of state.sales) {
    const day = sale.soldAt.slice(0, 10);
    if (sale.status !== "paid" || !isDate(day) || day < stockStartDate || day > date) continue;
    const dish = menu.get(sale.menuId);
    if (!dish?.recipe.length || dish.recipe.some(line => !ingredients.has(line.ingredientId) || !Number.isFinite(line.quantity) || line.quantity <= 0)) {
      missingRecipes.add(dish?.name ?? sale.menuId);
      continue;
    }
    for (const line of dish.recipe) add(day, line.ingredientId, "usage", sale.quantity * line.quantity);
  }

  return { baseline, previous, current, missingRecipes: [...missingRecipes].sort() };
}

export function buildDailyStock(state: StockSources, date: string) {
  const { baseline, previous, current, missingRecipes } = movementsFor(state, date);
  const yesterday = date > stockStartDate ? addDays(date, -1) : null;
  const priorClose = yesterday ? state.stockCloses.find(close => close.date === yesterday) : undefined;
  const priorRows = new Map(priorClose?.rows.map(row => [row.ingredientId, row]));
  const openings = state.ingredients.map(item => {
    const prior = previous.get(item.id);
    return quantity((baseline.get(item.id) ?? 0) + (prior?.stockIn ?? 0) - (prior?.usage ?? 0) - (prior?.waste ?? 0));
  });
  // Reconcile a saved close against the source data before carrying it forward.
  // A late POS import, receipt, waste log, or recipe edit can revise past balances.
  const carriedClose = !!priorClose && !missingRecipes.length && state.ingredients.every((item, index) => {
    const row = priorRows.get(item.id);
    return row?.unit === item.unit && row.closing === openings[index];
  });
  const rows: DailyStockRow[] = state.ingredients.map((item, index) => {
    const movement = current.get(item.id);
    const opening = carriedClose ? priorRows.get(item.id)!.closing : openings[index];
    const stockIn = quantity(movement?.stockIn ?? 0);
    const usage = quantity(movement?.usage ?? 0);
    const waste = quantity(movement?.waste ?? 0);
    return { ingredientId: item.id, unit: item.unit, opening, stockIn, usage, waste, closing: quantity(opening + stockIn - usage - waste) };
  });
  const saved = state.stockCloses.find(close => close.date === date);
  const savedRows = new Map(saved?.rows.map(row => [row.ingredientId, row]));
  const isSaved = !!saved && !missingRecipes.length && saved.rows.length === rows.length && rows.every(row => {
    const original = savedRows.get(row.ingredientId);
    return original?.unit === row.unit && original.opening === row.opening && original.stockIn === row.stockIn &&
      original.usage === row.usage && original.waste === row.waste && original.closing === row.closing;
  });
  return { rows, missingRecipes, carriedClose, isSaved, needsUpdate: !!saved && !isSaved };
}
