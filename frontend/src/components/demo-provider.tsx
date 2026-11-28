"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { demo, type Adjustment, type Assumptions, type Batch, type Campaign, type Ingredient, type MenuItem, type Order, type Waste } from "@/lib/demo";
import type { DailyStockClose } from "@/lib/daily-stock";
import type { SaleLine } from "@/lib/pos";
import { useLanguage } from "@/lib/language";
import { mergeSupplierDirectory, type Supplier } from "@/lib/suppliers";

type DemoState = {
  profile: typeof demo.profile;
  assumptions: Assumptions;
  ingredients: Ingredient[];
  batches: Batch[];
  menu: MenuItem[];
  waste: Waste[];
  campaigns: Campaign[];
  orders: Order[];
  adjustments: Adjustment[];
  sales: SaleLine[];
  suppliers: Supplier[];
  stockCloses: DailyStockClose[];
};

const initial: DemoState = {
  profile: demo.profile, assumptions: demo.assumptions, ingredients: demo.ingredients,
  batches: demo.batches, menu: demo.menu, waste: demo.waste,
  campaigns: demo.campaigns as Campaign[], orders: [], adjustments: [], sales: [],
  suppliers: mergeSupplierDirectory([], demo.ingredients),
  stockCloses: [],
};
const storageKeys = ["stocksophie-demo-v1", "stocksophie-workflows-v1", "stocksophie-forecast-trial-v1"] as const;
type StorageKey = (typeof storageKeys)[number];
const promotionExampleIds = new Set(["CP-103", "CP-104", "CP-105", "CP-106"]);

function readSavedWorkspace() {
  let saved: Partial<DemoState> | null = null;
  let key: StorageKey | null = null;
  let defaultKey: StorageKey | null = null;
  for (const candidate of storageKeys) {
    const serialized = localStorage.getItem(candidate);
    if (serialized === null) {
      if (candidate === storageKeys[0]) defaultKey = candidate;
      continue;
    }
    try {
      const snapshot = JSON.parse(serialized) as Partial<DemoState> | null;
      if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) continue;
      const valid = (Object.keys(initial) as (keyof DemoState)[]).every(field => {
        const value = snapshot[field];
        return value === undefined || (Array.isArray(initial[field]) ? Array.isArray(value) : value !== null && typeof value === "object" && !Array.isArray(value));
      });
      if (!valid) continue;
      // Older copies supply fields missing from the active workspace. Keep overlapping collections intact.
      saved = { ...(saved ?? {}), ...snapshot };
      key = candidate;
    } catch {
      // Keep unreadable copies intact and try the remaining saved workspaces.
    }
  }
  return { saved, key: key ?? defaultKey };
}

type NoticeTone = "success" | "warning" | "error";

const DemoContext = createContext<{
  state: DemoState;
  update: (operation: (previous: DemoState) => DemoState) => void;
  notify: (message: string, tone?: NoticeTone) => void;
  reset: () => void;
} | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [state, setState] = useState(initial);
  const [storageKey, setStorageKey] = useState<StorageKey | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: NoticeTone } | null>(null);

  function notify(message: string, tone: NoticeTone = "success") {
    setNotice({ message, tone });
  }

  useEffect(() => {
    try {
      const { saved, key } = readSavedWorkspace();
      if (saved) {
        const restored: DemoState = { ...initial, ...saved };
        const ingredients = new Set(restored.ingredients.map(ingredient => ingredient.id));
        const additions = initial.ingredients.filter(ingredient => !ingredients.has(ingredient.id));
        const newIngredientIds = new Set(additions.map(ingredient => ingredient.id));
        const batches = new Set(restored.batches.map(batch => batch.id));
        const campaignIds = new Set(restored.campaigns.map(campaign => campaign.id));
        setState({
          ...restored,
          profile: { ...initial.profile, ...saved.profile },
          suppliers: mergeSupplierDirectory(saved.suppliers, [...restored.ingredients, ...additions]),
          ingredients: [...restored.ingredients, ...additions],
          batches: [...restored.batches, ...initial.batches.filter(batch => newIngredientIds.has(batch.ingredientId) && !batches.has(batch.id))],
          campaigns: [...restored.campaigns, ...initial.campaigns.filter(campaign => promotionExampleIds.has(campaign.id) && !campaignIds.has(campaign.id))],
        });
      }
      setStorageKey(key);
    } catch {
      // The demo remains usable in memory when browser storage is unavailable.
    }
  }, []);

  useEffect(() => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      setNotice({ message: "Browser storage is unavailable or full. These changes will be lost on reload.", tone: "error" });
    }
  }, [storageKey, state]);

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), 4400);
    return () => clearTimeout(timeout);
  }, [notice]);

  return (
    <DemoContext.Provider value={{
      state, update: setState, notify,
      reset: () => { setState(initial); notify("Demo data restored."); },
    }}>
      {children}
      <div className={notice ? "toast visible" : "toast"} role="status" data-tone={notice?.tone}>
        {notice && <><span className="toast-mark" aria-hidden="true">{notice.tone === "success" ? "✓" : "!"}</span>{t(notice.message)}</>}
      </div>
    </DemoContext.Provider>
  );
}

export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("DemoProvider is required");
  return context;
}
