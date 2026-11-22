"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { demo, type Adjustment, type Assumptions, type Batch, type Campaign, type Ingredient, type MenuItem, type Order, type Waste } from "@/lib/demo";
import type { SaleLine } from "@/lib/pos";
import { useLanguage } from "@/lib/language";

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
};

const initial: DemoState = {
  profile: demo.profile, assumptions: demo.assumptions, ingredients: demo.ingredients,
  batches: demo.batches, menu: demo.menu, waste: demo.waste,
  campaigns: demo.campaigns as Campaign[], orders: [], adjustments: [], sales: [],
};
const originalStorageKey = "stocksophie-demo-v1";
const checkpointStorageKey = "stocksophie-workflows-v1";
const storageKey = "stocksophie-forecast-trial-v1";
const promotionExampleIds = new Set(["CP-103", "CP-104", "CP-105", "CP-106"]);

const DemoContext = createContext<{
  state: DemoState;
  update: (operation: (previous: DemoState) => DemoState) => void;
  notify: (message: string) => void;
  reset: () => void;
} | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [state, setState] = useState(initial);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey) ?? localStorage.getItem(checkpointStorageKey) ?? localStorage.getItem(originalStorageKey);
      if (saved) {
        const restored: DemoState = { ...initial, ...JSON.parse(saved) };
        const ingredients = new Set(restored.ingredients.map(ingredient => ingredient.id));
        const additions = initial.ingredients.filter(ingredient => !ingredients.has(ingredient.id));
        const newIngredientIds = new Set(additions.map(ingredient => ingredient.id));
        const batches = new Set(restored.batches.map(batch => batch.id));
        const campaignIds = new Set(restored.campaigns.map(campaign => campaign.id));
        setState({
          ...restored,
          ingredients: [...restored.ingredients, ...additions],
          batches: [...restored.batches, ...initial.batches.filter(batch => newIngredientIds.has(batch.ingredientId) && !batches.has(batch.id))],
          campaigns: [...restored.campaigns, ...initial.campaigns.filter(campaign => promotionExampleIds.has(campaign.id) && !campaignIds.has(campaign.id))],
        });
      }
    } catch {
      // The demo remains usable in memory when browser storage is unavailable.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      setMessage("Browser storage is unavailable or full. These changes will be lost on reload.");
    }
  }, [ready, state]);

  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(""), 4400);
    return () => clearTimeout(timeout);
  }, [message]);

  return (
    <DemoContext.Provider value={{
      state, update: setState, notify: setMessage,
      reset: () => { setState(initial); setMessage("Demo data restored."); },
    }}>
      {children}
      <div className={message ? "toast visible" : "toast"} role="status">
        {message && <><span className="toast-mark" aria-hidden="true">✓</span>{t(message)}</>}
      </div>
    </DemoContext.Provider>
  );
}

export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("DemoProvider is required");
  return context;
}
