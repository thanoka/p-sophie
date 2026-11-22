import { addDays, daysBetween, isDate, round, total } from "./demo";
import { contextFromSources, type ContextRow, type SourceInput } from "./forecast-input";
import { normalizeChannel, postedSales, type SaleLine } from "./pos";

export const preparationVersion = "1.0.0";

export type PreparationConfig = {
  mode: "test" | "forecast";
  start: string;
  cutoff: string;
  menuId: string;
  channel: string;
  weeks: 1 | 2;
  compareOffers: boolean;
};

type Market = { menuId: string; channel: string };
type Availability = Extract<ContextRow, { type: "availability" }>;
type Offer = Extract<ContextRow, { type: "offer" }>;
type DayStatus = "sold" | "zero" | "closed" | "stockout" | "missing";
type Day = Market & { date: string; status: DayStatus; units: number | null; knownOn: string | null; conflict: boolean };
type Week = Market & {
  start: string; end: string; openDays: number; sellableDays: number; closedDays: number; stockoutDays: number; missingDays: number;
  observedUnits: number; complete: boolean; label: number | null;
};
type Split = "train" | "validation" | "test";
type Feature = Market & {
  asOf: string; start: string; end: string; weekday: number; month: number; horizonWeek: number;
  historyThrough: string | null; knownThrough: string | null; lagWeek1: number | null; lagWeek2: number | null;
  meanDailyUnits: number | null; dailyStddev: number | null; trendWeekUnits: number | null;
  historyOpenDays: number; historyMissingDays: number; coldStart: boolean; holidayDays: number; holidayNames: string[];
  offerDays: number; offers: Pick<Offer, "id" | "date" | "end" | "startTime" | "endTime" | "conditions">[];
} & ({ scenario: "observed"; split: Split; targetUnits: number } | { scenario: "planned" | "without_offers" });

type Quality = {
  errors: string[]; warnings: string[]; rejectedSourceRows: number; assumedSaleDates: number; conflictDays: number;
  missingDays: number; stockoutDays: number; coldStartRows: number; excludedWeeks: number;
};

type Preparation = { config: PreparationConfig; daily: Day[]; weekly: Week[]; features: Feature[]; quality: Quality };
export type PreparedDataset = Preparation & { id: string; createdAt: string; version: string; sourceIds: string[] };

