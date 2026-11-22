import { useLanguage } from "@/lib/language";
import { useState, type ReactNode } from "react";
import { AlertTriangle, Box, ChefHat, CheckCircle2, Clock3 } from "lucide-react";
import { formatQuantity as q, type Analysis } from "./adviceEngine";
import { useLanguage } from "@/lib/language";
import styles from "./sophie-demo.module.css";
import { PurchaseChatActions } from "./PurchaseWorkflow";

export type Topic = "summary" | "shortage" | "surplus" | "expiry" | "menus" | "purchase";
export type Decision = "accepted" | "rejected";
type Props = { analysis: Analysis; topic: Topic; decisions: Record<string, Decision>; decide: (id: string, value: Decision) => void; show: (topic: Topic) => void };
export const topicTabs: { id: Topic; label: string }[] = [
  { id: "shortage", label: "Shortages" }, { id: "surplus", label: "Surplus" },
  { id: "menus", label: "Menu ideas" }, { id: "expiry", label: "Expiry" },
];

function Card({ title, count, children }: { title: string; count: string; children: ReactNode }) {
  const { t } = useLanguage();
  return <section className={styles.card}><div className={styles.cardHeading}><h3>{t(title)}</h3><span className={styles.count}>{t(count)}</span></div>{children}</section>;
}

function Review({ id, decisions, decide }: Pick<Props, "decisions" | "decide"> & { id: string }) {
  const { t } = useLanguage();
  const decision = decisions[id];
  return <div className={styles.review}>
    {decision ? <p role="status">{decision === "accepted" ? t("✓ Suggestion accepted (demo)") : t("Suggestion rejected (demo)")} <button type="button" onClick={() => decide(id, decision === "accepted" ? "rejected" : "accepted")}>{t("Change response")}</button></p>
      : <><button type="button" onClick={() => decide(id, "accepted")}>{t("Accept suggestion")}</button><button type="button" onClick={() => decide(id, "rejected")}>{t("Reject")}</button></>}
    <small>{t("Demo response only. Stock and real orders are unchanged.")}</small>
  </div>;
}

export function SituationSummary({ analysis: a, show }: Pick<Props, "analysis" | "show">) {
  const { t } = useLanguage();
  const readyMenus = a.menuPlan.filter(menu => menu.plates > 0).length;
  return <section className={styles.summary} aria-label={t("Ingredient overview")}>
    <h3>{t("Ingredient overview")}</h3>
<<<<<<< HEAD
    <p>{t("Demo forecast · {1} days ahead · Choose a topic", a.horizonDays)}</p>
=======
    <p>{t("Demo forecast · ")}{a.horizonDays} {t("days ahead · Choose a topic")}</p>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
    <div className={styles.metrics}>
      <button type="button" onClick={() => show("shortage")}><AlertTriangle size={16} /><strong>{a.shortages.length}</strong><span>{t("At risk")}</span></button>
      <button type="button" onClick={() => show("surplus")}><Box size={16} /><strong>{a.surplus.length}</strong><span>{t("Surplus")}</span></button>
      <button type="button" onClick={() => show("menus")}><ChefHat size={16} /><strong>{readyMenus}</strong><span>{t("Planned menus")}</span></button>
    </div>
  </section>;
}

function StockAmounts({ item }: { item: Analysis["stock"][number] }) {
  const { t } = useLanguage();
<<<<<<< HEAD
  const unit = t(item.unit);
  return <dl className={styles.amounts}>
    <div><dt>{t("Available stock")}</dt><dd>{q(item.available)} <span>{unit}</span></dd></div>
    <div><dt>{t("Projected use over {1} days", item.needDays)}</dt><dd>{item.need === null ? t("Awaiting data checks") : <>{q(item.need)} <span>{unit}</span></>}</dd></div>
    <div className={styles.deficit}><dt>{t("Expected shortage")}</dt><dd>{q(item.shortage)} <span>{unit}</span></dd></div>
=======
  return <dl className={styles.amounts}>
    <div><dt>{t("Available stock")}</dt><dd>{q(item.available)} <span>{t(item.unit)}</span></dd></div>
    <div><dt>{t("Projected use over ")}{item.needDays} {t("days")}</dt><dd>{item.need === null ? t("Awaiting data checks") : <>{q(item.need)} <span>{t(item.unit)}</span></>}</dd></div>
    <div className={styles.deficit}><dt>{t("Expected shortage")}</dt><dd>{q(item.shortage)} <span>{t(item.unit)}</span></dd></div>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
  </dl>;
}

