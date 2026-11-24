"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ClipboardList, Download, History, LayoutGrid, Percent, Plus, Search, SlidersHorizontal, Table2, Utensils, X } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, Metric, Modal, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { campaignEconomics, demo, downloadCsv, money, number, percent, priceMenu, round, total, type Ingredient, type MenuItem } from "@/lib/demo";
import styles from "./menu.module.css";
import { IngredientCatalog } from "./ingredient-catalog";
import { useLanguage } from "@/lib/language";

const mealPhotos = new Set(["rib-eye", "beef-burger", "salmon-plate", "caesar", "lamb-rack", "ragu", "fries", "vegetables", "tea", "extra-butter"]);

export function MenuMargins() {
  const { formatDate, t } = useLanguage();
  const { state, notify } = useDemo();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [hash, setHash] = useState("");
  const [dialog, setDialog] = useState<{ type: "pricing"; item: MenuItem } | { type: "recipe"; item?: MenuItem } | { type: "category" | "history" } | null>(null);
  const dishHeading = useRef<HTMLHeadingElement>(null);
  const section = hash === "#ingredients" ? "ingredients" : "dishes";
  const categories = Array.from(new Set(state.menu.map(item => item.category))).sort();
  const priced = state.menu.map(item => ({ ...item, ...priceMenu(item, state.ingredients, state.assumptions) }));
  const flagged = priced.filter(item => item.foodCost > state.assumptions.foodCostLimit).length;
  const filtered = priced.filter(item => (category === "all" || item.category === category) &&
    (filter === "all" || item.foodCost > state.assumptions.foodCostLimit) &&
    `${item.name} ${item.category} ${t(item.category)}`.toLowerCase().includes(query.trim().toLowerCase()));
  const close = () => setDialog(null);
  const selected = priced.find(item => hash === `#menu-${item.id}`);
  const selectedId = selected?.id;

  useEffect(() => {
    function reveal() {
      setHash(window.location.hash);
      setDialog(null);
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    dishHeading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [selectedId]);

  function exportMenu() {
    downloadCsv("stocksophie-menu-margins.csv", [
      ["Menu item", "Category", "Ingredient cost USD", "Total cost USD", "Price USD", "Margin %", "Food cost %"],
      ...filtered.map(item => [item.name, item.category, round(item.ingredientCost), round(item.cost), item.price, round(item.margin), round(item.foodCost)]),
    ]);
    notify("Menu report downloaded.");
  }

  return <>
    {selected ? <section className={styles.dishDetail} id={`menu-${selected.id}`}>
      <a className={`button compact ${styles.backLink}`} href="#dishes"><ArrowLeft size={15} aria-hidden="true" />{t("Back to menu")}</a>
      <div className={styles.detailHeader}>
        <div className={styles.detailIntro}>
          <Badge tone="info">{t(selected.category)}</Badge>
          <h1 ref={dishHeading} tabIndex={-1}>{selected.name}</h1>
          <dl className={styles.detailStats}>
            <div><dt>{t("Selling price")}</dt><dd>{money(selected.price)}</dd></div>
            <div><dt>{t("Margin")}</dt><dd>{percent(selected.margin)}</dd></div>
            <div><dt>{t("Food cost")}</dt><dd>{percent(selected.foodCost)}</dd></div>
          </dl>
          <div className={styles.detailActions}>
            <button type="button" className="button primary" onClick={() => setDialog({ type: "recipe", item: selected })}>{t("Edit dish, price & recipe")}</button>
            <button type="button" className="button" onClick={() => setDialog({ type: "pricing", item: selected })}>{t("Review pricing")}</button>
          </div>
        </div>
        <DishPhoto item={selected} detail />
      </div>
      <section className={styles.recipePanel} aria-label={t("Recipe (BOM)")}>
        <h2>{t("Recipe (BOM)")}</h2>
        <RecipeBom recipe={selected.recipe} ingredients={state.ingredients} />
      </section>
    </section> : <div id="dishes">
    <PageHeading title={t("Menu & margins")} description={t("Manage dishes, recipes, and ingredient prices.")}
      actions={section === "dishes" && <><button type="button" className="button" onClick={() => setDialog({ type: "category" })}><SlidersHorizontal size={17} />{t("Adjust category")}</button><button type="button" className="button primary" onClick={() => setDialog({ type: "recipe" })}><Plus size={17} />{t("Add menu item")}</button></>} />
    <div className="segmented" role="group" aria-label={t("Menu section")}>
      <a href="#dishes" aria-current={section === "dishes" ? "true" : undefined}>{t("Dishes")}</a>
      <a href="#ingredients" aria-current={section === "ingredients" ? "true" : undefined}>{t("Ingredients")}</a>
    </div>
    {section === "ingredients" ? <IngredientCatalog /> : <>
    <div className="metrics three section-gap">
      <Metric label={t("Average menu margin")} icon={Percent} value={percent(total(priced.map(item => item.margin)) / priced.length)}><span>{t("Across")} {priced.length} {t("active items")}</span></Metric>
      <Metric label={t("Food cost ceiling")} icon={Utensils} value={percent(state.assumptions.foodCostLimit)}><span>{t("Ingredient cost as a share of price")}</span></Metric>
      <Metric label={t("Items over ceiling")} icon={ClipboardList} value={number(flagged)}><span>{flagged ? t("Review recipes or pricing") : t("All items within the limit")}</span></Metric>
    </div>
    <Panel title={t("Menu pricing")} description={t("Open a dish to see its ingredients and review pricing.")} className="section-gap"
      actions={<><button type="button" className="button" onClick={() => setDialog({ type: "history" })}><History size={16} />{t("History")}</button>
        <button type="button" className="icon-button outline" aria-label={t("Download menu CSV")} title={t("Download menu CSV")} onClick={exportMenu} disabled={!filtered.length}><Download size={17} /></button></>}>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search menu")} placeholder={t("Search menu")} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <Select aria-label={t("Menu category")} value={category} onChange={event => setCategory(event.target.value)}><option value="all">{t("All categories")}</option>{categories.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select>
        <Select aria-label={t("Food cost status")} value={filter} onChange={event => setFilter(event.target.value)}><option value="all">{t("All food cost statuses")}</option><option value="flagged">{t("Over ceiling")}</option></Select>
        <div className={`segmented ${styles.viewToggle}`} role="group" aria-label={t("Menu view")}>
          <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")}><LayoutGrid size={15} aria-hidden="true" />{t("Cards")}</button>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}><Table2 size={15} aria-hidden="true" />{t("Table")}</button>
        </div>
      </div>
      {filtered.length === 0 ? <Empty message={t("No menu items match these filters.")} /> : view === "cards" ?
        <div className={styles.cards}>{filtered.map(item => <MealCard key={item.id} item={item}
          foodCostLimit={state.assumptions.foodCostLimit} />)}</div> :
        <TableScroll label={t("Menu pricing table")}><table>
        <thead><tr><th>{t("Menu item")}</th><th>{t("Category")}</th><th className="numeric">{t("Total cost")}</th><th className="numeric">{t("Price")}</th><th className="numeric">{t("Margin")}</th><th className="numeric">{t("Food cost")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead>
        <tbody>{filtered.map(item => <tr key={item.id}>
          <td><a className="table-link" href={`#menu-${item.id}`}><span className="table-icon"><Utensils size={15} /></span>{item.name}</a></td>
          <td>{t(item.category)}</td><td className="numeric">{money(item.cost)}</td><td className="numeric">{money(item.price)}</td><td className="numeric">{percent(item.margin)}</td>
          <td className="numeric"><Badge tone={item.foodCost > state.assumptions.foodCostLimit ? "red" : "green"}>{percent(item.foodCost)}</Badge></td>
          <td className="row-action"><a className="button compact" href={`#menu-${item.id}`} aria-label={t("Open recipe and pricing for {1}", item.name)}>{t("Recipe & pricing")}</a></td>
        </tr>)}</tbody>
      </table></TableScroll>}
    </Panel>
    </>}
    </div>}
    {dialog?.type === "pricing" && <PriceDialog item={dialog.item} onClose={close} />}
    {dialog?.type === "recipe" && <DishEditor item={dialog.item} onClose={close} onSaved={() => { setQuery(""); setCategory("all"); setFilter("all"); }} />}
    {dialog?.type === "category" && <PriceDialog onClose={close} />}
    {dialog?.type === "history" && <Modal title={t("Adjustment history")} description={t("Saved changes and the reasons recorded for them.")} onClose={close}>
      {state.adjustments.length ? <ul className="dialog-list audit-list">{state.adjustments.map(entry => <li key={entry.id}>
        <strong>{entry.name}</strong><span>{percent(entry.before)} → {percent(entry.after)} {t("margin")}</span><small>{entry.reason} · {formatDate(entry.date, true)}</small>
      </li>)}</ul> : <Empty message={t("Saved pricing and ingredient changes will appear here.")} />}
    </Modal>}
  </>;
}

function DishPhoto({ item, detail = false }: { item: MenuItem; detail?: boolean }) {
  return <div className={`${styles.photo} ${detail ? styles.detailPhoto : ""}`}>
    {mealPhotos.has(item.id) ? <img src={`/meals/${item.id}.webp`} alt="" loading={detail ? "eager" : "lazy"} width={680} height={452} /> :
      <span className={styles.photoPlaceholder}><Utensils size={35} strokeWidth={1.35} aria-hidden="true" /></span>}
  </div>;
}

function MealCard({ item, foodCostLimit }: {
  item: MenuItem & ReturnType<typeof priceMenu>;
  foodCostLimit: number;
}) {
  const { t } = useLanguage();
  const overLimit = item.foodCost > foodCostLimit;
  return <a className={styles.card} href={`#menu-${item.id}`} aria-label={t("View recipe and pricing for {1}", item.name)}>
    <div className={styles.photoFrame}>
      <DishPhoto item={item} />
      <span className={styles.category}>{t(item.category)}</span>
    </div>
    <div className={styles.cardBody}>
      <div className={styles.cardTitle}><h3>{item.name}</h3><strong>{money(item.price)}</strong></div>
      <dl className={styles.cardStats}>
        <div><dt>{t("Margin")}</dt><dd>{percent(item.margin)}</dd></div>
        <div><dt>{t("Food cost")}</dt><dd className={overLimit ? "negative" : undefined}>{percent(item.foodCost)}</dd></div>
        <div><dt>{t("Total cost")}</dt><dd>{money(item.cost)}</dd></div>
      </dl>
      <div className={styles.cardFooter}>
        <Badge tone={overLimit ? "red" : "green"}>{overLimit ? t("Over cost limit") : t("Within cost limit")}</Badge>
        <span>{t("View recipe")} <ArrowUpRight size={14} aria-hidden="true" /></span>
      </div>
    </div>
  </a>;
}

function RecipeBom({ recipe, ingredients }: {
  recipe: MenuItem["recipe"]; ingredients: Ingredient[];
}) {
  const { t } = useLanguage();
  const lines = recipe.map(line => {
    const ingredient = ingredients.find(record => record.id === line.ingredientId);
    return { ...line, ingredient, cost: line.quantity * (ingredient?.cost ?? 0) };
  });
  return <>
    <ul className={styles.bomList} aria-label={t("Recipe ingredients")}>
      {lines.map(({ ingredientId, ingredient, quantity, cost }) => <li key={ingredientId}>
        <span className={styles.bomName}>
          <strong>{ingredient?.name ?? ingredientId}</strong>
          {ingredient && <small>{money(ingredient.cost)} / {t(ingredient.unit)}</small>}
        </span>
        <span>{number(quantity, 3)} {ingredient ? t(ingredient.unit) : ""}</span>
        <strong className={styles.bomCost}>{money(cost)}</strong>
      </li>)}
    </ul>
    <p className={styles.bomTotal}>{t("Recipe cost per serving")} <strong>{money(total(lines.map(line => line.cost)))}</strong></p>
  </>;
}

function PriceDialog({ item, onClose }: { item?: MenuItem; onClose: () => void }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const categories = Array.from(new Set(state.menu.filter(menu => menu.fixedPrice === null).map(menu => menu.category))).sort();
  const [category, setCategory] = useState(categories.includes("Steak") ? "Steak" : categories[0]);
  const selected = item ? [item] : state.menu.filter(menu => menu.category === category && menu.fixedPrice === null);
  const defaultMarkup = (item ?? state.menu.find(menu => menu.category === category && menu.fixedPrice === null))?.markup ?? 150;
  const [mode, setMode] = useState("markup");
  const [input, setInput] = useState(String(defaultMarkup));
  const [discount, setDiscount] = useState("15");
  const [reason, setReason] = useState("");
  const fixed = item?.fixedPrice != null;
  const parsed = Number(input);
  const limit = mode === "markup" ? 600 : 85;
  const valid = input !== "" && Number.isFinite(parsed) && parsed >= 0 && parsed <= limit;
  const markup = valid ? mode === "markup" ? parsed : round(parsed / (100 - parsed) * 100) : defaultMarkup;
  const simulatedDiscount = Math.min(95, Math.max(0, Number(discount) || 0));
  const rows = selected.map(menu => {
    const before = priceMenu(menu, state.ingredients, state.assumptions);
    const after = priceMenu(menu, state.ingredients, state.assumptions, markup);
    const discounted = campaignEconomics([menu.fixedPrice === null ? { ...menu, markup } : menu], state.ingredients, state.assumptions, simulatedDiscount);
    return { menu, before, after, discounted };
  });
  const changed = rows.some(({ menu }) => menu.markup !== markup);
  const row = rows[0];

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !reason.trim() || fixed || !changed) return;
    const id = crypto.randomUUID();
    const adjustments = rows.filter(({ menu }) => menu.markup !== markup).map(({ menu, before, after }) => ({
      id: `${id}-${menu.id}`, name: menu.name, before: before.margin, after: after.margin, reason: reason.trim(), date: demo.asOf,
    }));
    update(previous => ({ ...previous,
      menu: previous.menu.map(menu => menu.fixedPrice === null && selected.some(record => record.id === menu.id) ? { ...menu, markup } : menu),
      adjustments: [...adjustments, ...previous.adjustments],
    }));
    notify(item ? "Menu pricing updated." : t("{1} menu items updated.", adjustments.length));
    onClose();
  }

  return <Modal title={item?.name ?? t("Adjust category pricing")} description={fixed ? t("This item uses a fixed menu price.") : t("Compare current pricing with a new markup or target margin.")} onClose={onClose}>
    <form className="form-stack" onSubmit={save}>
      {!item && <Field label={t("Menu category")}><Select value={category} onChange={event => {
        const value = event.target.value;
        setCategory(value);
        setMode("markup");
        setInput(String(state.menu.find(menu => menu.category === value && menu.fixedPrice === null)?.markup ?? 150));
      }}>{categories.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select></Field>}
      {!fixed && <>
        <div className="field-grid">
          <Field label={t("Adjustment method")}><Select value={mode} onChange={event => {
            const value = event.target.value;
            setInput(String(value === "margin" ? round(markup / (100 + markup) * 100) : markup));
            setMode(value);
          }}><option value="markup">{t("Markup on cost")}</option><option value="margin">{t("Target margin")}</option></Select></Field>
          <Field label={mode === "markup" ? t("Markup (%)") : t("Target margin (%)")}>
            <input type="number" step="0.01" min={0} max={limit} value={input} required onChange={event => setInput(event.target.value)} />
          </Field>
        </div>
        <label className="slider-label"><span>0%</span><input type="range" min={0} max={limit} step={1} value={valid ? parsed : 0} aria-label={mode === "markup" ? t("Markup slider") : t("Target margin slider")} onChange={event => setInput(event.target.value)} /><span>{limit}%</span></label>
      </>}
      <Field label={t("Simulate a promotion discount (%)")}><input type="number" min={0} max={95} step="0.1" value={discount} onChange={event => setDiscount(event.target.value)} /></Field>
      {item && <div className="detail-box">
        <div><span>{t("Recipe cost")}</span><strong>{money(row.after.ingredientCost)}</strong></div>
        <div><span>{t("Cost incl. overhead")}</span><strong>{money(row.after.cost)}</strong></div>
        <div><span>{t("Proposed profit")}</span><strong>{money(row.after.profit)}</strong></div>
      </div>}
      <TableScroll label={t("Pricing scenario table")} className="inset-table"><table>
        <thead><tr>{!item && <th>{t("Item")}</th>}<th>{t("Price")}</th><th>{t("Margin")}</th><th>{t("Food cost")}</th><th>{t("After discount")}</th></tr></thead>
        <tbody>{rows.map(({ menu, before, after, discounted }) => <tr key={menu.id}>
          {!item && <td>{menu.name}</td>}
          <td><span className="stacked-data"><small>{money(before.price)}</small><strong>{money(after.price)}</strong></span></td>
          <td><span className="stacked-data"><small>{percent(before.margin)}</small><strong>{percent(after.margin)}</strong></span></td>
          <td><Badge tone={after.foodCost > state.assumptions.foodCostLimit ? "red" : "green"}>{percent(after.foodCost)}</Badge></td>
          <td><Badge tone={discounted.eligible ? "green" : "info"}>{percent(discounted.margin)}</Badge></td>
        </tr>)}</tbody>
      </table></TableScroll>
      {!fixed && <>
        <Field label={t("Reason for adjustment")}><textarea required maxLength={240} value={reason} placeholder={t("e.g. Supplier costs increased this week")} onChange={event => setReason(event.target.value)} /></Field>
        <p className="form-hint">{t("Prices round up to the next whole dollar minus $0.01. Rounding can move the final margin above the target.")}</p>
      </>}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>{fixed ? t("Done") : t("Cancel")}</button>
        {!fixed && <button type="submit" className="button primary" disabled={!valid || !reason.trim() || !changed}>{t("Save adjustment")}</button>}</div>
    </form>
  </Modal>;
}

function DishEditor({ item, onClose, onSaved }: { item?: MenuItem; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const categories = Array.from(new Set(state.menu.map(menu => menu.category))).sort();
  const [name, setName] = useState(item?.name ?? "");
  const [category, setCategory] = useState(item?.category ?? "Steak");
  const [pricingMethod, setPricingMethod] = useState<"markup" | "fixed">(item?.fixedPrice != null ? "fixed" : "markup");
  const [markup, setMarkup] = useState(String(item?.markup ?? 150));
  const [sellingPrice, setSellingPrice] = useState(item ? String(priceMenu(item, state.ingredients, state.assumptions).price) : "");
  const [reason, setReason] = useState("");
  const [recipe, setRecipe] = useState(item?.recipe.map(line => ({ ingredientId: line.ingredientId, quantity: String(line.quantity) })) ?? []);
  const [ingredientId, setIngredientId] = useState("");
  const fixed = pricingMethod === "fixed";
  const pricing = fixed ? sellingPrice : markup;
  const amount = Number(pricing);
  const recipeReady = recipe.length > 0 && recipe.every(line => Number(line.quantity) >= .001 && Number(line.quantity) <= 100);
  const priceReady = pricing !== "" && Number.isFinite(amount) && amount >= (fixed ? .01 : 0) && amount <= (fixed ? 10000 : 600);
  const uniqueName = !state.menu.some(menu => menu.id !== item?.id && menu.name.toLowerCase() === name.trim().toLowerCase());
  const available = state.ingredients.filter(ingredient => !recipe.some(line => line.ingredientId === ingredient.id));
  const pendingIngredient = available.find(ingredient => ingredient.id === ingredientId);
  const base = { id: item?.id ?? "", name: name.trim(), category, weeklyUnits: item?.weeklyUnits ?? 0,
    recipe: recipe.map(line => ({ ...line, quantity: Number(line.quantity) })) };
  const draft: MenuItem = fixed ? { ...base, fixedPrice: round(amount), markup: null } : { ...base, fixedPrice: null, markup: amount };
  const report = priceReady && recipeReady ? priceMenu(draft, state.ingredients, state.assumptions) : null;
  const valid = Boolean(name.trim() && uniqueName && report && !pendingIngredient && (!item || reason.trim()));

  return <Modal title={item ? t("Edit dish, price & recipe") : t("Add menu item")} description={t("Set the selling price and build the recipe.")} onClose={onClose}>
    <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      if (!valid || !report) return;
      const id = crypto.randomUUID();
      const record = { ...draft, id: item?.id ?? id };
      update(previous => ({
        ...previous,
        menu: item ? previous.menu.map(menu => menu.id === item.id ? record : menu) : [...previous.menu, record],
        adjustments: item ? [{
          id, name: record.name, reason: reason.trim(), date: demo.asOf,
          before: priceMenu(item, previous.ingredients, previous.assumptions).margin, after: report.margin,
        }, ...previous.adjustments] : previous.adjustments,
      }));
      notify(item ? "Dish and recipe updated." : "Menu item added.");
      onSaved();
      onClose();
    }}>
      <div className="field-grid">
        <Field label={t("Dish name")}><input value={name} onChange={event => setName(event.target.value)} maxLength={65} required /></Field>
        <Field label={t("Category")}><Select value={category} onChange={event => {
          const next = event.target.value;
          setCategory(next);
          if (item) return;
          if (next === "Add-on") {
            setPricingMethod("fixed");
            setSellingPrice(value => value || "1.99");
          } else {
            setMarkup(String(state.menu.find(menu => menu.category === next && menu.markup !== null)?.markup ?? 150));
          }
        }}>{categories.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select></Field>
      </div>
      {!uniqueName && <p className="notice warning">{t("A menu item already uses this name.")}</p>}
      <div className="field-grid">
        <Field label={t("Pricing method")}><Select value={pricingMethod} onChange={event => setPricingMethod(event.target.value === "fixed" ? "fixed" : "markup")}>
          <option value="markup">{t("Calculate from markup")}</option><option value="fixed">{t("Set selling price")}</option>
        </Select></Field>
        <Field label={fixed ? t("Selling price (USD)") : t("Markup (%)")}><input type="number" min={fixed ? ".01" : "0"} max={fixed ? "10000" : "600"}
          step=".01" value={pricing} onChange={event => (fixed ? setSellingPrice : setMarkup)(event.target.value)} required /></Field>
      </div>
      <fieldset className={styles.recipeEditor}>
        <legend>{t("Recipe (BOM)")}</legend>
        <div className={styles.ingredientPicker}>
          <Field label={t("Ingredient")}>
            <Select value={ingredientId} onChange={event => setIngredientId(event.target.value)} disabled={!available.length}>
              <option value="">{available.length ? t("Select an ingredient") : t("All ingredients added")}</option>
              {available.map(ingredient => <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>)}
            </Select>
          </Field>
          <button type="button" className="button" disabled={!pendingIngredient} onClick={() => {
            if (!pendingIngredient) return;
            setRecipe(previous => [...previous, { ingredientId: pendingIngredient.id, quantity: "" }]);
            setIngredientId("");
          }}><Plus size={15} />{t("Add ingredient")}</button>
        </div>
        {recipe.length ? <ul className={styles.editRecipeList} aria-label={t("Ingredients in recipe")}>{recipe.map(line => {
          const ingredient = state.ingredients.find(record => record.id === line.ingredientId)!;
          const quantity = Number(line.quantity);
          return <li key={ingredient.id} className={styles.editRecipeLine}>
            <span className={styles.bomName}><strong>{ingredient.name}</strong><small>{money(ingredient.cost)} / {t(ingredient.unit)}</small></span>
            <Field label={t("Qty ({1})", t(ingredient.unit))}>
              <input type="number" aria-label={t("Quantity of {1} ({2})", ingredient.name, t(ingredient.unit))} min=".001" max="100" step=".001" value={line.quantity}
                onChange={event => {
                  const value = event.target.value;
                  setRecipe(previous => previous.map(entry => entry.ingredientId === ingredient.id ? { ...entry, quantity: value } : entry));
                }} required />
            </Field>
            <span className={styles.editLineCost}><small>{t("Line cost")}</small><strong>{line.quantity ? money(quantity * ingredient.cost) : "—"}</strong></span>
            <button type="button" className="icon-button outline" aria-label={t("Remove {1}", ingredient.name)}
              onClick={() => setRecipe(previous => previous.filter(entry => entry.ingredientId !== ingredient.id))}><X size={16} /></button>
          </li>;
        })}</ul> : <p className="form-hint">{t("Add the ingredients used in one serving.")}</p>}
      </fieldset>
      {report && <div className="detail-box">
        <div><span>{t("Recipe cost")}</span><strong>{money(report.ingredientCost)}</strong></div>
        <div><span>{t("Menu price")}</span><strong>{money(report.price)}</strong></div>
        <div><span>{t("Menu margin")}</span><strong>{percent(report.margin)}</strong></div>
      </div>}
      {item && <Field label={t("Reason for adjustment")}><textarea value={reason} onChange={event => setReason(event.target.value)} maxLength={240} required /></Field>}
      <div className="dialog-actions"><button type="button" className="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="button primary" disabled={!valid}>{item ? t("Save dish") : t("Add dish")}</button></div>
    </form>
  </Modal>;
}

