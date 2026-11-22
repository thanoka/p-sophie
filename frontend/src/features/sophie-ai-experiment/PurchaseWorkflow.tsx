"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Pencil, X } from "lucide-react";
import { Badge, Empty, Modal, TableScroll } from "@/components/ui";
import { money } from "@/lib/demo";
import { formatQuantity as q } from "./adviceEngine";
import { useSharedAnalysis } from "./SharedAnalysisProvider";
import { purchaseDocumentKey, purchaseOrderHtml, quantityError, type DemoPurchaseOrder, type PurchaseDraft } from "./purchaseDraft";
import styles from "./purchase-workflow.module.css";

function EditRecommendation({ id }: { id: string }) {
  const shared = useSharedAnalysis();
  const item = shared.analysis.stock.find(stock => stock.id === id)!;
  const row = shared.purchaseRows[id];
  const popup = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [quantity, setQuantity] = useState(row.quantity);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState("");
  const [version, setVersion] = useState(shared.version);
  const [error, setError] = useState("");
  const [position, setPosition] = useState({ top: 0, left: 0 });
  function close() { popup.current?.hidePopover(); }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (version !== shared.version) { setError("Data changed. Close and reopen this editor."); return; }
    const problem = cancel ? (!reason.trim() ? "Enter a cancellation reason." : "") : quantityError(quantity, item.unit);
    if (problem) { setError(problem); return; }
    shared.editPurchase(id, cancel ? { selected: false, rejectionReason: reason.trim() } : { quantity, rejectionReason: "" });
    close();
  }
  return <>
    <button type="button" className={`button compact ${styles.editIcon}`} aria-label={`Edit recommendation ${item.name}`} aria-haspopup="dialog" title="Edit quantity or cancel recommendation" disabled={!item.validPolicy || !shared.analysis.completeDemand || !!row.rejectionReason} onClick={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      setPosition({ left: Math.max(8, Math.min(rect.right - 330, window.innerWidth - 338)), top: Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 400)) });
      setQuantity(row.quantity); setCancel(false); setReason(""); setError(""); setVersion(shared.version);
      popup.current?.showPopover();
      popup.current?.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
    }}><Pencil size={16} aria-hidden="true" /></button>
    <div ref={popup} popover="auto" role="dialog" aria-labelledby={titleId} className={styles.editPopover} style={position}>
      <div className={styles.popoverHeading}><strong id={titleId}>{item.name}</strong><button type="button" className="icon-button" aria-label="Close recommendation editor" onClick={close}><X size={17} /></button></div>
      <form onSubmit={submit} className={styles.popoverForm}>
        <small>Suggested: {q(item.orderQuantity)} {item.unit}</small>
        <label>Order quantity ({item.unit})<input type="number" aria-label={`Edit order quantity ${item.name}`} value={quantity} min={item.unit === "each" ? 1 : 0.001} max={1000000} step={item.unit === "each" ? 1 : 0.001} disabled={cancel} onChange={event => { setQuantity(event.target.value); setError(""); }} /></label>
        <label className={styles.cancelOption}><input type="checkbox" checked={cancel} onChange={event => { setCancel(event.target.checked); setError(""); }} />Cancel this recommendation</label>
        {cancel && <label>Cancellation reason<textarea aria-label="Cancellation reason" required maxLength={500} rows={3} value={reason} onChange={event => setReason(event.target.value)} placeholder="Explain why this item is not needed" /></label>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.toolbar}><button type="button" className="button compact" onClick={close}>Close</button><button type="submit" className="button primary compact">{cancel ? "Confirm cancellation" : "Save quantity"}</button></div>
      </form>
    </div>
  </>;
}

