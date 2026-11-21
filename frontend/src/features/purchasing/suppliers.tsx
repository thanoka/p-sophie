"use client";

import { useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, Modal, Panel, Select, TableScroll } from "@/components/ui";
import { saveSupplier, supplierError, type Supplier } from "@/lib/suppliers";
import styles from "./suppliers.module.css";

export function SupplierDirectory() {
  const { state, update, notify } = useDemo();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [edit, setEdit] = useState<Supplier | "new" | null>(null);
  const [remove, setRemove] = useState<Supplier | null>(null);
  const matches = state.suppliers.filter(item => (status === "all" || item.active === (status === "active")) && `${item.name} ${item.contact} ${item.email}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <Panel title="Supplier directory" description="Keep contact details and ingredient assignments up to date." actions={<button type="button" className="button primary" onClick={() => setEdit("new")}><Plus size={16} aria-hidden="true" />Add supplier</button>}>
      <div className="filter-bar panel-filters"><div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search suppliers" placeholder="Search supplier or contact" value={query} onChange={event => setQuery(event.target.value)} /></div><Select aria-label="Supplier status" value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></Select><span className={styles.resultCount}>{matches.length} suppliers</span></div>
      {matches.length ? <TableScroll label="Restaurant suppliers"><table><thead><tr><th>Supplier</th><th>Contact</th><th>Email / phone</th><th>Ingredients</th><th>Status</th><th>Actions</th></tr></thead><tbody>{matches.map(supplier => {
        const count = state.ingredients.filter(item => item.supplier === supplier.name).length;
        return <tr key={supplier.id}><td><span className="stacked-data"><strong>{supplier.name}</strong>{supplier.address && <small className={styles.address}>{supplier.address}</small>}</span></td><td>{supplier.contact || "—"}</td><td><span className="stacked-data"><span>{supplier.email || "—"}</span><small>{supplier.phone || "—"}</small></span></td><td><span className={styles.ingredientCount}>{count}</span></td><td><Badge tone={supplier.active ? "green" : "neutral"}>{supplier.active ? "Active" : "Inactive"}</Badge></td><td><div className={styles.actions}><button type="button" className="button compact" aria-label={`Edit ${supplier.name}`} onClick={() => setEdit(supplier)}><Pencil size={13} aria-hidden="true" />Manage</button><button type="button" className="button compact" onClick={() => { update(previous => ({ ...previous, suppliers: previous.suppliers.map(item => item.id === supplier.id ? { ...item, active: !item.active } : item) })); notify(supplier.active ? "Supplier deactivated." : "Supplier activated."); }}>{supplier.active ? "Deactivate" : "Activate"}</button><button type="button" className="icon-button outline" disabled={count > 0} title={count ? "Reassign linked ingredients before deleting." : "Delete unused supplier"} aria-label={`Delete ${supplier.name}`} onClick={() => setRemove(supplier)}><Trash2 size={15} aria-hidden="true" /></button></div></td></tr>;
      })}</tbody></table></TableScroll> : <Empty message="No suppliers match your search." />}
      <p className={styles.note}>Only active suppliers can be used for new demo documents. Reassign linked ingredients before deleting a supplier.</p>
    </Panel>
    {edit && <SupplierForm supplier={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
    {remove && <Modal title="Delete supplier?" description={`${remove.name} has no linked ingredients.`} onClose={() => setRemove(null)}><p>This removes the unused supplier from this browser's demo directory.</p><div className={styles.actions}><button type="button" className="button" onClick={() => setRemove(null)}>Cancel</button><button type="button" className="button primary" onClick={() => { update(previous => previous.ingredients.some(item => item.supplier === remove.name) ? previous : { ...previous, suppliers: previous.suppliers.filter(item => item.id !== remove.id) }); setRemove(null); notify("Unused supplier removed."); }}>Delete supplier</button></div></Modal>}
  </>;
}

function SupplierForm({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  const { state, update, notify } = useDemo();
  const [draft, setDraft] = useState<Supplier>(() => supplier ?? { id: crypto.randomUUID(), name: "", contact: "", email: "", phone: "", address: "", notes: "", active: true });
  const [assigned, setAssigned] = useState(() => state.ingredients.filter(item => supplier && item.supplier === supplier.name).map(item => item.id));
  const [error, setError] = useState("");
  const validation = supplierError(draft, state.suppliers);
  function field(key: keyof Supplier, value: string | boolean) { setDraft(previous => ({ ...previous, [key]: value })); }
  return <Modal title={supplier ? "Edit supplier" : "Add supplier"} description="Manage supplier details and the ingredients they supply." onClose={onClose}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); try { const next = saveSupplier(state.suppliers, state.ingredients, draft, assigned); update(previous => ({ ...previous, ...next })); notify(supplier ? "Supplier updated. Ingredient assignments synchronized." : "Supplier added."); onClose(); } catch (cause) { setError((cause as Error).message); } }}>
      <Field label="Supplier name"><input data-modal-autofocus required maxLength={80} value={draft.name} onChange={event => field("name", event.target.value)} /></Field>
      <div className="field-grid"><Field label="Contact person"><input maxLength={100} value={draft.contact} onChange={event => field("contact", event.target.value)} /></Field><Field label="Phone"><input type="tel" maxLength={40} value={draft.phone} onChange={event => field("phone", event.target.value)} /></Field></div>
      <Field label="Email"><input type="email" maxLength={120} value={draft.email} onChange={event => field("email", event.target.value)} /></Field>
      <Field label="Address"><textarea rows={2} maxLength={300} value={draft.address} onChange={event => field("address", event.target.value)} /></Field>
      <Field label="Notes"><textarea rows={2} maxLength={500} value={draft.notes} onChange={event => field("notes", event.target.value)} /></Field>
      <label><input type="checkbox" checked={draft.active} onChange={event => field("active", event.target.checked)} /> Active supplier</label>
      <fieldset className={styles.assignments}><legend>Supplied ingredients ({assigned.length})</legend><p>Selecting an ingredient replaces its previous supplier. Unchecking a linked ingredient leaves it Unassigned.</p>{state.ingredients.map(ingredient => <label key={ingredient.id}><input type="checkbox" checked={assigned.includes(ingredient.id)} onChange={event => setAssigned(previous => event.target.checked ? [...previous, ingredient.id] : previous.filter(id => id !== ingredient.id))} />{ingredient.name}<small>{ingredient.supplier}</small></label>)}</fieldset>
      {draft.name && validation && <p className="notice warning">{validation}</p>}{error && <p role="alert" className="notice warning">{error}</p>}
      <div className="form-end"><button type="button" className="button" onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={!!validation}>Save supplier</button></div>
    </form>
  </Modal>;
}
