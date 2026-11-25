"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { useSales } from "@/features/sales/sales-provider";
import { Empty, Panel, TableScroll } from "@/components/ui";
import { money } from "@/lib/demo";
import styles from "./menu.module.css";
import { useLanguage } from "@/lib/language";

export function IngredientCatalog() {
  const { t } = useLanguage();
  const { state } = useSales();
  const [query, setQuery] = useState("");
  const matches = [...state.ingredients].sort((a, b) => a.name.localeCompare(b.name))
    .filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));

  return <div id="ingredients" className="section-gap">
    <Panel title={t("Ingredients")} description={t("Shared ingredient catalog and base units from stock.")}>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search ingredient list")} placeholder={t("Search ingredients")}
          value={query} onChange={event => setQuery(event.target.value)} /></div>
      </div>
      {matches.length ? <TableScroll label={t("Ingredient prices table")}><table className={styles.ingredientTable}>
        <thead><tr><th scope="col">{t("Ingredient")}</th><th scope="col">{t("Unit")}</th><th scope="col">{t("Storage")}</th><th scope="col" className="numeric">{t("Unit price")}</th><th scope="col" className="numeric">{t("Recipes")}</th></tr></thead>
        <tbody>{matches.map(ingredient => {
          const recipeCount = state.menu.filter(item => item.recipe.some(line => line.ingredientId === ingredient.id)).length;
          return <tr key={ingredient.id}>
            <td><span className="stacked-data"><strong>{ingredient.name}</strong>
              <small className={styles.ingredientMeta}>{t(ingredient.unit)} · {t(ingredient.zone)} · {recipeCount} {t(recipeCount === 1 ? "recipe" : "recipes")}</small></span></td>
            <td>{t(ingredient.unit)}</td><td>{t(ingredient.zone)}</td>
            <td className="numeric">{money(ingredient.cost)}</td>
            <td className="numeric">{recipeCount}</td>
          </tr>;
        })}</tbody>
      </table></TableScroll> : <Empty message={t("No ingredients match your search.")} />}
    </Panel>
  </div>;
}
