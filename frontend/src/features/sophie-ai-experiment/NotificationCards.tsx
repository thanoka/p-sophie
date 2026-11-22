import { useState, type ReactNode } from "react";
import { AlertTriangle, Box, ChefHat, CheckCircle2, Clock3 } from "lucide-react";
import { formatQuantity as q, type Analysis } from "./adviceEngine";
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
  return <section className={styles.card}><div className={styles.cardHeading}><h3>{title}</h3><span className={styles.count}>{count}</span></div>{children}</section>;
}

function Review({ id, decisions, decide }: Pick<Props, "decisions" | "decide"> & { id: string }) {
  const decision = decisions[id];
  return <div className={styles.review}>
    {decision ? <p role="status">{decision === "accepted" ? "✓ Suggestion accepted (demo)" : "Suggestion rejected (demo)"} <button type="button" onClick={() => decide(id, decision === "accepted" ? "rejected" : "accepted")}>Change response</button></p>
      : <><button type="button" onClick={() => decide(id, "accepted")}>Accept suggestion</button><button type="button" onClick={() => decide(id, "rejected")}>Reject</button></>}
    <small>Demo response only. Stock and real orders are unchanged.</small>
  </div>;
}

export function SituationSummary({ analysis: a, show }: Pick<Props, "analysis" | "show">) {
  const readyMenus = a.menuPlan.filter(menu => menu.plates > 0).length;
  return <section className={styles.summary} aria-label="Ingredient overview">
    <h3>Ingredient overview</h3>
    <p>Demo forecast · {a.horizonDays} days ahead · Choose a topic</p>
    <div className={styles.metrics}>
      <button type="button" onClick={() => show("shortage")}><AlertTriangle size={16} /><strong>{a.shortages.length}</strong><span>At risk</span></button>
      <button type="button" onClick={() => show("surplus")}><Box size={16} /><strong>{a.surplus.length}</strong><span>Surplus</span></button>
      <button type="button" onClick={() => show("menus")}><ChefHat size={16} /><strong>{readyMenus}</strong><span>Planned menus</span></button>
    </div>
  </section>;
}

function StockAmounts({ item }: { item: Analysis["stock"][number] }) {
  return <dl className={styles.amounts}>
    <div><dt>Available stock</dt><dd>{q(item.available)} <span>{item.unit}</span></dd></div>
    <div><dt>Projected use over {item.needDays} days</dt><dd>{item.need === null ? "Awaiting data checks" : <>{q(item.need)} <span>{item.unit}</span></>}</dd></div>
    <div className={styles.deficit}><dt>Expected shortage</dt><dd>{q(item.shortage)} <span>{item.unit}</span></dd></div>
  </dl>;
}