export function PurchaseEditor() {
  const shared = useSharedAnalysis();
  const { analysis: a, purchaseRows, editPurchase, selectPurchases, requestRejection, previewPurchase } = shared;
  const [showAll, setShowAll] = useState(false);
  const [onlySelected, setOnlySelected] = useState(false);
  const [error, setError] = useState("");
  const allRows = a.stock.filter(item => item.demand > 0);
  const candidates = showAll ? allRows : a.shortages;
  const rows = onlySelected ? allRows.filter(item => purchaseRows[item.id]?.selected) : candidates;
  const selectedIds = Object.keys(purchaseRows).filter(id => purchaseRows[id].selected);
  const invalidSelected = a.stock.some(item => purchaseRows[item.id]?.selected && (quantityError(purchaseRows[item.id].quantity, item.unit) || !item.validPolicy));
  const rejectedCount = Object.values(purchaseRows).filter(row => row.rejectionReason).length;
  return <div className={styles.editor}>
    <div className={styles.toolbar}>
      <button type="button" className="button compact" onClick={() => selectPurchases(rows.filter(item => item.validPolicy).map(item => item.id), true)}>Select all visible</button>
      <button type="button" className="button compact" onClick={() => selectPurchases(Object.keys(purchaseRows), false)}>Clear selection</button>
      <label><input type="checkbox" checked={onlySelected} onChange={event => setOnlySelected(event.target.checked)} /> Show selected items only</label>
      <button type="button" className="button compact" aria-pressed={showAll} onClick={() => setShowAll(value => !value)}>{showAll ? "Show shortages only" : "Show all forecast ingredients"}</button>
    </div>
    <p className={styles.selection} role="status">Selected: {selectedIds.length} items · Rejected: {rejectedCount} items · Uncheck to skip, or reject to record a reason</p>
    {rows.length ? <TableScroll label="Shared ingredient purchase suggestions"><table>
      <thead><tr><th><span className="sr-only">Select items</span></th><th>Ingredient</th><th className="numeric">Available</th><th className="numeric">Needed · {a.horizonDays} days</th><th className="numeric">Shortage</th><th className="numeric">Suggested</th><th>Order quantity</th><th>Actions</th></tr></thead>
      <tbody>{rows.map(item => {
        const row = purchaseRows[item.id];
        const qtyError = row.selected ? quantityError(row.quantity, item.unit) : "";
        const minimum = item.minimumPacks * item.packSize;
        return <tr key={item.id} className={row.selected ? styles.selectedRow : undefined}>
          <td><input type="checkbox" aria-label={`Select purchase ${item.name}`} checked={row.selected} disabled={!!row.rejectionReason || !item.validPolicy || !a.completeDemand} onChange={event => editPurchase(item.id, { selected: event.target.checked })} /></td>
          <td><strong>{item.name}</strong>{row.rejectionReason && <div className={styles.rejected}><Badge tone="red">Rejected</Badge><p>Reason: {row.rejectionReason}</p><button type="button" className="button compact" onClick={() => editPurchase(item.id, { rejectionReason: "", selected: false })}>Undo rejection</button></div>}</td>
          <td className="numeric">{q(item.available)} {item.unit}</td><td className="numeric">{q(item.demand)} {item.unit}</td>
          <td className="numeric"><Badge tone={item.shortage > 0 ? "red" : "green"}>{q(item.shortage)} {item.unit}</Badge></td>
          <td className="numeric">{a.completeDemand && item.validPolicy ? `${q(item.orderQuantity)} ${item.unit}` : "Awaiting data checks"}</td>
          <td><span className={styles.quantity}>{q(Number(row.quantity))} {item.unit}</span>
            {qtyError && <p className={styles.error}>{qtyError}</p>}
            {!qtyError && row.selected && Number(row.quantity) < item.orderQuantity && <p className={styles.warning}>Below recommendation: {q(item.orderQuantity)} {item.unit}</p>}
            {!qtyError && row.selected && Number(row.quantity) < minimum && <p className={styles.warning}>Below minimum: {q(minimum)} {item.unit}</p>}
          </td>
          <td><div className={styles.rowActions}><EditRecommendation id={item.id} /><button type="button" className="button compact" onClick={() => shared.openChat("purchase")}>Details</button></div></td>
        </tr>;
      })}</tbody>
    </table></TableScroll> : <Empty message={onlySelected ? "No selected items in this view. Turn off the filter to select more." : "No shortages for the forecasted items in this period."} />}
    <div className={styles.footer}>
      <button type="button" className="button primary" disabled={!selectedIds.length || invalidSelected || !a.completeDemand} onClick={() => { try { previewPurchase(); shared.setEditorOpen(false); setError(""); } catch (cause) { setError((cause as Error).message); } }}>Review and issue demo purchase document ({selectedIds.length})</button>
      <button type="button" className="button" disabled={!selectedIds.length} onClick={() => requestRejection(selectedIds)}>Reject selected items with reason</button>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <small>Edit quantities before review. No supplier orders or real POs are created.</small>
      {shared.documents.length > 0 && <details><summary>Demo documents issued this session ({shared.documents.length})</summary><ul>{shared.documents.map(document => <li key={document.id}><button type="button" className="table-link text-button" onClick={() => shared.setViewDocumentKey(purchaseDocumentKey(document))}>{document.id}</button> · {document.lines.length} items · Forecast {document.horizon} days</li>)}</ul></details>}
    </div>
  </div>;
}

