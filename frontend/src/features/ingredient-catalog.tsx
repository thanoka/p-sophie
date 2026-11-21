"use client";

import { useState } from "react";
import { Pencil, Plus, Search } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Empty, Field, Modal, Panel, Select, TableScroll } from "@/components/ui";
import { demo, money, priceMenu, round, zones, type Ingredient } from "@/lib/demo";
import styles from "./menu.module.css";

export function IngredientCatalog() {
  const { state } = useDemo();
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<"add" | Ingredient | null>(null);
  const matches = [...state.ingredients].sort((a, b) => a.name.localeCompare(b.name))
    .filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));

  return <div id="ingredients" className="section-gap">
    <Panel title="Ingredients" description="Add ingredients for recipes or update the price per unit."
      actions={<button type="button" className="button primary" onClick={() => setDialog("add")}><Plus size={17} />Add ingredient</button>}>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search ingredient list" placeholder="Search ingredients"
          value={query} onChange={event => setQuery(event.target.value)} /></div>
      </div>
      {matches.length ? <TableScroll label="Ingredient prices table"><table className={styles.ingredientTable}>
        <thead><tr><th scope="col">Ingredient</th><th scope="col">Unit</th><th scope="col">Storage</th><th scope="col" className="numeric">Unit price</th><th scope="col" className="numeric">Recipes</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{matches.map(ingredient => {
          const recipeCount = state.menu.filter(item => item.recipe.some(line => line.ingredientId === ingredient.id)).length;
          return <tr key={ingredient.id}>
            <td><span className="stacked-data"><strong>{ingredient.name}</strong>
              <small className={styles.ingredientMeta}>{ingredient.unit} · {ingredient.zone} · {recipeCount} {recipeCount === 1 ? "recipe" : "recipes"}</small></span></td>
            <td>{ingredient.unit}</td><td>{ingredient.zone}</td>
            <td className="numeric">{money(ingredient.cost)}</td>
            <td className="numeric">{recipeCount}</td>
            <td className="row-action"><button type="button" className="button compact" aria-label={`Edit unit price for ${ingredient.name}`} onClick={() => setDialog(ingredient)}><Pencil size={14} aria-hidden="true" /><span>Edit unit price</span></button></td>
          </tr>;
        })}</tbody>
      </table></TableScroll> : <Empty message="No ingredients match your search." />}
    </Panel>
    {dialog && <IngredientForm ingredient={dialog === "add" ? undefined : dialog} onClose={() => setDialog(null)}
      onAdded={() => setQuery("")} />}
  </div>;
}

function IngredientForm({ ingredient, onClose, onAdded }: { ingredient?: Ingredient; onClose: () => void; onAdded: () => void }) {
  const { state, update, notify } = useDemo();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("kg");
  const [zone, setZone] = useState("Dry");
  const [price, setPrice] = useState(ingredient ? String(ingredient.cost) : "");
  const cleanName = name.trim();
  const cost = round(Number(price));
  const duplicate = state.ingredients.some(item => item.name.toLowerCase() === cleanName.toLowerCase());
  const validPrice = price !== "" && Number.isFinite(cost) && cost >= 0 && cost <= 10000;
  const valid = validPrice && (ingredient ? cost !== ingredient.cost : Boolean(cleanName && !duplicate));

  return <Modal title={ingredient ? `Edit unit price for ${ingredient.name}` : "Add ingredient"} onClose={onClose}>
    <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      if (!valid) return;
      const id = crypto.randomUUID();
      if (ingredient) {
        update(previous => {
          const ingredients = previous.ingredients.map(item => item.id === ingredient.id ? { ...item, cost } : item);
          const adjustments = previous.menu.filter(item => item.recipe.some(line => line.ingredientId === ingredient.id)).map(item => ({
            id: `${id}-${item.id}`, name: item.name, date: demo.asOf,
            before: priceMenu(item, previous.ingredients, previous.assumptions).margin,
            after: priceMenu(item, ingredients, previous.assumptions).margin,
            reason: `Updated ${ingredient.name} unit price`,
          }));
          return { ...previous, ingredients, adjustments: [...adjustments, ...previous.adjustments] };
        });
        notify("Unit price updated. Recipe costs recalculated.");
      } else {
        update(previous => ({ ...previous, ingredients: [...previous.ingredients, {
          id, name: cleanName, unit, zone, cost, supplier: "Unassigned", leadDays: 0, minimumOrder: 0, dailyUse: 0, area: 0,
        }] }));
        onAdded();
        notify("Ingredient added to the recipe list.");
      }
      onClose();
    }}>
      {!ingredient && <>
        <Field label="Ingredient name"><input required maxLength={65} value={name} onChange={event => setName(event.target.value)} /></Field>
        {duplicate && <p className="notice warning">An ingredient already uses this name.</p>}
        <div className="field-grid">
          <Field label="Unit"><Select value={unit} onChange={event => setUnit(event.target.value)}>
            <option value="kg">Kilogram (kg)</option><option value="L">Liter (L)</option><option value="each">Each</option>
          </Select></Field>
          <Field label="Storage"><Select value={zone} onChange={event => setZone(event.target.value)}>
            {zones.map(value => <option key={value}>{value}</option>)}
          </Select></Field>
        </div>
      </>}
      <Field label={`Price per ${ingredient?.unit ?? unit} (USD)`}><input type="number" min="0" max="10000" step=".01" required value={price}
        onChange={event => setPrice(event.target.value)} /></Field>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>Cancel</button>
        <button type="submit" className="button primary" disabled={!valid}>{ingredient ? "Save unit price" : "Add ingredient"}</button>
      </div>
    </form>
  </Modal>;
}
