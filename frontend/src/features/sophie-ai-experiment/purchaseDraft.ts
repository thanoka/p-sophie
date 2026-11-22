import type { Analysis } from "./adviceEngine";
import { interpolate, type Translate } from "../../lib/translation";

export type PurchaseRow = { selected: boolean; quantity: string; rejectionReason: string };
export type PurchaseRows = Record<string, PurchaseRow>;
export type PurchaseMaster = { id: string; supplier: string; cost: number; supplierActive?: boolean }[];
export type PurchaseLine = { ingredientId: string; name: string; unit: string; quantity: number; recommended: number; minimum: number; supplier: string; unitCost: number; lineTotal: number; warnings: string[] };
export type PurchaseDraft = { sourceVersion: string; selectionKey: string; store: string; stockAsOf: string; from: string; to: string; horizon: number; lines: PurchaseLine[]; total: number; note: string };
export type DemoPurchaseOrder = PurchaseDraft & { id: string; issuedAt: string };

export class PurchaseLineError extends Error {
  constructor(readonly ingredient: string, readonly issue: string) {
    super(`${ingredient}: ${issue}`);
  }
}

export function initialPurchaseRows(analysis: Analysis): PurchaseRows {
  return Object.fromEntries(analysis.stock.filter(item => item.demand > 0).map(item => [item.id, {
    selected: item.orderQuantity > 0 && analysis.completeDemand && item.validPolicy,
    quantity: String(item.orderQuantity || Math.max(1, item.minimumPacks * item.packSize)), rejectionReason: "",
  }]));
}

export function quantityError(value: string, unit: string) {
  if (!value.trim() || !Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 1_000_000) return "Enter a quantity greater than 0 and no more than 1,000,000";
  if (["each", "piece", "pcs"].includes(unit) && !Number.isInteger(Number(value))) return "Piece quantities must be whole numbers";
  if (Math.abs(Number(value) * 1000 - Math.round(Number(value) * 1000)) > 1e-7) return "Use no more than 3 decimal places";
  return "";
}

export function preparePurchaseDraft(analysis: Analysis, rows: PurchaseRows, master: PurchaseMaster, source: { version: string; store: string; from: string; to: string; note: string }): PurchaseDraft {
  if (!analysis.completeDemand) throw new Error("Incomplete Forecast/BOM data. A demo document cannot be issued.");
  const selected = analysis.stock.filter(item => rows[item.id]?.selected);
  if (!selected.length) throw new Error("Select at least one item to purchase");
  const lines = selected.map(item => {
    const row = rows[item.id];
    if (row.rejectionReason) throw new PurchaseLineError(item.name, "Undo the rejection before selecting this item");
    if (!item.validPolicy) throw new PurchaseLineError(item.name, "Review purchasing data first");
    const error = quantityError(row.quantity, item.unit);
    if (error) throw new PurchaseLineError(item.name, error);
    const metadata = master.find(ingredient => ingredient.id === item.id);
    if (metadata?.supplierActive === false) throw new PurchaseLineError(item.name, "assign an active supplier in Purchasing before preparing a document.");
    if (!metadata || !metadata.supplier.trim() || !Number.isFinite(metadata.cost) || metadata.cost < 0) throw new PurchaseLineError(item.name, "Check the supplier and unit cost first");
    const quantity = Number(row.quantity);
    const minimum = item.minimumPacks * item.packSize;
    const warnings: string[] = [];
    if (quantity < item.orderQuantity) warnings.push("Below recommendation; a shortage may remain");
    if (quantity < minimum) warnings.push("Below the demo minimum; check supplier requirements");
    if (quantity > item.orderQuantity) warnings.push("Above recommendation; check storage and shelf life");
    return { ingredientId: item.id, name: item.name, unit: item.unit, quantity, recommended: item.orderQuantity, minimum, supplier: metadata.supplier, unitCost: metadata.cost, lineTotal: Math.round(quantity * metadata.cost * 100) / 100, warnings };
  });
  return {
    sourceVersion: source.version,
    selectionKey: JSON.stringify(lines.map(line => [line.ingredientId, line.quantity])),
    store: source.store, stockAsOf: analysis.asOf, from: source.from, to: source.to,
    horizon: analysis.horizonDays, lines, note: source.note.trim(),
    total: lines.reduce((sum, line) => sum + Math.round(line.lineTotal * 100), 0) / 100,
  };
}

export function purchaseDocumentKey(draft: PurchaseDraft) { return `${draft.sourceVersion}\n${draft.selectionKey}`; }

