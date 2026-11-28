"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useDemo } from "@/components/demo-provider";
import { PageHeading, Panel } from "@/components/ui";
import { isDate, type Adjustment, type Campaign, type Ingredient, type MenuItem } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { bangkokTimestamp, type SaleLine } from "@/lib/pos";
import { getSupabaseClient } from "@/lib/supabase";
import { OperationsSignIn } from "@/features/operations/live-operations";
import { storageZone } from "@/features/operations/inventory/storage-zone";
import { invoiceArguments, parseQuote, type InvoiceDraft, type InvoiceItem, type InvoiceQuote, type PosOffer, type SaleChannel } from "./pos-invoice-model";

export type MenuSellingStatus = "Active" | "Planned" | "Retired";
export type MenuAvailability = { sellingStatus: MenuSellingStatus; plannedFrom: string };
type MenuDraft = Omit<MenuItem, "id"> & MenuAvailability & { subcategory: string };
type IngredientDraft = Pick<Ingredient, "id" | "name" | "unit" | "zone" | "cost">;

type CheckoutResult = { status: "saved"; invoiceKey: string } | { status: "quote_changed"; quote: InvoiceQuote };

export async function readInvoiceQuote(draft: InvoiceDraft, signal: AbortSignal) {
  const { data, error } = await getSupabaseClient().rpc("sales_quote_mixed_invoice", invoiceArguments(draft)).abortSignal(signal);
  if (error) throw new Error(error.message);
  return parseQuote(data);
}

export async function reserveInvoiceKey(invoiceId: string, signal: AbortSignal) {
  const { data, error } = await getSupabaseClient().rpc("sales_reserve_pos_invoice", { invoice_id: invoiceId }).abortSignal(signal);
  if (error) throw new Error(error.message);
  if (typeof data !== "string" || !data) throw new Error("Could not reserve a bill number.");
  return data;
}

export async function readPosOffers(channel: SaleChannel, signal: AbortSignal) {
  const { data, error } = await getSupabaseClient().rpc("sales_list_mixed_pos_offers", { channel }).abortSignal(signal);
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error("Could not load promotions.");
  return data as PosOffer[];
}

export async function readPosAvailableMenu(signal: AbortSignal) {
  const { data, error } = await getSupabaseClient().rpc("sales_pos_available_menu").abortSignal(signal);
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error(error.message);
  if (!Array.isArray(data) || !data.every(id => typeof id === "string")) {
    throw new Error("Could not check menu stock.");
  }
  return new Set<string>(data);
}

export async function checkPosBillStock(items: InvoiceItem[], signal: AbortSignal) {
  const { data, error } = await getSupabaseClient().rpc("sales_pos_check_bill_stock", { items }).abortSignal(signal);
  if (error?.code === "PGRST202") throw new Error("POS stock checks have not been installed in Supabase yet.");
  if (error || typeof data !== "boolean") throw new Error("Could not check stock for this bill.");
  return data;
}

type Festival = { name: string; start: string; end: string; type: string | null };
type Catalog = {
  today: string;
  overheadMultiplier: number;
  ingredients: (Omit<Ingredient, "zone" | "area" | "dailyUse"> & { zone: string | null })[];
  menu: (Omit<MenuItem, "fixedPrice" | "markup" | "weeklyUnits"> & {
    markup: string | null;
    fixedPrice: string | null;
    price: number | null;
    cost: number | null;
    ingredientCost: number | null;
  })[];
  campaigns: (Omit<Campaign, "weekdays"> & { weekdays: string | null })[];
  festivals: Festival[];
  adjustments: Adjustment[];
};