function range(start: string, count: number) {
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

function matches(row: ContextRow, market: Market) {
  return (row.menuId === "*" || row.menuId === market.menuId) && (row.channel === "*" || row.channel === market.channel);
}

function specificity(row: ContextRow) {
  return Number(row.menuId !== "*") + Number(row.channel !== "*");
}

function preferred(a: ContextRow, b: ContextRow) {
  return b.knownOn.localeCompare(a.knownOn) || specificity(b) - specificity(a);
}

function latestDate(dates: (string | null)[]) {
  return dates.reduce<string | null>((latest, value) => value && (!latest || value > latest) ? value : latest, null);
}

function marketHistory(market: Market, sales: ReturnType<typeof postedSales>, context: ContextRow[]) {
  const dailySales = new Map<string, typeof sales>();
  for (const sale of sales) {
    const lines = dailySales.get(sale.date) ?? [];
    lines.push(sale);
    dailySales.set(sale.date, lines);
  }
  const availability = new Map<string, Availability[]>();
  for (const row of context) {
    if (row.type !== "availability") continue;
    const records = availability.get(row.date) ?? [];
    records.push(row);
    availability.set(row.date, records);
  }
  for (const records of availability.values()) records.sort(preferred);

  return (date: string, asOf: string): Day => {
    const records = (availability.get(date) ?? []).filter(row => row.knownOn <= asOf);
    const first = records[0];
    const observed = (dailySales.get(date) ?? []).filter(line => (line.knownOn ?? line.date) <= asOf);
    const units = total(observed.map(line => line.units));
    const supported = Boolean(observed.length || first?.status === "open");
    const status = first && first.status !== "open" ? first.status : supported ? units === 0 ? "zero" : "sold" : "missing";
    const conflict = Boolean(first && records.some(row => preferred(first, row) === 0 && row.status !== first.status)) ||
      (status === "closed" && observed.length > 0);
    return {
      ...market, date, status, conflict, units: supported && status !== "closed" ? units : null,
      knownOn: latestDate([first?.knownOn ?? null, ...observed.map(line => line.knownOn ?? date)]),
    };
  };
}

function weekSummary(market: Market, days: Day[], start: string): Week {
  const count = (status: DayStatus) => days.filter(day => day.status === status).length;
  const sellableDays = count("sold") + count("zero");
  const stockoutDays = count("stockout");
  const missingDays = count("missing");
  const complete = days.length === 7 && !stockoutDays && !missingDays && !days.some(day => day.conflict);
  const observedUnits = total(days.map(day => day.units ?? 0));
  return { ...market, start, end: addDays(start, 6), openDays: sellableDays + stockoutDays, sellableDays,
    closedDays: count("closed"), stockoutDays, missingDays, observedUnits, complete, label: complete && sellableDays > 0 ? observedUnits : null };
}

function targetContext(context: ContextRow[], start: string, end: string, asOf: string, scenario: Feature["scenario"]) {
  const known = context.filter(row => row.knownOn <= asOf);
  const holidays = known.filter(row => row.type === "holiday" && row.date >= start && row.date <= end);
  const latestOffers = new Map<string, Offer>();
  for (const row of known.sort(preferred)) {
    if (row.type === "offer" && !latestOffers.has(row.id)) latestOffers.set(row.id, row);
  }
  const offers = scenario === "without_offers" ? [] : [...latestOffers.values()].filter(row => row.offered && row.date <= end && row.end >= start);
  return {
    holidayDays: new Set(holidays.map(row => row.date)).size,
    holidayNames: [...new Set(holidays.flatMap(row => row.type === "holiday" ? [row.name] : []))],
    offerDays: range(start, 7).filter(date => offers.some(offer => offer.date <= date && offer.end >= date)).length,
    offers: offers.map(({ id, date, end, startTime, endTime, conditions }) => ({ id, date, end, startTime, endTime, conditions })),
    knownThrough: latestDate([...holidays, ...offers].map(row => row.knownOn)),
  };
}

function createFeature(market: Market, config: PreparationConfig, readDay: ReturnType<typeof marketHistory>, context: ContextRow[],
  start: string, asOf: string, horizonWeek: number, scenario: Feature["scenario"]) {
  const historyStart = addDays(asOf, -28) < config.start ? config.start : addDays(asOf, -28);
  const history = range(historyStart, daysBetween(historyStart, asOf)).map(date => readDay(date, asOf));
  const usable = history.filter(day => !day.conflict && (day.status === "sold" || day.status === "zero"));
  const mean = usable.length ? total(usable.map(day => day.units ?? 0)) / usable.length : null;
  const deviation = mean === null || usable.length < 2 ? null : Math.sqrt(total(usable.map(day => ((day.units ?? 0) - mean) ** 2)) / usable.length);
  const lagWeek1 = weekSummary(market, history.slice(-7), addDays(asOf, -7)).label;
  const lagWeek2 = weekSummary(market, history.slice(-14, -7), addDays(asOf, -14)).label;
  const end = addDays(start, 6);
  const target = targetContext(context, start, end, asOf, scenario);
  return {
    ...market, ...target, asOf, start, end, horizonWeek, weekday: new Date(start).getUTCDay(), month: Number(start.slice(5, 7)),
    historyThrough: latestDate(history.filter(day => day.knownOn).map(day => day.date)),
    knownThrough: latestDate([target.knownThrough, ...history.map(day => day.knownOn)]),
    lagWeek1, lagWeek2, meanDailyUnits: mean === null ? null : round(mean), dailyStddev: deviation === null ? null : round(deviation),
    trendWeekUnits: lagWeek1 === null || lagWeek2 === null ? null : lagWeek1 - lagWeek2,
    historyOpenDays: usable.length, historyMissingDays: history.filter(day => day.status === "missing").length, coldStart: usable.length < 7,
  };
}

function assignSplits(rows: Extract<Feature, { scenario: "observed" }>[]) {
  const periods = [...new Set(rows.map(row => row.start))].sort();
  const train = Math.max(1, Math.floor(periods.length * .6));
  const validation = Math.max(1, Math.floor(periods.length * .2));
  const splitByPeriod = new Map(periods.map((date, index): [string, Split] => [date, index < train ? "train" : index < train + validation ? "validation" : "test"]));
  return rows.map(row => ({ ...row, split: splitByPeriod.get(row.start) ?? "train" }));
}

export function preparationChannels(sales: SaleLine[], context: ContextRow[]) {
  return [...new Set([...sales.map(line => normalizeChannel(line.channel)), ...context.map(row => row.channel)])].filter(channel => channel && channel !== "*").sort();
}

export function buildPreparation(sales: SaleLine[], sources: SourceInput[], menuIds: string[], config: PreparationConfig): Preparation {
  const quality: Quality = { errors: [], warnings: [], rejectedSourceRows: total(sources.map(source => source.issues.length)), assumedSaleDates: 0,
    conflictDays: 0, missingDays: 0, stockoutDays: 0, coldStartRows: 0, excludedWeeks: 0 };
  const result: Preparation = { config, daily: [], weekly: [], features: [], quality };
  if (!isDate(config.start) || !isDate(config.cutoff) || config.start >= config.cutoff) {
    quality.errors.push("History start must be before the cutoff.");
    return result;
  }

  const context = contextFromSources(sources).filter(row => row.knownOn <= config.cutoff);
  const knownSales = sales.filter(line => line.soldAt.slice(0, 10) < config.cutoff && (line.knownOn ?? line.soldAt.slice(0, 10)) <= config.cutoff);
  const selectedChannel = normalizeChannel(config.channel);
  const channels = selectedChannel ? [selectedChannel] : preparationChannels(knownSales, context);
  const markets = menuIds.filter(id => !config.menuId || id === config.menuId).flatMap(menuId => channels.map(channel => ({ menuId, channel })));
  if (!markets.length) {
    quality.errors.push("Select a menu item and enter or import a channel.");
    return result;
  }
  const span = daysBetween(config.start, config.cutoff);
  if (span * markets.length > 100_000) {
    quality.errors.push("Choose a shorter history or fewer menu items and channels.");
    return result;
  }

  const actualDates = range(config.start, span);
  const completeWeeks = Math.floor(span / 7);
  const firstFullWeek = addDays(config.cutoff, -completeWeeks * 7);
  const testRows: Extract<Feature, { scenario: "observed" }>[] = [];
  const posted = postedSales(knownSales).filter(line => line.date >= config.start);
  const scenarios = config.compareOffers ? ["planned", "without_offers"] as const : ["planned"] as const;
  for (const market of markets) {
    const marketSales = posted.filter(line => line.menuId === market.menuId && normalizeChannel(line.channel) === market.channel);
    quality.assumedSaleDates += marketSales.filter(line => !line.knownOn).length;
    const scopedContext = context.filter(row => matches(row, market));
    const readDay = marketHistory(market, marketSales, scopedContext);
    const days = actualDates.map(date => readDay(date, config.cutoff));
    for (const day of days) result.daily.push(day);
    quality.missingDays += days.filter(day => day.status === "missing").length;
    quality.stockoutDays += days.filter(day => day.status === "stockout").length;
    quality.conflictDays += days.filter(day => day.conflict).length;
    const daysBeforeFullWeek = daysBetween(config.start, firstFullWeek);
    if (daysBeforeFullWeek) result.weekly.push(weekSummary(market, days.slice(0, daysBeforeFullWeek), addDays(firstFullWeek, -7)));

    for (let week = 0; week < completeWeeks; week++) {
      const start = addDays(firstFullWeek, week * 7);
      const firstDay = daysBetween(config.start, start);
      const actual = weekSummary(market, days.slice(firstDay, firstDay + 7), start);
      result.weekly.push(actual);
      if (config.mode !== "test") continue;
      if (actual.label === null) {
        quality.excludedWeeks++;
      } else {
        testRows.push({ ...createFeature(market, config, readDay, scopedContext, start, start, 1, "observed"),
          scenario: "observed", split: "train", targetUnits: actual.label });
      }
    }

    if (config.mode === "forecast") {
      for (let week = 0; week < config.weeks; week++) {
        const start = addDays(config.cutoff, week * 7);
        for (const scenario of scenarios) result.features.push({ ...createFeature(market, config, readDay, scopedContext, start, config.cutoff, week + 1, scenario), scenario });
      }
    }
  }

  if (config.mode === "test") {
    result.features = assignSplits(testRows);
    if (new Set(testRows.map(row => row.start)).size < 3) quality.errors.push("At least three complete target weeks are needed for train, validation, and test.");
  }
  quality.coldStartRows = result.features.filter(row => row.coldStart).length;
  if (quality.conflictDays) quality.errors.push("Resolve conflicting availability or sales recorded on a closed day.");
  const keys = new Set(result.features.map(row => JSON.stringify([row.menuId, row.channel, row.start, row.scenario])));
  if (keys.size !== result.features.length) quality.errors.push("The dataset contains duplicate feature rows.");
  if (!result.features.length) quality.errors.push("There are no feature rows to save.");
  if (result.features.some(row => (row.historyThrough !== null && row.historyThrough >= row.asOf) ||
    (row.knownThrough !== null && row.knownThrough > row.asOf) || row.start < row.asOf ||
    (config.mode === "forecast" ? "targetUnits" in row : !("targetUnits" in row) || row.end >= config.cutoff))) {
    quality.errors.push("The dataset failed its cutoff and target checks.");
  }
  if (quality.rejectedSourceRows) quality.warnings.push("Rejected input records are excluded and available in the source archive.");
  if (quality.assumedSaleDates) quality.warnings.push("POS records without known_on are assumed available on their sale date.");
  if (quality.missingDays || quality.stockoutDays) quality.warnings.push("Missing and stockout days are excluded from historical demand averages.");
  if (quality.coldStartRows) quality.warnings.push("Rows with fewer than seven usable history days are flagged for cold-start handling.");
  result.daily.sort((a, b) => b.date.localeCompare(a.date));
  result.weekly.sort((a, b) => b.start.localeCompare(a.start));
  result.features.sort((a, b) => a.start.localeCompare(b.start));
  return result;
}

export function featureCsv(dataset: PreparedDataset): (string | number)[][] {
  const labelColumns = dataset.config.mode === "test" ? ["split", "target_net_units"] : [];
  return [["dataset_id", "version", "menu_id", "channel", "as_of", "target_start", "target_end", "weekday_sunday_0", "month", "horizon_week", "scenario",
    "history_through", "known_through", "lag_week_1", "lag_week_2", "mean_daily_units", "daily_stddev", "trend_week_units", "history_open_days", "history_missing_days",
    "cold_start", "holiday_days", "holiday_names", "offer_days", "offer_windows", ...labelColumns],
  ...dataset.features.map(row => [dataset.id, dataset.version, row.menuId, row.channel, row.asOf, row.start, row.end, row.weekday, row.month, row.horizonWeek, row.scenario,
    row.historyThrough ?? "", row.knownThrough ?? "", row.lagWeek1 ?? "", row.lagWeek2 ?? "", row.meanDailyUnits ?? "", row.dailyStddev ?? "", row.trendWeekUnits ?? "",
    row.historyOpenDays, row.historyMissingDays, Number(row.coldStart), row.holidayDays, JSON.stringify(row.holidayNames), row.offerDays, JSON.stringify(row.offers),
    ...("targetUnits" in row ? [row.split, row.targetUnits] : [])])];
}
