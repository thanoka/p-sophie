"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ClipboardList, Download, History, LayoutGrid, Percent, Plus, Search, SlidersHorizontal, Table2, Utensils, X } from "lucide-react";
import { useSales, type MenuAvailability, type MenuSellingStatus } from "@/features/sales/sales-provider";
import { Badge, Empty, Field, Metric, Modal, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { addDays, campaignEconomics, downloadCsv, isDate, money, number, percent, priceMenu, round, total, type Ingredient, type MenuItem } from "@/lib/demo";
import styles from "./menu.module.css";
import { IngredientCatalog } from "./ingredient-catalog";
import { useLanguage } from "@/lib/language";

const mealPhotos = new Set(["rib-eye", "beef-burger", "salmon-plate", "caesar", "lamb-rack", "ragu", "fries", "vegetables", "tea", "extra-butter"]);

const menuSubcategories: Record<string, readonly string[]> = {
  Appetizer: ["Starter", "Salad"],
  Entree: ["Steak", "Burger", "Pasta"],
};

const menuSellingStatuses = ["Active", "Planned", "Retired"] as const;
const sellingStatusLabels = { Active: "On sale", Planned: "Planned sale", Retired: "Retired from sale" } as const;

export function menuSellingStatus(item: MenuItem, today: string): MenuSellingStatus {
  if (item.status?.toLowerCase() === "discontinued" || (item.availableThrough && item.availableThrough < today)) return "Retired";
  return item.availableFrom && item.availableFrom > today ? "Planned" : "Active";
}

function AvailabilityBadge({ status }: { status: MenuSellingStatus }) {
  const { t } = useLanguage();
  return <Badge tone={status === "Active" ? "green" : status === "Planned" ? "amber" : "neutral"}>{t(sellingStatusLabels[status])}</Badge>;
}

export function MenuMargins() {
  const { formatDate, t } = useLanguage();
  const { state, bangkokTime, notify } = useSales();
  const today = bangkokTime.slice(0, 10);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [hash, setHash] = useState("");
  const [dialog, setDialog] = useState<{ type: "pricing"; item: MenuItem } | { type: "recipe"; item?: MenuItem } | { type: "category" | "history" | "availability" } | null>(null);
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
          <div className="row-buttons"><Badge tone="info">{t(selected.category)}</Badge>
            <AvailabilityBadge status={menuSellingStatus(selected, today)} /></div>
          <h1 ref={dishHeading} tabIndex={-1}>{selected.name}</h1>
          <dl className={styles.detailStats}>
            <div><dt>{t("Selling price")}</dt><dd>{money(selected.price)}</dd></div>
            <div><dt>{t("Margin")}</dt><dd>{percent(selected.margin)}</dd></div>
            <div><dt>{t("Food cost")}</dt><dd>{percent(selected.foodCost)}</dd></div>
          </dl>
          <div className={styles.detailActions}>
            <button type="button" className="button primary" onClick={() => setDialog({ type: "recipe", item: selected })}>{t("Edit dish, price & recipe")}</button>
            <button type="button" className="button" onClick={() => setDialog({ type: "pricing", item: selected })}>{t("Review pricing")}</button>
            <button type="button" className="button" onClick={() => setDialog({ type: "availability" })}>{t("Change selling status")}</button>
          </div>
        </div>
        <DishPhoto item={selected} detail />
      </div>
      <section className={styles.recipePanel} aria-label={t("Recipe (BOM)")}>
        <h2>{t("Recipe (BOM)")}</h2>
        <RecipeBom recipe={selected.recipe} ingredients={state.ingredients} />
      </section>
    </section> : <div id="dishes">
    <PageHeading title={t("Menu & margins")} description={t("Manage dishes and recipes using the shared ingredient catalog.")}
      actions={section === "dishes" && <><button type="button" className="button" onClick={() => setDialog({ type: "category" })}><SlidersHorizontal size={17} />{t("Adjust category")}</button><button type="button" className="button primary" onClick={() => setDialog({ type: "recipe" })}><Plus size={17} />{t("Add menu item")}</button></>} />
    <div className="segmented" role="group" aria-label={t("Menu section")}>
      <a href="#dishes" aria-current={section === "dishes" ? "true" : undefined}>{t("Dishes")}</a>
      <a href="#ingredients" aria-current={section === "ingredients" ? "true" : undefined}>{t("Ingredients")}</a>
    </div>
    {section === "ingredients" && <IngredientCatalog />}
    {section === "dishes" && <>
    <div className="metrics three section-gap">
      <Metric label={t("Average menu margin")} icon={Percent} value={priced.length ? percent(total(priced.map(item => item.margin)) / priced.length) : t("Unknown")}><span>{t("Across")} {priced.length} {t("menu items")}</span></Metric>
      <Metric label={t("Food cost ceiling")} icon={Utensils} value={state.pricingTargetsAvailable ? percent(state.assumptions.foodCostLimit) : t("Unknown")}><span>{t("Ingredient cost as a share of price")}</span></Metric>
      <Metric label={t("Items over ceiling")} icon={ClipboardList} value={state.pricingTargetsAvailable ? number(flagged) : t("Unknown")}><span>{!state.pricingTargetsAvailable ? t("Live pricing targets are unavailable.") : flagged ? t("Review recipes or pricing") : t("All items within the limit")}</span></Metric>
    </div>
    <Panel title={t("Menu pricing")} description={t("Open a dish to see its ingredients and review pricing.")} className="section-gap"
      actions={<><button type="button" className="button" onClick={() => setDialog({ type: "history" })}><History size={16} />{t("History")}</button>
        <button type="button" className="icon-button outline" aria-label={t("Download menu CSV")} title={t("Download menu CSV")} onClick={exportMenu} disabled={!filtered.length}><Download size={17} /></button></>}>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search menu")} placeholder={t("Search menu")} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <Select aria-label={t("Menu category")} value={category} onChange={event => setCategory(event.target.value)}><option value="all">{t("All categories")}</option>{categories.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select>
        <Select aria-label={t("Food cost status")} value={filter} onChange={event => setFilter(event.target.value)}><option value="all">{t("All food cost statuses")}</option><option disabled={!state.pricingTargetsAvailable} value="flagged">{t("Over ceiling")}</option></Select>
        <div className={`segmented ${styles.viewToggle}`} role="group" aria-label={t("Menu view")}>
          <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")}><LayoutGrid size={15} aria-hidden="true" />{t("Cards")}</button>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}><Table2 size={15} aria-hidden="true" />{t("Table")}</button>
        </div>
      </div>
      {filtered.length === 0 ? <Empty message={t("No menu items match these filters.")} /> : view === "cards" ?
        <div className={styles.cards}>{filtered.map(item => <MealCard key={item.id} item={item}
          foodCostLimit={state.assumptions.foodCostLimit} status={menuSellingStatus(item, today)} />)}</div> :
        <TableScroll label={t("Menu pricing table")}><table>
        <thead><tr><th>{t("Menu item")}</th><th>{t("Category")}</th><th>{t("Selling status")}</th><th className="numeric">{t("Total cost")}</th><th className="numeric">{t("Price")}</th><th className="numeric">{t("Margin")}</th><th className="numeric">{t("Food cost")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead>
        <tbody>{filtered.map(item => <tr key={item.id}>
          <td><a className="table-link" href={`#menu-${item.id}`}><span className="table-icon"><Utensils size={15} /></span>{item.name}</a></td>
          <td>{t(item.category)}</td><td><AvailabilityBadge status={menuSellingStatus(item, today)} /></td><td className="numeric">{money(item.cost)}</td><td className="numeric">{money(item.price)}</td><td className="numeric">{percent(item.margin)}</td>
          <td className="numeric"><Badge tone={!state.pricingTargetsAvailable ? "neutral" : item.foodCost > state.assumptions.foodCostLimit ? "red" : "green"}>{percent(item.foodCost)}</Badge></td>
          <td className="row-action"><a className="button compact" href={`#menu-${item.id}`} aria-label={t("Open recipe and pricing for {1}", item.name)}>{t("Recipe & pricing")}</a></td>
        </tr>)}</tbody>
      </table></TableScroll>}
    </Panel>
    </>}
    </div>}
    {dialog?.type === "pricing" && <PriceDialog item={dialog.item} onClose={close} />}
    {dialog?.type === "recipe" && <DishEditor item={dialog.item} onClose={close} onSaved={() => { setQuery(""); setCategory("all"); setFilter("all"); }} />}
    {dialog?.type === "availability" && selected && <MenuAvailabilityDialog item={selected} today={today} onClose={close} />}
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

function MealCard({ item, foodCostLimit, status }: {
  item: MenuItem & ReturnType<typeof priceMenu>;
  foodCostLimit: number;
  status: MenuSellingStatus;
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
        <AvailabilityBadge status={status} />
        <Badge tone={!Number.isFinite(foodCostLimit) ? "neutral" : overLimit ? "red" : "green"}>{!Number.isFinite(foodCostLimit) ? t("Unknown") : overLimit ? t("Over cost limit") : t("Within cost limit")}</Badge>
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
  const { state, saveMenu, notify, pending } = useSales();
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
  const markup = valid ? mode === "markup" ? parsed : Number((parsed / (100 - parsed) * 100).toFixed(1)) : defaultMarkup;
  const simulatedDiscount = Math.min(95, Math.max(0, Number(discount) || 0));
  const rows = selected.map(menu => {
    const before = priceMenu(menu, state.ingredients, state.assumptions);
    const proposed = menu.fixedPrice === null ? {
      ...menu, markup, storedPrice: undefined, storedCost: undefined, storedIngredientCost: undefined,
    } : menu;
    const after = priceMenu(proposed, state.ingredients, state.assumptions);
    const discounted = campaignEconomics([proposed], state.ingredients, state.assumptions, simulatedDiscount);
    return { menu, before, after, discounted };
  });
  const changed = rows.some(({ menu }) => menu.markup !== markup);
  const row = rows[0];

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !reason.trim() || fixed || !changed || pending) return;
    const items = rows.filter(({ menu }) => menu.markup !== markup).map(({ menu }) => ({ ...menu, markup, fixedPrice: null }));
    try {
      await saveMenu(items, reason.trim(), true);
      notify(item ? "Menu pricing updated." : t("{1} menu items updated.", items.length));
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Menu pricing could not be saved.", "error");
    }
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
            <input type="number" step={mode === "markup" ? "0.1" : "0.01"} min={0} max={limit} value={input} required onChange={event => setInput(event.target.value)} />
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
          <td><Badge tone={!state.pricingTargetsAvailable ? "neutral" : after.foodCost > state.assumptions.foodCostLimit ? "red" : "green"}>{percent(after.foodCost)}</Badge></td>
          <td><Badge tone={discounted.eligible ? "green" : "info"}>{percent(discounted.margin)}</Badge></td>
        </tr>)}</tbody>
      </table></TableScroll>
      {!fixed && <>
        <Field label={t("Reason for adjustment")}><textarea required maxLength={240} value={reason} placeholder={t("e.g. Supplier costs increased this week")} onChange={event => setReason(event.target.value)} /></Field>
        <p className="form-hint">{t("Prices round up to the next whole dollar minus $0.01. Rounding can move the final margin above the target.")}</p>
      </>}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>{fixed ? t("Done") : t("Cancel")}</button>
        {!fixed && <button type="submit" className="button primary" disabled={pending || !valid || !reason.trim() || !changed}>{t("Save adjustment")}</button>}</div>
    </form>
  </Modal>;
}

