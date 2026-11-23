import type { Translate } from "./translation";

export type Supplier = { id: string; name: string; contact: string; email: string; phone: string; address: string; notes: string; active: boolean };
type SuppliedIngredient = { id: string; supplier: string };

export function supplierDisplayName(name: string, t: Translate) {
  return name === "Unassigned" ? t("Unassigned") : name;
}

export function mergeSupplierDirectory(existing: Supplier[] | undefined, ingredients: SuppliedIngredient[]): Supplier[] {
  const suppliers = [...(existing ?? [])];
  const names = new Set(suppliers.map(item => item.name.toLowerCase()));
  for (const ingredient of ingredients) {
    const name = ingredient.supplier.trim();
    if (!name || name === "Unassigned" || names.has(name.toLowerCase())) continue;
    suppliers.push({ id: `supplier-${encodeURIComponent(name)}`, name, contact: "", email: "", phone: "", address: "", notes: "", active: true });
    names.add(name.toLowerCase());
  }
  return suppliers;
}

export function supplierError(supplier: Supplier, directory: Supplier[]) {
  if (!supplier.name.trim() || supplier.name.trim().length > 80 || supplier.name.trim().toLowerCase() === "unassigned") return "Enter a supplier name of 1–80 characters. Unassigned is reserved.";
  if (directory.some(item => item.id !== supplier.id && item.name.toLowerCase() === supplier.name.trim().toLowerCase())) return "A supplier already uses this name.";
  if (supplier.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supplier.email)) return "Enter a valid email address.";
  return "";
}

export function saveSupplier<T extends SuppliedIngredient>(directory: Supplier[], ingredients: T[], draft: Supplier, assignedIds: string[]) {
  const supplier = { ...draft, name: draft.name.trim(), contact: draft.contact.trim(), email: draft.email.trim(), phone: draft.phone.trim(), address: draft.address.trim(), notes: draft.notes.trim() };
  const error = supplierError(supplier, directory);
  if (error) throw new Error(error);
  const previous = directory.find(item => item.id === supplier.id);
  const assigned = new Set(assignedIds);
  return {
    suppliers: previous ? directory.map(item => item.id === supplier.id ? supplier : item) : [...directory, supplier],
    ingredients: ingredients.map(item => assigned.has(item.id) ? { ...item, supplier: supplier.name } : previous && item.supplier === previous.name ? { ...item, supplier: "Unassigned" } : item),
  };
}
