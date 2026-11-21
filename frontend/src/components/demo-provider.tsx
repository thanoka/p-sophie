"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { demo, type Adjustment, type Assumptions, type Batch, type Campaign, type Ingredient, type MenuItem, type Order, type Waste } from "@/lib/demo";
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
  suppliers: Supplier[];
};

const initial: DemoState = {
  profile: demo.profile, assumptions: demo.assumptions, ingredients: demo.ingredients,
  batches: demo.batches, menu: demo.menu, waste: demo.waste,
  campaigns: demo.campaigns as Campaign[], orders: [], adjustments: [], suppliers: mergeSupplierDirectory([], demo.ingredients),
};
const storageKey = "stocksophie-demo-v1";
const promotionExampleIds = new Set(["CP-103", "CP-104", "CP-105", "CP-106"]);

const DemoContext = createContext<{
  state: DemoState;
  update: (operation: (previous: DemoState) => DemoState) => void;
  notify: (message: string) => void;
  reset: () => void;
} | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(initial);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const restored: DemoState = { ...initial, ...JSON.parse(saved) };
        const ingredients = new Set(restored.ingredients.map(ingredient => ingredient.id));
        const additions = initial.ingredients.filter(ingredient => !ingredients.has(ingredient.id));
        const newIngredientIds = new Set(additions.map(ingredient => ingredient.id));
        const batches = new Set(restored.batches.map(batch => batch.id));
        const campaignIds = new Set(restored.campaigns.map(campaign => campaign.id));
        setState({
          ...restored,
          suppliers: mergeSupplierDirectory(restored.suppliers, [...restored.ingredients, ...additions]),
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
      // Some browser contexts disable persistent storage.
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
        {message && <><span className="toast-mark" aria-hidden="true">✓</span>{message}</>}
      </div>
    </DemoContext.Provider>
  );
}

export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("DemoProvider is required");
  return context;
}