const escapeHtml = (value: string | number) => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
<<<<<<< HEAD
export function purchaseOrderHtml(order: DemoPurchaseOrder, options?: { language: "en" | "th"; t: Translate; formatDate: (date: string) => string }) {
  const suppliers = [...new Set(order.lines.map(line => line.supplier))];
  const t = options?.t ?? interpolate;
  const date = options?.formatDate ?? ((value: string) => value);
  const copy: Translate = (key, ...values) => escapeHtml(t(key, ...values));
  const tables = suppliers.map(supplier => {
    const rows = order.lines.filter(line => line.supplier === supplier).map(line => {
      const warnings = line.warnings.map(warning => copy(warning)).join(" · ");
      return `<tr><td>${escapeHtml(line.name)}${warnings ? `<br><small>${warnings}</small>` : ""}</td><td>${line.quantity} ${copy(line.unit)}</td><td>${line.unitCost.toFixed(2)}</td><td>${line.lineTotal.toFixed(2)}</td></tr>`;
    });
    return `<h2>${escapeHtml(supplier)}</h2><table><thead><tr><th>${copy("Ingredient")}</th><th>${copy("Order quantity")}</th><th>${copy("Unit cost (USD)")}</th><th>${copy("Amount (USD)")}</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
  });
  return `<!doctype html><html lang="${options?.language ?? "en"}"><meta charset="utf-8"><title>${escapeHtml(order.id)}</title><style>body{font:14px/1.7 system-ui,sans-serif;max-width:960px;margin:32px auto;padding:0 24px;color:#172b42}h1{font-size:24px}table{width:100%;border-collapse:collapse}th,td{padding:9px;border:1px solid #ccd6e0;text-align:left}.notice{padding:12px;background:#fff3d6}small{color:#576575}@media print{body{margin:0;padding:0}h2{break-after:avoid}tr{break-inside:avoid}}</style>
<h1>${copy("Demo purchase document — {1}", order.id)}</h1>
<p class="notice">${copy("DEMO ONLY · Review document only. Not a real order, not sent to suppliers, and no stock reservation or real PO is created.")}</p>
<p>${copy("Restaurant: {1}", order.store)}<br>${copy("Issued at: {1}", order.issuedAt)}<br>${copy("Mock stock as of {1} · Forecast {2} to {3}", date(order.stockAsOf), date(order.from), date(order.to))}</p>
${tables.join("")}
<p><strong>${copy("Estimated total cost {1}", `${order.total.toFixed(2)} USD`)}</strong> · ${copy("Demo costs, not supplier quotes. Tax and shipping excluded.")}</p>
<p>${copy("Note: {1}", order.note || "—")}</p><small>${copy("Open the file and use your browser to print or Save as PDF.")}</small></html>`;
=======
export function purchaseOrderHtml(order: DemoPurchaseOrder, translate: (copy: string) => string = copy => copy, language: "en" | "th" = "en") {
  const suppliers = [...new Set(order.lines.map(line => line.supplier))];
  const text = (copy: string) => escapeHtml(translate(copy));
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>${escapeHtml(order.id)}</title>
<style>body{font:14px/1.7 system-ui,sans-serif;max-width:960px;margin:32px auto;padding:0 24px;color:#172b42}h1{font-size:24px}table{width:100%;border-collapse:collapse}th,td{padding:9px;border:1px solid #ccd6e0;text-align:left}.notice{padding:12px;background:#fff3d6}small{color:#576575}@media print{body{margin:0;padding:0}h2{break-after:avoid}tr{break-inside:avoid}}</style>
<h1>${text("Demo purchase document")} — ${escapeHtml(order.id)}</h1>
<p class="notice">${text("DEMO ONLY · Review document only. Not a real order, not sent to suppliers, and no stock reservation or real PO is created.")}</p>
<p>${text("Restaurant:")} ${escapeHtml(order.store)}<br>${text("Issued at:")} ${escapeHtml(order.issuedAt)}<br>${text("Mock stock as of")} ${escapeHtml(order.stockAsOf)} · ${text("Forecast")} ${escapeHtml(order.from)} ${text("to")} ${escapeHtml(order.to)}</p>
${suppliers.map(supplier => `<h2>${escapeHtml(supplier)}</h2><table><thead><tr><th>${text("Ingredient")}</th><th>${text("Order quantity")}</th><th>${text("Unit cost (USD)")}</th><th>${text("Amount (USD)")}</th></tr></thead><tbody>${order.lines.filter(line => line.supplier === supplier).map(line => `<tr><td>${escapeHtml(line.name)}${line.warnings.length ? `<br><small>${line.warnings.map(text).join(" · ")}</small>` : ""}</td><td>${escapeHtml(line.quantity)} ${text(line.unit)}</td><td>${line.unitCost.toFixed(2)}</td><td>${line.lineTotal.toFixed(2)}</td></tr>`).join("")}</tbody></table>`).join("")}
<p><strong>${text("Estimated total cost")} ${order.total.toFixed(2)} USD</strong> · ${text("Demo costs in USD, not supplier quotes. Tax and shipping excluded.")}</p>
<p>${text("Note:")} ${escapeHtml(order.note || "—")}</p><small>${text("Open the file and use your browser to print or Save as PDF.")}</small></html>`;
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
}
