"use client";

import { useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, Modal, Panel, Select, TableScroll } from "@/components/ui";
import { saveSupplier, supplierDisplayName, supplierError, type Supplier } from "@/lib/suppliers";
import { useLanguage } from "@/lib/language";
import type { LiveSupplier } from "./data";
import { SupplierDetails, type SupplierDetailsData } from "./live-suppliers";
import styles from "./suppliers.module.css";

export function SupplierDirectory({ liveSuppliers = [], liveNotice }: { liveSuppliers?: LiveSupplier[]; liveNotice?: string }) {
  const { t, language } = useLanguage();
  const c = (en: string, th: string) => language === "th" ? th : en;
  const { state, update, notify } = useDemo();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const [edit, setEdit] = useState<Supplier | "new" | null>(null);
  const [remove, setRemove] = useState<Supplier | null>(null);
  const [details, setDetails] = useState<SupplierDetailsData | null>(null);
  // Different stores have no verified shared primary key. Never merge a local edit into a live supplier by name.
  const rows = [
    ...liveSuppliers.map(supplier => ({ key: JSON.stringify(["supabase", supplier.name]), origin: "supabase" as const,
      name: supplier.name, contact: "", email: "", phone: "", address: supplier.description ?? "", active: null,
      local: null as Supplier | null, supplies: supplier.supplies })),
    ...state.suppliers.map(supplier => ({ key: JSON.stringify(["demo", supplier.id]), origin: "demo" as const,
      ...supplier, local: supplier,
      supplies: state.ingredients.filter(item => item.supplier === supplier.name).map(item => ({
        supply: item.name, minimumOrder: item.minimumOrder, leadTime: item.leadDays, unit: item.unit,
      })) })),
  ];
  const search = query.trim().toLowerCase();
  const matches = rows.filter(item => (source === "all" || source === item.origin) &&
    (status === "all" || (item.active !== null && item.active === (status === "active"))) &&
    [item.name, item.contact, item.email, ...item.supplies.map(i => i.supply)].some(value => value.toLowerCase().includes(search)));
  return <>
    <Panel title={t("Supplier directory")} description={t("Keep contact details and ingredient assignments up to date.")} actions={<button type="button" className="button primary" onClick={() => setEdit("new")}><Plus size={16} aria-hidden="true" />{t("Add supplier")} (DEMO)</button>}>
      <p className="notice">{c("Local Demo supplier changes are saved only in this browser when storage is available. Supabase suppliers are read-only and are not changed.",
        "\u0e01\u0e32\u0e23\u0e41\u0e01\u0e49\u0e44\u0e02\u0e1c\u0e39\u0e49\u0e08\u0e31\u0e14\u0e2b\u0e32 Demo \u0e1a\u0e31\u0e19\u0e17\u0e36\u0e01\u0e40\u0e09\u0e1e\u0e32\u0e30\u0e43\u0e19\u0e40\u0e1a\u0e23\u0e32\u0e27\u0e4c\u0e40\u0e0b\u0e2d\u0e23\u0e4c\u0e19\u0e35\u0e49\u0e40\u0e21\u0e37\u0e48\u0e2d\u0e43\u0e0a\u0e49\u0e1e\u0e37\u0e49\u0e19\u0e17\u0e35\u0e48\u0e08\u0e31\u0e14\u0e40\u0e01\u0e47\u0e1a\u0e44\u0e14\u0e49 \u0e02\u0e49\u0e2d\u0e21\u0e39\u0e25 Supabase \u0e2d\u0e48\u0e32\u0e19\u0e44\u0e14\u0e49\u0e2d\u0e22\u0e48\u0e32\u0e07\u0e40\u0e14\u0e35\u0e22\u0e27 \u0e44\u0e21\u0e48\u0e16\u0e39\u0e01\u0e41\u0e01\u0e49\u0e44\u0e02")}</p>
      {liveNotice && <p className="notice warning" role="status">{liveNotice}</p>}
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search suppliers")} placeholder={t("Search supplier or ingredient")} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <Select aria-label={c("Supplier data source", "\u0e41\u0e2b\u0e25\u0e48\u0e07\u0e02\u0e49\u0e2d\u0e21\u0e39\u0e25\u0e1c\u0e39\u0e49\u0e08\u0e31\u0e14\u0e2b\u0e32")} value={source} onChange={event => setSource(event.target.value)}><option value="all">{c("All sources", "\u0e17\u0e38\u0e01\u0e41\u0e2b\u0e25\u0e48\u0e07\u0e02\u0e49\u0e2d\u0e21\u0e39\u0e25")}</option><option value="supabase">Supabase</option><option value="demo">DEMO</option></Select>
        <Select aria-label={t("Supplier status")} value={status} onChange={event => setStatus(event.target.value)}><option value="all">{t("All statuses")}</option><option value="active">{t("Active")} (DEMO)</option><option value="inactive">{t("Inactive")} (DEMO)</option></Select>
        <span className={styles.resultCount}>{t("{1} suppliers", matches.length)}</span>
      </div>
      {matches.length ? <TableScroll label={t("Restaurant suppliers")}><table><thead><tr><th>{t("Supplier")}</th><th>{t("Contact")}</th><th>{t("Email / phone")}</th><th>{t("Ingredients")}</th><th>{t("Status")}</th><th>{t("Actions")}</th></tr></thead><tbody>{matches.map(row => {
        const supplier = row.local;
        return <tr key={row.key}><td><span className="stacked-data"><strong>{row.name}</strong><small>{row.origin === "demo" ? "DEMO" : "Supabase"} · {row.origin === "demo" ? c("Browser-local", "\u0e43\u0e19\u0e40\u0e1a\u0e23\u0e32\u0e27\u0e4c\u0e40\u0e0b\u0e2d\u0e23\u0e4c") : c("Read-only", "\u0e2d\u0e48\u0e32\u0e19\u0e44\u0e14\u0e49\u0e2d\u0e22\u0e48\u0e32\u0e07\u0e40\u0e14\u0e35\u0e22\u0e27")}</small>{row.address && <small className={styles.address}>{row.address}</small>}</span></td>
          <td>{row.contact || "—"}</td><td><span className="stacked-data"><span>{row.email || "—"}</span><small>{row.phone || "—"}</small></span></td>
          <td><span className={styles.ingredientCount}>{row.supplies.length}</span></td>
          <td><Badge tone={row.active === null ? "neutral" : row.active ? "green" : "neutral"}>{row.active === null ? c("Unknown", "\u0e22\u0e31\u0e07\u0e44\u0e21\u0e48\u0e17\u0e23\u0e32\u0e1a") : row.active ? t("Active") : t("Inactive")}</Badge></td>
          <td><div className={styles.actions}>
            <button type="button" className="button compact" aria-label={c("View details", "\u0e23\u0e32\u0e22\u0e25\u0e30\u0e40\u0e2d\u0e35\u0e22\u0e14\u0e27\u0e31\u0e15\u0e16\u0e38\u0e14\u0e34\u0e1a") + ": " + row.name} onClick={() => setDetails({ name: row.name, origin: row.origin, supplies: row.supplies })}>{c("View details", "\u0e23\u0e32\u0e22\u0e25\u0e30\u0e40\u0e2d\u0e35\u0e22\u0e14\u0e27\u0e31\u0e15\u0e16\u0e38\u0e14\u0e34\u0e1a")}</button>
            {supplier && <>
              <button type="button" className="button compact" aria-label={t("Edit {1}", supplier.name)} onClick={() => setEdit(supplier)}><Pencil size={13} aria-hidden="true" />{t("Manage")}</button>
              <button type="button" className="button compact" onClick={() => { update(previous => ({ ...previous, suppliers: previous.suppliers.map(item => item.id === supplier.id ? { ...item, active: !item.active } : item) })); notify(supplier.active ? "Supplier deactivated." : "Supplier activated."); }}>{supplier.active ? t("Deactivate") : t("Activate")}</button>
              <button type="button" className="icon-button outline" disabled={row.supplies.length > 0} title={row.supplies.length ? t("Reassign linked ingredients before deleting.") : t("Delete unused supplier")} aria-label={t("Delete {1}", supplier.name)} onClick={() => setRemove(supplier)}><Trash2 size={15} aria-hidden="true" /></button>
            </>}
          </div></td></tr>;
      })}</tbody></table></TableScroll> : <Empty message={t("No suppliers match your search.")} />}
      <p className={styles.note}>{t("Only active suppliers can be used for new demo documents. Reassign linked ingredients before deleting a supplier.")}</p>
    </Panel>
    {details && <SupplierDetails supplier={details} onClose={() => setDetails(null)} />}
    {edit && <SupplierForm supplier={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
    {remove && <Modal title={t("Delete supplier?")} description={t("{1} has no linked ingredients.", remove.name)} onClose={() => setRemove(null)}><p>{t("This removes the unused supplier from this browser's demo directory.")}</p><div className={styles.actions}><button type="button" className="button" onClick={() => setRemove(null)}>{t("Cancel")}</button><button type="button" className="button primary" onClick={() => { update(previous => previous.ingredients.some(item => item.supplier === remove.name) ? previous : { ...previous, suppliers: previous.suppliers.filter(item => item.id !== remove.id) }); setRemove(null); notify("Unused supplier removed."); }}>{t("Delete supplier")}</button></div></Modal>}
  </>;
}

function SupplierForm({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const [draft, setDraft] = useState<Supplier>(() => supplier ?? { id: crypto.randomUUID(), name: "", contact: "", email: "", phone: "", address: "", notes: "", active: true });
  const [assigned, setAssigned] = useState(() => state.ingredients.filter(item => supplier && item.supplier === supplier.name).map(item => item.id));
  const [error, setError] = useState("");
  const validation = supplierError(draft, state.suppliers);
  function field(key: keyof Supplier, value: string | boolean) { setDraft(previous => ({ ...previous, [key]: value })); }
  return <Modal title={supplier ? t("Edit supplier") : t("Add supplier")} description={t("Manage supplier details and the ingredients they supply.")} onClose={onClose}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); try { const next = saveSupplier(state.suppliers, state.ingredients, draft, assigned); update(previous => ({ ...previous, ...next })); notify(supplier ? "Supplier updated. Ingredient assignments synchronized." : "Supplier added."); onClose(); } catch (cause) { setError((cause as Error).message); } }}>
      <Field label={t("Supplier name")}><input data-modal-autofocus required maxLength={80} value={draft.name} onChange={event => field("name", event.target.value)} /></Field>
      <div className="field-grid"><Field label={t("Contact person")}><input maxLength={100} value={draft.contact} onChange={event => field("contact", event.target.value)} /></Field><Field label={t("Phone")}><input type="tel" maxLength={40} value={draft.phone} onChange={event => field("phone", event.target.value)} /></Field></div>
      <Field label={t("Email")}><input type="email" maxLength={120} value={draft.email} onChange={event => field("email", event.target.value)} /></Field>
      <Field label={t("Address")}><textarea rows={2} maxLength={300} value={draft.address} onChange={event => field("address", event.target.value)} /></Field>
      <Field label={t("Notes")}><textarea rows={2} maxLength={500} value={draft.notes} onChange={event => field("notes", event.target.value)} /></Field>
      <label><input type="checkbox" checked={draft.active} onChange={event => field("active", event.target.checked)} />{t("Active supplier")}</label>
      <fieldset className={styles.assignments}><legend>{t("Supplied ingredients ({1})", assigned.length)}</legend><p>{t("Selecting an ingredient replaces its previous supplier. Unchecking a linked ingredient leaves it Unassigned.")}</p>{state.ingredients.map(ingredient => <label key={ingredient.id}><input type="checkbox" checked={assigned.includes(ingredient.id)} onChange={event => setAssigned(previous => event.target.checked ? [...previous, ingredient.id] : previous.filter(id => id !== ingredient.id))} />{ingredient.name}<small>{supplierDisplayName(ingredient.supplier, t)}</small></label>)}</fieldset>
      {draft.name && validation && <p className="notice warning">{t(validation)}</p>}{error && <p role="alert" className="notice warning">{t(error)}</p>}
      <div className="form-end"><button type="button" className="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="button primary" disabled={!!validation}>{t("Save supplier")}</button></div>
    </form>
  </Modal>;
}
