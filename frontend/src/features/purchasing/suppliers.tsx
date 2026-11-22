"use client";

import { useLanguage } from "@/lib/language";

import { useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, Modal, Panel, Select, TableScroll } from "@/components/ui";
import { saveSupplier, supplierDisplayName, supplierError, type Supplier } from "@/lib/suppliers";
import { useLanguage } from "@/lib/language";
import styles from "./suppliers.module.css";

export function SupplierDirectory() {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [edit, setEdit] = useState<Supplier | "new" | null>(null);
  const [remove, setRemove] = useState<Supplier | null>(null);
  const matches = state.suppliers.filter(item => (status === "all" || item.active === (status === "active")) && `${item.name} ${item.contact} ${item.email}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <Panel title={t("Supplier directory")} description={t("Keep contact details and ingredient assignments up to date.")} actions={<button type="button" className="button primary" onClick={() => setEdit("new")}><Plus size={16} aria-hidden="true" />{t("Add supplier")}</button>}>
<<<<<<< HEAD
      <div className="filter-bar panel-filters"><div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search suppliers")} placeholder={t("Search supplier or contact")} value={query} onChange={event => setQuery(event.target.value)} /></div><Select aria-label={t("Supplier status")} value={status} onChange={event => setStatus(event.target.value)}><option value="all">{t("All statuses")}</option><option value="active">{t("Active")}</option><option value="inactive">{t("Inactive")}</option></Select><span className={styles.resultCount}>{t("{1} suppliers", matches.length)}</span></div>
=======
      <div className="filter-bar panel-filters"><div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search suppliers")} placeholder={t("Search supplier or contact")} value={query} onChange={event => setQuery(event.target.value)} /></div><Select aria-label={t("Supplier status")} value={status} onChange={event => setStatus(event.target.value)}><option value="all">{t("All statuses")}</option><option value="active">{t("Active")}</option><option value="inactive">{t("Inactive")}</option></Select><span className={styles.resultCount}>{matches.length} {t("suppliers")}</span></div>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
      {matches.length ? <TableScroll label={t("Restaurant suppliers")}><table><thead><tr><th>{t("Supplier")}</th><th>{t("Contact")}</th><th>{t("Email / phone")}</th><th>{t("Ingredients")}</th><th>{t("Status")}</th><th>{t("Actions")}</th></tr></thead><tbody>{matches.map(supplier => {
        const count = state.ingredients.filter(item => item.supplier === supplier.name).length;
        return <tr key={supplier.id}><td><span className="stacked-data"><strong>{supplier.name}</strong>{supplier.address && <small className={styles.address}>{supplier.address}</small>}</span></td><td>{supplier.contact || "—"}</td><td><span className="stacked-data"><span>{supplier.email || "—"}</span><small>{supplier.phone || "—"}</small></span></td><td><span className={styles.ingredientCount}>{count}</span></td><td><Badge tone={supplier.active ? "green" : "neutral"}>{supplier.active ? t("Active") : t("Inactive")}</Badge></td><td><div className={styles.actions}><button type="button" className="button compact" aria-label={t("Edit {1}", supplier.name)} onClick={() => setEdit(supplier)}><Pencil size={13} aria-hidden="true" />{t("Manage")}</button><button type="button" className="button compact" onClick={() => { update(previous => ({ ...previous, suppliers: previous.suppliers.map(item => item.id === supplier.id ? { ...item, active: !item.active } : item) })); notify(supplier.active ? "Supplier deactivated." : "Supplier activated."); }}>{supplier.active ? t("Deactivate") : t("Activate")}</button><button type="button" className="icon-button outline" disabled={count > 0} title={count ? t("Reassign linked ingredients before deleting.") : t("Delete unused supplier")} aria-label={t("Delete {1}", supplier.name)} onClick={() => setRemove(supplier)}><Trash2 size={15} aria-hidden="true" /></button></div></td></tr>;
      })}</tbody></table></TableScroll> : <Empty message={t("No suppliers match your search.")} />}
      <p className={styles.note}>{t("Only active suppliers can be used for new demo documents. Reassign linked ingredients before deleting a supplier.")}</p>
    </Panel>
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
<<<<<<< HEAD
      <label><input type="checkbox" checked={draft.active} onChange={event => field("active", event.target.checked)} />{t("Active supplier")}</label>
      <fieldset className={styles.assignments}><legend>{t("Supplied ingredients ({1})", assigned.length)}</legend><p>{t("Selecting an ingredient replaces its previous supplier. Unchecking a linked ingredient leaves it Unassigned.")}</p>{state.ingredients.map(ingredient => <label key={ingredient.id}><input type="checkbox" checked={assigned.includes(ingredient.id)} onChange={event => setAssigned(previous => event.target.checked ? [...previous, ingredient.id] : previous.filter(id => id !== ingredient.id))} />{ingredient.name}<small>{supplierDisplayName(ingredient.supplier, t)}</small></label>)}</fieldset>
=======
      <label><input type="checkbox" checked={draft.active} onChange={event => field("active", event.target.checked)} /> {t("Active supplier")}</label>
      <fieldset className={styles.assignments}><legend>{t("Supplied ingredients (")}{assigned.length})</legend><p>{t("Selecting an ingredient replaces its previous supplier. Unchecking a linked ingredient leaves it Unassigned.")}</p>{state.ingredients.map(ingredient => <label key={ingredient.id}><input type="checkbox" checked={assigned.includes(ingredient.id)} onChange={event => setAssigned(previous => event.target.checked ? [...previous, ingredient.id] : previous.filter(id => id !== ingredient.id))} />{ingredient.name}<small>{ingredient.supplier}</small></label>)}</fieldset>
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
      {draft.name && validation && <p className="notice warning">{t(validation)}</p>}{error && <p role="alert" className="notice warning">{t(error)}</p>}
      <div className="form-end"><button type="button" className="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="button primary" disabled={!!validation}>{t("Save supplier")}</button></div>
    </form>
  </Modal>;
}