function optionalNumber(value: string | number | null | undefined) {
  if (value == null || String(value).trim() === "") return null;
  const parsed = Number(String(value).replace(/[$%,]/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

export function toSalesState(catalog: Catalog) {
  return {
    today: catalog.today,
    ingredients: catalog.ingredients.map((ingredient): Ingredient => ({
      ...ingredient,
      zone: storageZone(ingredient.zone) ?? "Chilled",
      dailyUse: 0,
      area: 0,
    })),
    menu: catalog.menu.map((item): MenuItem => {
      const fixedPrice = optionalNumber(item.fixedPrice);
      const pricing = fixedPrice === null
        ? { fixedPrice: null, markup: optionalNumber(item.markup) ?? 0 }
        : { fixedPrice, markup: null };
      return {
        ...item,
        ...pricing,
        storedPrice: optionalNumber(item.price) ?? undefined,
        storedCost: optionalNumber(item.cost) ?? undefined,
        storedIngredientCost: optionalNumber(item.ingredientCost) ?? undefined,
        weeklyUnits: 0,
      };
    }),
    campaigns: catalog.campaigns.filter(item => isDate(item.start) && isDate(item.end)).map(item => ({
      ...item,
      image: item.image ?? undefined,
      startTime: item.startTime?.slice(0, 5),
      endTime: item.endTime?.slice(0, 5),
      occasion: item.occasion ?? undefined,
      weekdays: typeof item.weekdays === "string" ? item.weekdays : undefined,
    })),
    festivals: catalog.festivals.filter(item => isDate(item.start) && isDate(item.end)),
    adjustments: catalog.adjustments,
    // Only overhead is supplied by the live catalog. Unavailable policy thresholds are
    // non-finite sentinels for the shared legacy pricing helpers, never displayed as numbers.
    pricingTargetsAvailable: false,
    assumptions: { overhead: catalog.overheadMultiplier, foodCostLimit: Number.NaN, minimumPromoMargin: Number.NaN,
      capacities: {Chilled:Number.NaN,Dry:Number.NaN,Frozen:Number.NaN} },
  };
}

type SalesState = ReturnType<typeof toSalesState> & { sales: SaleLine[] };
const SalesContext = createContext<{
  state: SalesState;
  bangkokTime: string;
  pending: boolean;
  notify: ReturnType<typeof useDemo>["notify"];
  saveMenu: (items: MenuItem[], reason: string, pricingOnly?: boolean) => Promise<void>;
  createMenu: (draftId: string, dish: MenuDraft) => Promise<string>;
  saveMenuAvailability: (menuId: string, availability: MenuAvailability) => Promise<void>;
  createIngredient: (draft: IngredientDraft) => Promise<void>;
  saveIngredientPrice: (id: string, cost: number) => Promise<void>;
  deleteIngredient: (id: string) => Promise<void>;
  createPromotion: (draft: Campaign) => Promise<string>;
  savePromotion: (campaign: Campaign, statusOnly?: boolean) => Promise<void>;
  checkoutInvoice: (invoiceId: string, draft: InvoiceDraft, quote: InvoiceQuote) => Promise<CheckoutResult>;
  readHistory: (date: string, signal: AbortSignal) => Promise<SaleLine[]>;
} | null>(null);

async function readSales(client: SupabaseClient, date: string | null = null, signal?: AbortSignal) {
  const query = client.rpc("sales_read_pos", { history_date: date });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error("Supabase returned invalid sale data.");
  return data as SaleLine[];
}

export function SalesProvider({ children, pos = false }: { children: ReactNode; pos?: boolean }) {
  const { t } = useLanguage();
  const { notify } = useDemo();
  const [client, setClient] = useState<SupabaseClient>();
  const [userId, setUserId] = useState<string | null>();
  const [state, setState] = useState<SalesState>();
  const [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState(false);
  const [bangkokTime, setBangkokTime] = useState(() => bangkokTimestamp(new Date()));

  useEffect(() => {
    let timer: number;
    function updateClock() {
      window.clearTimeout(timer);
      const now = new Date();
      setBangkokTime(bangkokTimestamp(now));
      timer = window.setTimeout(updateClock, 60_000 - now.getTime() % 60_000);
    }
    updateClock();
    window.addEventListener("focus", updateClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", updateClock);
    };
  }, []);

  useEffect(() => {
    try {
      const connection = getSupabaseClient();
      setClient(connection);
      const { data: { subscription } } = connection.auth.onAuthStateChange((_event, session) => {
        setUserId(session?.user.id ?? null);
      });
      return () => subscription.unsubscribe();
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Supabase could not be initialized.");
    }
  }, []);

  const load = useCallback(async () => {
    if (!client || !userId) return;
    const { data, error } = await client.rpc("sales_catalog");
    if (error) {
      const message = error.code === "PGRST202" ? "Sales has not been installed in this Supabase project yet." : error.message;
      throw new Error(message);
    }
    if (!data || !Array.isArray(data.menu)) throw new Error("Supabase returned an invalid Sales catalog.");
    if (!Number.isFinite(data.overheadMultiplier)) throw new Error("Could not load the store overhead multiplier.");
    const sales = pos ? await readSales(client) : [];
    return { ...toSalesState(data as Catalog), sales };
  }, [client, userId, pos]);

  useEffect(() => {
    if (!client) return;
    let current = true;
    setState(undefined);
    setLoadError("");
    void load().then(data => { if (current) setState(data); }, error => {
      if (current) setLoadError(error.message);
    });
    return () => { current = false; };
  }, [client, load]);

  const readHistory = useCallback((date: string, signal: AbortSignal) => {
    if (!client) throw new Error("Supabase is unavailable for this workspace.");
    return readSales(client, date, signal);
  }, [client]);

  async function write<T>(
    run: () => PromiseLike<{ data: T | null; error: { message: string } | null }>,
    shouldRefresh: (data: T | null) => boolean = () => true,
  ) {
    setPending(true);
    try {
      const { data, error } = await run();
      if (error) throw new Error(error.message);
      if (!shouldRefresh(data)) return data;
      try {
        setState(await load());
      } catch (error) {
        setLoadError(error instanceof Error ? error.message : "Refresh failed.");
      }
      return data;
    } finally {
      setPending(false);
    }
  }

  if (!client || !userId || !state || loadError) return <>
    <PageHeading title={t("Sales in Supabase")} description={t("Sign in to access the live Sales workspace.")} />
    {client && userId === null ? <OperationsSignIn client={client} /> :
      <Panel title={t(loadError ? "Unable to load Sales" : "Loading Supabase records…")}>
        {loadError && <div className="panel-form">
          <p className="notice warning" role="alert">{t(loadError)}</p>
          <button className="button" type="button" onClick={() => location.reload()}>{t("Refresh records")}</button>
          {client && userId && <button className="button" type="button" onClick={() => void client.auth.signOut()}>{t("Sign out")}</button>}
        </div>}
      </Panel>}
  </>;

  async function writeIngredient(
    connection: SupabaseClient,
    name: "sales_create_ingredient" | "sales_update_ingredient_cost" | "sales_delete_ingredient",
    args: Record<string, string | number>,
  ) {
    await write(async () => {
      const result = await connection.rpc(name, args);
      if (result.error?.code === "PGRST202") throw new Error("Ingredient editing is not installed in Supabase yet.");
      return result;
    });
  }

  return <SalesContext.Provider value={{
    state, bangkokTime, pending, notify,
    saveMenu: async (items, reason, pricingOnly = false) => {
      await write(() => client.rpc("sales_save_menu", { items, reason, pricing_only: pricingOnly }));
    },
    createMenu: async (draftId, dish) => {
      const sku = await write(() => client.rpc("sales_create_menu", { draft_id: draftId, dish }));
      if (typeof sku !== "string" || !sku) throw new Error("Supabase returned an invalid menu SKU.");
      return sku;
    },
    saveMenuAvailability: async (menuId, { sellingStatus, plannedFrom }) => {
      await write(() => client.rpc("sales_set_menu_availability", {
        menu_id: menuId, selling_status: sellingStatus, planned_from: sellingStatus === "Planned" ? plannedFrom : null,
      }));
    },
    createIngredient: ({ id, name, unit, zone, cost }) => writeIngredient(client, "sales_create_ingredient", {
      p_sku_id: id, p_name: name, p_unit: unit, p_zone: zone, p_cost: cost,
    }),
    saveIngredientPrice: (id, cost) => writeIngredient(client, "sales_update_ingredient_cost", { p_sku_id: id, p_cost: cost }),
    deleteIngredient: id => writeIngredient(client, "sales_delete_ingredient", { p_sku_id: id }),
    createPromotion: async promotion => {
      const id = await write(() => client.rpc("sales_create_promotion", { promotion }));
      if (typeof id !== "string" || !id) throw new Error("Supabase returned an invalid promotion ID.");
      return id;
    },
    savePromotion: async (promotion, statusOnly = false) => {
      await write(() => client.rpc("sales_save_promotion", { promotion, status_only: statusOnly }));
    },
    checkoutInvoice: async (invoiceId, draft, quote) => {
      const result = await write(() => client.rpc("sales_checkout_mixed_invoice", {
        invoice_id: invoiceId, ...invoiceArguments(draft), expected_quote: quote,
      }), data => data?.status === "saved");
      if (result?.status === "saved" && typeof result.invoiceKey === "string" && result.invoiceKey) {
        return { status: "saved", invoiceKey: result.invoiceKey };
      }
      if (result?.status === "quote_changed") return { status: "quote_changed", quote: parseQuote(result.quote) };
      throw new Error("Supabase returned an invalid sale result.");
    },
    readHistory,
  }}>{children}</SalesContext.Provider>;
}

export function useSales() {
  const sales = useContext(SalesContext);
  if (!sales) throw new Error("SalesProvider is required");
  return sales;
}