function availabilityReady(value: MenuAvailability, today: string) {
  return value.sellingStatus !== "Planned" || (isDate(value.plannedFrom) && value.plannedFrom > today);
}

function MenuAvailabilityFields({ value, today, onChange }: {
  value: MenuAvailability; today: string; onChange: (value: MenuAvailability) => void;
}) {
  const { t } = useLanguage();
  return <div className="field-grid">
    <Field label={t("Selling status")}>
      <Select value={value.sellingStatus} onChange={event => onChange({ ...value, sellingStatus: event.target.value as MenuSellingStatus })}>
        {menuSellingStatuses.map(status => <option key={status} value={status}>{t(sellingStatusLabels[status])}</option>)}
      </Select>
    </Field>
    {value.sellingStatus === "Planned" && <Field label={t("Menu sale start date")}>
      <input type="date" min={addDays(today, 1)} value={value.plannedFrom} required
        onChange={event => onChange({ ...value, plannedFrom: event.target.value })} />
    </Field>}
  </div>;
}

function MenuAvailabilityDialog({ item, today, onClose }: { item: MenuItem; today: string; onClose: () => void }) {
  const { t } = useLanguage();
  const { saveMenuAvailability, notify, pending } = useSales();
  const current = menuSellingStatus(item, today);
  const [status, setStatus] = useState<"" | Exclude<MenuSellingStatus, "Planned">>(current === "Planned" ? "" : current);
  const [error, setError] = useState("");
  const saveDisabled = !status || status === current || pending;

  return <Modal title={t("Change selling status")} description={item.name} onClose={onClose}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (saveDisabled) return;
      setError("");
      try {
        await saveMenuAvailability(item.id, { sellingStatus: status, plannedFrom: "" });
        notify("Menu selling status updated.");
        onClose();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Menu selling status could not be saved.");
      }
    }}>
      <div className="field-grid">
        <Field label={t("Selling status")}>
          <Select value={status} onChange={event => setStatus(event.target.value as typeof status)}>
            {!status && <option value="" disabled hidden>{t("Choose selling status")}</option>}
            <option value="Active">{t(sellingStatusLabels.Active)}</option>
            <option value="Retired">{t(sellingStatusLabels.Retired)}</option>
          </Select>
        </Field>
      </div>
      {error && <p className="notice warning" role="alert">{t(error)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={saveDisabled}>{t("Save selling status")}</button>
      </div>
    </form>
  </Modal>;
}

function DishEditor({ item, onClose, onSaved }: { item?: MenuItem; onClose: () => void; onSaved: () => void }) {
  const { t } = useLanguage();
  const { state, bangkokTime, saveMenu, createMenu, notify, pending } = useSales();
  const today = bangkokTime.slice(0, 10);
  const [availability, setAvailability] = useState<MenuAvailability>({ sellingStatus: "Active", plannedFrom: "" });
  const categories = Array.from(new Set(state.menu.map(menu => menu.category))).sort();
  const [draftId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(item?.name ?? "");
  const [category, setCategory] = useState(item?.category ?? (categories.includes("Entree") ? "Entree" : categories[0] ?? "Entree"));
  const [selectedSubcategory, setSelectedSubcategory] = useState("");
  const subcategories = menuSubcategories[category] ?? [category];
  const subcategory = subcategories.includes(selectedSubcategory) ? selectedSubcategory : subcategories[0];
  const [pricingMethod, setPricingMethod] = useState<"markup" | "fixed">(item?.fixedPrice != null ? "fixed" : "markup");
  const [markup, setMarkup] = useState(String(item?.markup ?? 150));
  const [sellingPrice, setSellingPrice] = useState(item ? String(priceMenu(item, state.ingredients, state.assumptions).price) : "");
  const [reason, setReason] = useState("");
  const [recipe, setRecipe] = useState(item?.recipe.map(line => ({ ingredientId: line.ingredientId, quantity: String(line.quantity) })) ?? []);
  const [ingredientId, setIngredientId] = useState("");
  const fixed = pricingMethod === "fixed";
  const pricing = fixed ? sellingPrice : markup;
  const amount = Number(pricing);
  const recipeReady = recipe.length > 0 && recipe.every(line => Number(line.quantity) >= .001 && Number(line.quantity) <= 1000000);
  const priceReady = pricing !== "" && Number.isFinite(amount) && amount >= (fixed ? .01 : 0) && amount <= (fixed ? 10000 : 600);
  const uniqueName = !state.menu.some(menu => menu.id !== item?.id && menu.name.toLowerCase() === name.trim().toLowerCase());
  const available = state.ingredients.filter(ingredient => !recipe.some(line => line.ingredientId === ingredient.id));
  const pendingIngredient = available.find(ingredient => ingredient.id === ingredientId);
  const base = { id: item?.id ?? "", name: name.trim(), category, weeklyUnits: item?.weeklyUnits ?? 0,
    recipe: recipe.map(line => ({ ...line, quantity: Number(line.quantity) })) };
  const draft: MenuItem = fixed ? { ...base, fixedPrice: round(amount), markup: null } : { ...base, fixedPrice: null, markup: amount };
  const report = priceReady && recipeReady ? priceMenu(draft, state.ingredients, state.assumptions) : null;
  const valid = Boolean(name.trim() && uniqueName && report && !pendingIngredient && (item ? reason.trim() : availabilityReady(availability, today)));

  return <Modal title={item ? t("Edit dish, price & recipe") : t("Add menu item")} description={t("Set the selling price and build the recipe.")} onClose={onClose}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault();
      if (!valid || !report || pending) return;
      try {
        if (item) {
          await saveMenu([draft], reason.trim());
          notify("Dish and recipe updated.");
        } else {
          const sku = await createMenu(draftId, { ...draft, ...availability, subcategory });
          notify(t("Menu item {1} added.", sku));
        }
        onSaved();
        onClose();
      } catch (error) {
        notify(error instanceof Error ? error.message : "The dish could not be saved.", "error");
      }
    }}>
      <div className="field-grid">
        <Field label={t("Dish name")}><input value={name} onChange={event => setName(event.target.value)} maxLength={65} required /></Field>
        <Field label={t("Category")}><Select value={category} onChange={event => {
          const next = event.target.value;
          setCategory(next);
          if (item) return;
          setSelectedSubcategory("");
          if (next === "Add-on") {
            setPricingMethod("fixed");
            setSellingPrice(value => value || "1.99");
          } else {
            setMarkup(String(state.menu.find(menu => menu.category === next && menu.markup !== null)?.markup ?? 150));
          }
        }}>{categories.map(value => <option key={value} value={value}>{t(value)}</option>)}</Select></Field>
      </div>
      {!item && subcategories.length > 1 && <Field label={t("Subcategory")}>
        <Select value={subcategory} onChange={event => setSelectedSubcategory(event.target.value)}>
          {subcategories.map(value => <option key={value} value={value}>{t(value)}</option>)}
        </Select>
      </Field>}
      {!uniqueName && <p className="notice warning">{t("A menu item already uses this name.")}</p>}
      <div className="field-grid">
        <Field label={t("Pricing method")}><Select value={pricingMethod} onChange={event => setPricingMethod(event.target.value === "fixed" ? "fixed" : "markup")}>
          <option value="markup">{t("Calculate from markup")}</option><option value="fixed">{t("Set selling price")}</option>
        </Select></Field>
        <Field label={fixed ? t("Selling price (USD)") : t("Markup (%)")}><input type="number" min={fixed ? ".01" : "0"} max={fixed ? "10000" : "600"}
          step={fixed ? ".01" : ".1"} value={pricing} onChange={event => (fixed ? setSellingPrice : setMarkup)(event.target.value)} required /></Field>
      </div>
      {!item && <MenuAvailabilityFields value={availability} today={today} onChange={setAvailability} />}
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
              <input type="number" aria-label={t("Quantity of {1} ({2})", ingredient.name, t(ingredient.unit))} min=".001" max="1000000" step=".001" value={line.quantity}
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
      <div className="dialog-actions"><button type="button" className="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="button primary" disabled={pending || !valid}>{item ? t("Save dish") : t("Add dish")}</button></div>
    </form>
  </Modal>;
}

