"use client";

import { useRef, useState, type FormEvent } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useSales } from "@/features/sales/sales-provider";
import { Empty, Field, Modal, Panel, Select, TableScroll } from "@/components/ui";
import { zones, type Ingredient } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import styles from "./menu.module.css";

type IngredientAction =
  | { mode: "add" }
  | { mode: "edit" | "delete"; ingredient: Ingredient };

export function IngredientCatalog() {
  const { locale, t } = useLanguage();
  const { state, pending } = useSales();
  const [query, setQuery] = useState("");
  const [action, setAction] = useState<IngredientAction | null>(null);
  const search = query.trim().toLowerCase();
  const unitPrice = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: 6 });
  const matches = [...state.ingredients].sort((a, b) => a.name.localeCompare(b.name))
    .filter(item => item.name.toLowerCase().includes(search) || item.id.toLowerCase().includes(search));

  return <div id="ingredients" className="section-gap">
    <Panel title="Ingredients" description="Shared ingredient catalog and base units from stock."
      actions={<button className="button primary" type="button" disabled={pending} onClick={() => setAction({ mode: "add" })}>
        <Plus size={16} aria-hidden="true" />{t("Add ingredient")}
      </button>}>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search ingredient list")} placeholder={t("Search ingredients")}
          value={query} onChange={event => setQuery(event.target.value)} /></div>
      </div>
      {matches.length ? <TableScroll label={t("Ingredient prices table")}><table className={styles.ingredientTable}>
        <thead><tr>
          <th scope="col">{t("Ingredient")}</th><th scope="col">{t("Unit")}</th><th scope="col">{t("Storage")}</th>
          <th scope="col" className="numeric">{t("Unit price")}</th><th scope="col" className="numeric">{t("Recipes")}</th>
          <th scope="col" className="numeric">{t("Actions")}</th>
        </tr></thead>
        <tbody>{matches.map(ingredient => {
          const recipeCount = state.menu.filter(item => item.recipe.some(line => line.ingredientId === ingredient.id)).length;
          const deleteLabel = t("Delete {1}", ingredient.name);
          return <tr key={ingredient.id}>
            <td><span className="stacked-data"><strong>{ingredient.name}</strong><small>{ingredient.id}</small>
              <small className={styles.ingredientMeta}>{t(ingredient.unit)} · {t(ingredient.zone)} · {recipeCount} {t(recipeCount === 1 ? "recipe" : "recipes")}</small></span></td>
            <td>{t(ingredient.unit)}</td><td>{t(ingredient.zone)}</td>
            <td className="numeric">{ingredient.cost == null ? "—" : unitPrice.format(ingredient.cost)}</td>
            <td className="numeric">{recipeCount}</td>
            <td><div className={styles.ingredientActions}>
              <button className="icon-button outline" type="button" disabled={pending}
                aria-label={t("Edit price for {1}", ingredient.name)} title={t("Edit price")}
                onClick={() => setAction({ mode: "edit", ingredient })}><Pencil size={15} aria-hidden="true" /></button>
              <button className="icon-button outline" type="button" disabled={pending || recipeCount > 0}
                aria-label={deleteLabel} title={recipeCount ? t("This ingredient is used in recipes. Remove it from those recipes before deleting.") : deleteLabel}
                onClick={() => setAction({ mode: "delete", ingredient })}><Trash2 size={15} aria-hidden="true" /></button>
            </div></td>
          </tr>;
        })}</tbody>
      </table></TableScroll> : <Empty message="No ingredients match your search." />}
    </Panel>
    {action && <IngredientDialog action={action} onClose={() => setAction(null)} />}
  </div>;
}

function IngredientDialog({ action, onClose }: { action: IngredientAction; onClose: () => void }) {
  const { t } = useLanguage();
  const { createIngredient, saveIngredientPrice, deleteIngredient, notify } = useSales();
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ingredient = action.mode === "add" ? null : action.ingredient;
  const title = action.mode === "add" ? "Add ingredient" : action.mode === "edit" ? "Edit ingredient price" : "Delete ingredient?";
  const submitLabel = action.mode === "add" ? "Add ingredient" : action.mode === "edit" ? "Save price" : "Delete ingredient";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = new FormData(event.currentTarget);
    const enteredPrice = String(form.get("price") ?? "").trim();
    const price = Number(enteredPrice);
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      if (action.mode !== "delete" && (!enteredPrice || !Number.isFinite(price) || price < 0)) {
        throw new Error("Enter a nonnegative unit price with up to six decimal places.");
      }
      if (action.mode === "add") {
        const storage = String(form.get("zone"));
        const zone = zones.find(value => value === storage);
        if (!zone) throw new Error("Choose a storage zone.");
        await createIngredient({
          id: String(form.get("sku")).trim(), name: String(form.get("name")).trim(),
          unit: String(form.get("unit")), zone, cost: price,
        });
        notify("Ingredient added.");
      } else if (action.mode === "edit") {
        await saveIngredientPrice(action.ingredient.id, price);
        notify("Ingredient price saved.");
      } else {
        await deleteIngredient(action.ingredient.id);
        notify("Ingredient deleted.");
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the ingredient.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <Modal title={title} description={ingredient?.name} onClose={() => { if (!saving.current) onClose(); }}>
    <form className="form-stack" onSubmit={submit}>
      {action.mode === "add" && <>
        <Field label="Ingredient name"><input name="name" required maxLength={100} data-modal-autofocus /></Field>
        <Field label="SKU ID"><input name="sku" required maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9_.\-]{0,63}" /></Field>
        <div className="field-grid">
          <Field label="Base unit">
            <Select name="unit" required defaultValue=""><option value="">{t("Choose a base unit")}</option>
              {["g", "ml", "pcs."].map(unit => <option key={unit} value={unit}>{t(unit)}</option>)}
            </Select>
          </Field>
          <Field label="Storage zone">
            <Select name="zone" required defaultValue=""><option value="">{t("Choose a storage zone.")}</option>
              {zones.map(zone => <option key={zone} value={zone}>{t(zone)}</option>)}
            </Select>
          </Field>
        </div>
      </>}
      {action.mode === "delete"
        ? <p>{t("Remove this ingredient from the shared catalog?")}</p>
        : <Field label="Unit price (USD)" hint={ingredient ? t("Price per {1}", t(ingredient.unit)) : t("Enter the price for one base unit.")}>
          <input name="price" type="number" inputMode="decimal" required min="0" max="1000000" step="0.000001"
            defaultValue={ingredient?.cost ?? ""} data-modal-autofocus={action.mode === "edit" || undefined} />
        </Field>}
      {error && <p className="notice warning" role="alert">{t(error)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" disabled={busy} onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className={action.mode === "delete" ? "button " + styles.deleteIngredient : "button primary"} disabled={busy}>
          {t(submitLabel)}
        </button>
      </div>
    </form>
  </Modal>;
}