export function PurchaseChatActions() {
  const { purchaseRows, decisions, decisionReasons, documents, setEditorOpen, requestRejection, analysis } = useSharedAnalysis();
  const selected = Object.entries(purchaseRows).filter(([, row]) => row.selected);
  const rejected = Object.entries(purchaseRows).filter(([, row]) => row.rejectionReason);
  return <div className={styles.chatActions}>
    <p>Selected: {selected.length} items · Rejected: {rejected.length} items</p>
    {selected.length > 0 && <details><summary>Edited order quantities ({selected.length} items)</summary><ul>{selected.map(([id, row]) => { const item = analysis.stock.find(stock => stock.id === id)!; return <li key={id}>{item.name}: {quantityError(row.quantity, item.unit) ? "Correct the quantity" : `${q(Number(row.quantity))} ${item.unit}`} · Recommended: {q(item.orderQuantity)} {item.unit}</li>; })}</ul></details>}
    {rejected.length > 0 && <details><summary>Rejection reason</summary><ul>{rejected.map(([id, row]) => <li key={id}>{analysis.stock.find(item => item.id === id)?.name}: {row.rejectionReason}</li>)}</ul></details>}
    {decisions.purchase && <p role="status">{decisions.purchase === "accepted" ? "Demo purchase document issued" : "Recommendation set rejected"}{decisionReasons.purchase ? ` · ${decisionReasons.purchase}` : ""}</p>}
    <button type="button" onClick={() => setEditorOpen(true)}>Select items, edit quantities, and review demo document</button>
    <button type="button" disabled={!selected.length} onClick={() => requestRejection(selected.map(([id]) => id), "purchase")}>Reject selected items with reason</button>
    <small>Demo documents this session: {documents.length} documents · No real orders placed</small>
  </div>;
}

function RejectDialog() {
  const { rejection, analysis, version, cancelRejection, confirmRejection } = useSharedAnalysis();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  if (!rejection) return null;
  function submit(event: FormEvent) { event.preventDefault(); try { confirmRejection(reason); } catch (cause) { setError((cause as Error).message); } }
  return <Modal title="Reject recommendation with reason" description="Rejected items are excluded from demo purchase documents." onClose={cancelRejection}>
    <form onSubmit={submit} className={styles.dialogForm}>
      <ul>{rejection.ids.map(id => <li key={id}>{analysis.stock.find(item => item.id === id)?.name ?? id}</li>)}</ul>
      <label>Rejection reason<textarea data-modal-autofocus aria-label="Rejection reason" required maxLength={500} rows={3} value={reason} onChange={event => setReason(event.target.value)} placeholder="For example: delivery expected tomorrow, or stock needs recounting" /></label>
      <small>Demo session memory only. Nothing is sent and real data is unchanged.</small>
      {rejection.version !== version && <p role="alert" className={styles.error}>Data has changed. Close and review the new analysis.</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.toolbar}><button type="button" className="button" onClick={cancelRejection}>Cancel</button><button type="submit" className="button primary" disabled={!reason.trim() || rejection.version !== version}>Confirm rejection</button></div>
    </form>
  </Modal>;
}