export function NotificationCards({ analysis: a, topic, decisions, decide, show }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const purchase = topic === "purchase";
  return <div className={styles.cards}>
    {(topic === "summary" || topic === "shortage" || purchase) && <Card title={purchase ? "Review purchase recommendations" : "Ingredients at risk of shortage"} count={`${a.shortages.length} items`}>
      <p>Available = total usable stock across all batches as of {a.asOf}</p>
      <ul className={styles.list}>{(expanded ? a.shortages : a.shortages.slice(0, 3)).map(item => <li key={item.id}>
        <div className={styles.rowTitle}><strong>{item.name}</strong><span className={styles.danger}>Shortage {q(item.shortage)} {item.unit}</span></div>
        <StockAmounts item={item} />
        <div className={styles.bar} role="img" aria-label={`Stock covers ${q(Math.min(100, item.available / (item.need || 1) * 100))}% of demand`}><span style={{ width: `${Math.min(100, item.available / (item.need || 1) * 100)}%` }} /></div>
        <p className={styles.caption}>Stock coverage relative to demand; not an urgency score.</p>
        <details key={purchase ? "purchase" : "stock"} open={purchase}>
          <summary>Calculation and purchase details</summary>
          <p>BOM demand over {a.horizonDays} days: {q(item.demand)} {item.unit} · Shortage window: {item.needDays} days · Lead time {item.leadDays} days</p>
          <p>Shortage = Projected use {q(item.need ?? 0)} {item.unit} − Available {q(item.available)} {item.unit} · Only received stock is counted. Unconfirmed deliveries are excluded.</p>
          <ul>{a.usableBatches.filter(batch => batch.ingredientId === item.id).map(batch => <li key={batch.id}>Batch {batch.id}: Available {q(batch.quantity)} {item.unit} · Expires {batch.expiry}</li>)}</ul>
          <p className={styles.purchaseAmount}>{item.packs > 0 ? `Recommended purchase ${q(item.orderQuantity)} ${item.unit} = ${item.packs} ${item.purchaseLabel ?? "packs"} × ${q(item.packSize)} ${item.unit}` : "Purchasing paused: incomplete demand data"}</p>
          {item.purchaseLabel && <p>Demo quantities round up in increments of 1 {item.unit} · Supplier pack sizes are not available.</p>}
          {item.orderQuantity > item.shortage && <p>Purchase quantity exceeds shortage by {q(item.orderQuantity - item.shortage)} {item.unit} due to rounding or the minimum quantity of {q(item.minimumPacks * item.packSize)} {item.unit} This is not an additional shortage.</p>}
          <p>Demand uses daily averages. Check deliveries, shelf life, and lead-time stock before purchasing.</p>
        </details>
      </li>)}</ul>
      {!a.shortages.length && <p>No calculated shortages. Review any data warnings.</p>}
      {a.shortages.length > 3 && <button className={styles.fullButton} type="button" onClick={() => setExpanded(value => !value)}>{expanded ? "Show fewer" : `Show all ${a.shortages.length} items`}</button>}
      {!purchase && a.shortages.length > 0 && <button className={styles.primary} type="button" onClick={() => show("purchase")}>Review purchase recommendations</button>}
      {purchase && <PurchaseChatActions />}
    </Card>}
    {topic === "surplus" && <Card title="Surplus ingredients" count={`${a.surplus.length} items`}>
      <p>Demo rule: stock exceeds twice the projected use over {a.horizonDays} days</p>
      <div className={styles.tableScroll}><table className={styles.stockTable}><thead><tr><th>Ingredient</th><th>Available</th><th>Projected use / {a.horizonDays} days</th><th>Expected remainder</th></tr></thead><tbody>{a.surplus.map(item => <tr key={item.id}><th scope="row">{item.name}</th><td>{q(item.available)} {item.unit}</td><td>{q(item.demand)} {item.unit}</td><td>{q(item.excess)} {item.unit}</td></tr>)}</tbody></table></div>
      <p className={styles.caption}>Expected remainder = available − projected use. Expiry during this period is not simulated.</p>
      {!a.surplus.length && <p>No ingredients exceed the surplus threshold.</p>}
      <button className={styles.primary} type="button" onClick={() => show("menus")}>Find menus using these ingredients</button>
    </Card>}
    {topic === "expiry" && <Card title="Ingredients nearing expiry" count={`${a.expiring.length} batches`}>
      <p>Within 3 days of {a.asOf} · Use first-expiring batches first (FEFO); inspect before use.</p>
      <ul className={styles.list}>{a.expiring.map(batch => <li key={batch.id}><div className={styles.rowTitle}><strong>{a.stock.find(item => item.id === batch.ingredientId)?.name}</strong><Clock3 size={16} /></div><p>Batch {batch.id} · Available {q(batch.quantity)} {a.stock.find(item => item.id === batch.ingredientId)?.unit}</p><p>Expires {batch.expiry} · Single batch, not total stock.</p></li>)}</ul>
      {!a.expiring.length && <p>No batches nearing expiry.</p>}
      <p className={styles.caption}>Expired batches excluded: {a.excludedBatches} batches excluded from usable stock.</p>
      <button className={styles.primary} type="button" onClick={() => show("menus")}>View menus for preparation on the snapshot date</button>
    </Card>}
    {topic === "menus" && <Card title="Menus using remaining stock" count={`${a.menuPlan.length} menus with validated BOMs`}>
      <p>All BOM components are checked. The combined plan accounts for shared ingredients.</p>
      <ul className={styles.menuList}>{a.menuPlan.map(menu => <li key={menu.id}>
        <div className={styles.rowTitle}><strong>{menu.name}</strong>{menu.plates > 0 ? <CheckCircle2 size={16} className={styles.success} aria-label="Extra production possible" /> : <AlertTriangle size={16} className={styles.danger} aria-label="Insufficient ingredients" />}</div>
        <p>{menu.lines.map(line => line.name).join(" · ")}</p>
        <p>Validated BOM: {menu.lines.length} components · {menu.plates > 0 ? "Ingredients available for this plan" : `Limiting ingredient: ${menu.limiting}`}</p>
        {showPlan && <>
          <div className={styles.planAmount}>Allocated in the combined plan <strong>{menu.plates} plates</strong></div>
          <p>Standalone capacity: up to {menu.standalone} plates before forecast reservations. Do not add standalone capacities across menus.</p>
          <details><summary>View BOM and ingredient allocation</summary><ul>{menu.lines.map(line => <li key={line.ingredientId}>{line.name}: Use {q(line.quantity)} {line.unit}/plates · Before allocation: {q(line.before)} {line.unit} → Use {q(line.used)} {line.unit} → Remaining {q(line.after)} {line.unit}</li>)}</ul></details>
        </>}
      </li>)}</ul>
      {!a.menuPlan.length && <p>No surplus menus have a validated BOM.</p>}
      <button className={styles.fullButton} type="button" onClick={() => setShowPlan(value => !value)}>{showPlan ? "Hide plate counts and details" : "Show plate counts and the combined plan"}</button>
      {showPlan && <><p>Forecast demand is reserved first. Remaining stock is allocated in the order shown, capped at 10 extra plates per menu. Not a profit optimizer; prepare on the snapshot date only.</p>{a.completeDemand && a.menuPlan.some(menu => menu.plates > 0) && <Review id="menu-plan" decisions={decisions} decide={decide} />}</>}
    </Card>}
    {a.warnings.length > 0 && <Card title="Data checks" count={`${a.warnings.length} checks`}><ul>{a.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></Card>}
  </div>;
}