export function NotificationCards({ analysis: a, topic, decisions, decide, show }: Props) {
<<<<<<< HEAD
  const { t, formatDate, formatMessage } = useLanguage();
=======
  const { t } = useLanguage();
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
  const [expanded, setExpanded] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const purchase = topic === "purchase";
  return <div className={styles.cards}>
    {(topic === "summary" || topic === "shortage" || purchase) && <Card title={purchase ? t("Review purchase recommendations") : t("Ingredients at risk of shortage")} count={t("{1} items", a.shortages.length)}>
<<<<<<< HEAD
      <p>{t("Available = total usable stock across all batches as of {1}", formatDate(a.asOf, true))}</p>
      <ul className={styles.list}>{(expanded ? a.shortages : a.shortages.slice(0, 3)).map(item => {
        const unit = t(item.unit);
        return <li key={item.id}>
        <div className={styles.rowTitle}><strong>{item.name}</strong><span className={styles.danger}>{t("Shortage {1} {2}", q(item.shortage), unit)}</span></div>
=======
      <p>{t("Available = total usable stock across all batches as of ")}{a.asOf}</p>
      <ul className={styles.list}>{(expanded ? a.shortages : a.shortages.slice(0, 3)).map(item => <li key={item.id}>
        <div className={styles.rowTitle}><strong>{item.name}</strong><span className={styles.danger}>{t("Shortage ")}{q(item.shortage)} {t(item.unit)}</span></div>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
        <StockAmounts item={item} />
        <div className={styles.bar} role="img" aria-label={t("Stock covers {1}% of demand", q(Math.min(100, item.available / (item.need || 1) * 100)))}><span style={{ width: `${Math.min(100, item.available / (item.need || 1) * 100)}%` }} /></div>
        <p className={styles.caption}>{t("Stock coverage relative to demand; not an urgency score.")}</p>
        <details key={purchase ? "purchase" : "stock"} open={purchase}>
          <summary>{t("Calculation and purchase details")}</summary>
<<<<<<< HEAD
          <p>{t("BOM demand over {1} days: {2} {3} · Shortage window: {4} days · Lead time {5} days", a.horizonDays, q(item.demand), unit, item.needDays, item.leadDays)}</p>
          <p>{t("Shortage = Projected use {1} {2} − Available {3} {4} · Only received stock is counted. Unconfirmed deliveries are excluded.", q(item.need ?? 0), unit, q(item.available), unit)}</p>
          <ul>{a.usableBatches.filter(batch => batch.ingredientId === item.id).map(batch => <li key={batch.id}>{t("Batch {1}: Available {2} {3} · Expires {4}", batch.id, q(batch.quantity), unit, formatDate(batch.expiry, true))}</li>)}</ul>
          <p className={styles.purchaseAmount}>{item.packs > 0 ? t("Recommended purchase {1} {2} = {3} {4} × {5} {6}", q(item.orderQuantity), unit, item.packs, t(item.purchaseLabel ?? "packs"), q(item.packSize), unit) : t("Purchasing paused: incomplete demand data")}</p>
          {item.purchaseLabel && <p>{t("Demo quantities round up in increments of 1 {1} · Supplier pack sizes are not available.", unit)}</p>}
          {item.orderQuantity > item.shortage && <p>{t("Purchase quantity exceeds shortage by {1} {2} due to rounding or the minimum quantity of {3} {4} This is not an additional shortage.", q(item.orderQuantity - item.shortage), unit, q(item.minimumPacks * item.packSize), unit)}</p>}
          <p>{t("Demand uses daily averages. Check deliveries, shelf life, and lead-time stock before purchasing.")}</p>
        </details>
        </li>;
      })}</ul>
=======
          <p>{t("BOM demand over ")}{a.horizonDays} {t("days: ")}{q(item.demand)} {t(item.unit)} {t("· Shortage window: ")}{item.needDays} {t("days · Lead time ")}{item.leadDays} {t("days")}</p>
          <p>{t("Shortage = Projected use ")}{q(item.need ?? 0)} {t(item.unit)} {t("− Available ")}{q(item.available)} {t(item.unit)} {t("· Only received stock is counted. Unconfirmed deliveries are excluded.")}</p>
          <ul>{a.usableBatches.filter(batch => batch.ingredientId === item.id).map(batch => <li key={batch.id}>{t("Batch ")}{batch.id}{t(": Available ")}{q(batch.quantity)} {t(item.unit)} {t("· Expires ")}{batch.expiry}</li>)}</ul>
          <p className={styles.purchaseAmount}>{item.packs > 0 ? t("Recommended purchase {1} {2} = {3} {4} × {5} {6}", q(item.orderQuantity), item.unit, item.packs, item.purchaseLabel ?? "packs", q(item.packSize), item.unit) : t("Purchasing paused: incomplete demand data")}</p>
          {item.purchaseLabel && <p>{t("Demo quantities round up in increments of 1 ")}{t(item.unit)} {t("· Supplier pack sizes are not available.")}</p>}
          {item.orderQuantity > item.shortage && <p>{t("Purchase quantity exceeds shortage by ")}{q(item.orderQuantity - item.shortage)} {t(item.unit)} {t("due to rounding or the minimum quantity of ")}{q(item.minimumPacks * item.packSize)} {t(item.unit)} {t("This is not an additional shortage.")}</p>}
          <p>{t("Demand uses daily averages. Check deliveries, shelf life, and lead-time stock before purchasing.")}</p>
        </details>
      </li>)}</ul>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
      {!a.shortages.length && <p>{t("No calculated shortages. Review any data warnings.")}</p>}
      {a.shortages.length > 3 && <button className={styles.fullButton} type="button" onClick={() => setExpanded(value => !value)}>{expanded ? t("Show fewer") : t("Show all {1} items", a.shortages.length)}</button>}
      {!purchase && a.shortages.length > 0 && <button className={styles.primary} type="button" onClick={() => show("purchase")}>{t("Review purchase recommendations")}</button>}
      {purchase && <PurchaseChatActions />}
    </Card>}
    {topic === "surplus" && <Card title={t("Surplus ingredients")} count={t("{1} items", a.surplus.length)}>
<<<<<<< HEAD
      <p>{t("Demo rule: stock exceeds twice the projected use over {1} days", a.horizonDays)}</p>
      <div className={styles.tableScroll}><table className={styles.stockTable}><thead><tr><th>{t("Ingredient")}</th><th>{t("Available")}</th><th>{t("Projected use / {1} days", a.horizonDays)}</th><th>{t("Expected remainder")}</th></tr></thead><tbody>{a.surplus.map(item => <tr key={item.id}><th scope="row">{item.name}</th><td>{q(item.available)} {t(item.unit)}</td><td>{q(item.demand)} {t(item.unit)}</td><td>{q(item.excess)} {t(item.unit)}</td></tr>)}</tbody></table></div>
=======
      <p>{t("Demo rule: stock exceeds twice the projected use over ")}{a.horizonDays} {t("days")}</p>
      <div className={styles.tableScroll}><table className={styles.stockTable}><thead><tr><th>{t("Ingredient")}</th><th>{t("Available")}</th><th>{t("Projected use / ")}{a.horizonDays} {t("days")}</th><th>{t("Expected remainder")}</th></tr></thead><tbody>{a.surplus.map(item => <tr key={item.id}><th scope="row">{item.name}</th><td>{q(item.available)} {t(item.unit)}</td><td>{q(item.demand)} {t(item.unit)}</td><td>{q(item.excess)} {t(item.unit)}</td></tr>)}</tbody></table></div>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
      <p className={styles.caption}>{t("Expected remainder = available − projected use. Expiry during this period is not simulated.")}</p>
      {!a.surplus.length && <p>{t("No ingredients exceed the surplus threshold.")}</p>}
      <button className={styles.primary} type="button" onClick={() => show("menus")}>{t("Find menus using these ingredients")}</button>
    </Card>}
    {topic === "expiry" && <Card title={t("Ingredients nearing expiry")} count={t("{1} batches", a.expiring.length)}>
<<<<<<< HEAD
      <p>{t("Within 3 days of {1} · Use first-expiring batches first (FEFO); inspect before use.", formatDate(a.asOf, true))}</p>
      <ul className={styles.list}>{a.expiring.map(batch => {
        const item = a.stock.find(stock => stock.id === batch.ingredientId);
        return <li key={batch.id}><div className={styles.rowTitle}><strong>{item?.name}</strong><Clock3 size={16} /></div>
          <p>{t("Batch {1} · Available {2} {3}", batch.id, q(batch.quantity), t(item?.unit ?? ""))}</p>
          <p>{t("Expires {1} · Single batch, not total stock.", formatDate(batch.expiry, true))}</p>
        </li>;
      })}</ul>
      {!a.expiring.length && <p>{t("No batches nearing expiry.")}</p>}
      <p className={styles.caption}>{t("Expired batches excluded: {1} batches excluded from usable stock.", a.excludedBatches)}</p>
=======
      <p>{t("Within 3 days of ")}{a.asOf} {t("· Use first-expiring batches first (FEFO); inspect before use.")}</p>
      <ul className={styles.list}>{a.expiring.map(batch => <li key={batch.id}><div className={styles.rowTitle}><strong>{a.stock.find(item => item.id === batch.ingredientId)?.name}</strong><Clock3 size={16} /></div><p>{t("Batch ")}{batch.id} {t("· Available ")}{q(batch.quantity)} {a.stock.find(item => item.id === batch.ingredientId)?.unit}</p><p>{t("Expires ")}{batch.expiry} {t("· Single batch, not total stock.")}</p></li>)}</ul>
      {!a.expiring.length && <p>{t("No batches nearing expiry.")}</p>}
      <p className={styles.caption}>{t("Expired batches excluded: ")}{a.excludedBatches} {t("batches excluded from usable stock.")}</p>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
      <button className={styles.primary} type="button" onClick={() => show("menus")}>{t("View menus for preparation on the snapshot date")}</button>
    </Card>}
    {topic === "menus" && <Card title={t("Menus using remaining stock")} count={t("{1} menus with validated BOMs", a.menuPlan.length)}>
      <p>{t("All BOM components are checked. The combined plan accounts for shared ingredients.")}</p>
      <ul className={styles.menuList}>{a.menuPlan.map(menu => <li key={menu.id}>
        <div className={styles.rowTitle}><strong>{menu.name}</strong>{menu.plates > 0 ? <CheckCircle2 size={16} className={styles.success} aria-label={t("Extra production possible")} /> : <AlertTriangle size={16} className={styles.danger} aria-label={t("Insufficient ingredients")} />}</div>
        <p>{menu.lines.map(line => line.name).join(" · ")}</p>
<<<<<<< HEAD
        <p>{t("Validated BOM: {1} components · {2}", menu.lines.length, menu.plates > 0 ? t("Ingredients available for this plan") : t("Limiting ingredient: {1}", menu.limiting))}</p>
        {showPlan && <>
          <div className={styles.planAmount}>{t("Allocated in the combined plan")}<strong>{t("{1} plates", menu.plates)}</strong></div>
          <p>{t("Standalone capacity: up to {1} plates before forecast reservations. Do not add standalone capacities across menus.", menu.standalone)}</p>
          <details><summary>{t("View BOM and ingredient allocation")}</summary><ul>{menu.lines.map(line => {
            const unit = t(line.unit);
            return <li key={line.ingredientId}>{t("{1}: Use {2} {3}/plates · Before allocation: {4} {5} → Use {6} {7} → Remaining {8} {9}", line.name, q(line.quantity), unit, q(line.before), unit, q(line.used), unit, q(line.after), unit)}</li>;
          })}</ul></details>
=======
        <p>{t("Validated BOM: ")}{menu.lines.length} {t("components · ")}{menu.plates > 0 ? t("Ingredients available for this plan") : t("Limiting ingredient: {1}", menu.limiting)}</p>
        {showPlan && <>
          <div className={styles.planAmount}>{t("Allocated in the combined plan ")}<strong>{menu.plates} {t("plates")}</strong></div>
          <p>{t("Standalone capacity: up to ")}{menu.standalone} {t("plates before forecast reservations. Do not add standalone capacities across menus.")}</p>
          <details><summary>{t("View BOM and ingredient allocation")}</summary><ul>{menu.lines.map(line => <li key={line.ingredientId}>{line.name}{t(": Use ")}{q(line.quantity)} {t(line.unit)}{t("/plates · Before allocation: ")}{q(line.before)} {t(line.unit)} {t("→ Use ")}{q(line.used)} {t(line.unit)} {t("→ Remaining ")}{q(line.after)} {t(line.unit)}</li>)}</ul></details>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
        </>}
      </li>)}</ul>
      {!a.menuPlan.length && <p>{t("No surplus menus have a validated BOM.")}</p>}
      <button className={styles.fullButton} type="button" onClick={() => setShowPlan(value => !value)}>{showPlan ? t("Hide plate counts and details") : t("Show plate counts and the combined plan")}</button>
      {showPlan && <><p>{t("Forecast demand is reserved first. Remaining stock is allocated in the order shown, capped at 10 extra plates per menu. Not a profit optimizer; prepare on the snapshot date only.")}</p>{a.completeDemand && a.menuPlan.some(menu => menu.plates > 0) && <Review id="menu-plan" decisions={decisions} decide={decide} />}</>}
    </Card>}
<<<<<<< HEAD
    {a.warnings.length > 0 && <Card title={t("Data checks")} count={t("{1} checks", a.warnings.length)}><ul>{a.warnings.map((warning, i) => <li key={i}>{formatMessage(warning)}</li>)}</ul></Card>}
=======
    {a.warnings.length > 0 && <Card title={t("Data checks")} count={t("{1} checks", a.warnings.length)}><ul>{a.warnings.map((warning, i) => <li key={i}>{t(warning)}</li>)}</ul></Card>}
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
  </div>;
}
