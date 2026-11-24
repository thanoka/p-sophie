"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Empty, Modal, Panel, TableScroll } from "@/components/ui";
import { number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import type { LiveSupplier } from "./data";
import styles from "./suppliers.module.css";

export function LiveSupplierDirectory({ suppliers }: { suppliers: LiveSupplier[] }) {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<LiveSupplier>();
  const search = query.trim().toLowerCase();
  const matches = suppliers.filter(supplier => [supplier.name, ...supplier.supplies.map(item => item.supply)]
    .some(value => value.toLowerCase().includes(search)));

  return <>
    <Panel title="Supplier directory">
      <div className="filter-bar panel-filters">
        <div className="search-field">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label={t("Search suppliers")} placeholder={t("Search supplier or ingredient")}
            value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <span className={styles.resultCount} role="status">{t("{1} suppliers", number(matches.length))}</span>
      </div>
      {matches.length ? <TableScroll label={t("Restaurant suppliers")}><table>
        <thead><tr><th>{t("Supplier")}</th><th>{t("Description")}</th><th>{t("Ingredients")}</th><th>{t("Actions")}</th></tr></thead>
        <tbody>{matches.map(supplier => <tr key={supplier.name}>
          <td><strong>{supplier.name}</strong></td>
          <td>{supplier.description || "—"}</td>
          <td><span className={styles.ingredientCount}>{number(supplier.supplies.length)}</span></td>
          <td><button type="button" className="button compact" aria-label={t("View supplies for {1}", supplier.name)} onClick={() => setSelected(supplier)}>{t("View supplies")}</button></td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message={suppliers.length ? "No suppliers match your search." : "No supplier records are available."} />}
    </Panel>
    {selected && <Modal title={selected.name} onClose={() => setSelected(undefined)}>
      <TableScroll label={t("Supplied ingredients")}><table>
        <thead><tr><th>{t("Ingredient")}</th><th className="numeric">{t("Minimum order")}</th><th className="numeric">{t("Lead time (days)")}</th></tr></thead>
        <tbody>{selected.supplies.map(item => <tr key={item.supply}>
          <td>{item.supply}</td><td className="numeric">{item.minimumOrder === null ? "—" : number(item.minimumOrder)}</td>
          <td className="numeric">{item.leadTime === null ? "—" : number(item.leadTime)}</td>
        </tr>)}</tbody>
      </table></TableScroll>
    </Modal>}
  </>;
}