function OrderContents({ draft }: { draft: PurchaseDraft }) {
  return <div className={styles.order}>
    <p className={styles.demo}>DEMO ONLY · Demo purchase document. Not sent to suppliers; stock and real POs are unchanged.</p>
    <p>{draft.store} · Stock as of {draft.stockAsOf}<br />Forecast {draft.from} to {draft.to} · {draft.lines.length} selected items</p>
    {[...new Set(draft.lines.map(line => line.supplier))].map(supplier => <section key={supplier}><h3>{supplier}</h3><TableScroll label={`Demo document for ${supplier}`}><table><thead><tr><th>Ingredient</th><th className="numeric">Order quantity</th><th className="numeric">Unit cost</th><th className="numeric">Amount</th></tr></thead><tbody>{draft.lines.filter(line => line.supplier === supplier).map(line => <tr key={line.ingredientId}><td>{line.name}{line.warnings.map(warning => <p key={warning} className={styles.warning}>{warning}</p>)}</td><td className="numeric">{q(line.quantity)} {line.unit}</td><td className="numeric">{money(line.unitCost)}</td><td className="numeric">{money(line.lineTotal)}</td></tr>)}</tbody></table></TableScroll></section>)}
    <p><strong>Estimated total cost {money(draft.total)}</strong><br /><small>Demo costs in USD, not supplier quotes. Tax and shipping excluded.</small></p>
  </div>;
}

function downloadOrder(order: DemoPurchaseOrder) {
  const blob = new Blob([purchaseOrderHtml(order)], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = `${order.id}.html`;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PreviewDialog() {
  const { preview, previewIsCurrent, setPreview, issuePreview } = useSharedAnalysis();
  const [error, setError] = useState("");
  if (!preview) return null;
  return <Modal title="Review demo purchase document" description="Check edited quantities, suppliers, and warnings before confirming." onClose={() => setPreview(null)}>
    <OrderContents draft={preview} />
    <label className={styles.note}>Document note<textarea maxLength={500} rows={2} value={preview.note} onChange={event => setPreview({ ...preview, note: event.target.value })} /></label>
    {!previewIsCurrent && <p role="alert" className={styles.error}>Data or selection changed. Close and prepare a new preview.</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.footer}><button type="button" className="button" onClick={() => setPreview(null)}>Back to editing</button><button type="button" className="button primary" disabled={!previewIsCurrent} onClick={() => { try { issuePreview(); } catch (cause) { setError((cause as Error).message); } }}>Confirm demo document</button></div>
  </Modal>;
}

export function PurchaseDialogs() {
  const { rejection, editorOpen, setEditorOpen, preview, viewedDocument, setViewDocumentKey } = useSharedAnalysis();
  if (rejection) return <RejectDialog key={`${rejection.version}-${rejection.ids.join(",")}-${rejection.scope}`} />;
  if (viewedDocument) return <Modal title={viewedDocument.id} description="Demo document issued · This snapshot keeps the values used at issue time." onClose={() => setViewDocumentKey(null)}><OrderContents draft={viewedDocument} />{viewedDocument.note && <p>Note: {viewedDocument.note}</p>}<div className={styles.footer}><button type="button" className="button primary" onClick={() => downloadOrder(viewedDocument)}>Download demo document (.html)</button><small>Open to print or Save as PDF. Download before reloading to keep a copy.</small></div></Modal>;
  if (preview) return <PreviewDialog />;
  if (editorOpen) return <Modal title="Select items and edit purchase quantities" description="Edits are shared with the Purchasing table" onClose={() => setEditorOpen(false)}><PurchaseEditor /></Modal>;
  return null;
}
