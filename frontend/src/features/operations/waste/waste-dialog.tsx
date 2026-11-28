"use client";

import { useEffect, useState } from "react";
import { Field, Modal, Select } from "@/components/ui";
import { isDate, localDate } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import styles from "@/features/insights.module.css";
import { loadStockSnapshot, type StockItem } from "../inventory/data";
import type { WasteEntry } from "./data";

const reasons = ["Expired", "Damaged in handling", "Quality check", "Spill or drop", "Other"] as const;
const pieceUnits = new Set(["each", "piece", "pieces", "pcs", "pcs."]);
type IngredientOptions = { date: string; items: StockItem[]; failed?: boolean };

const saveFailed = "Could not save waste. Refresh the report before trying again.";
const deleteFailed = "Could not delete waste. Refresh the report before trying again.";

function originalRecord(entry: WasteEntry) {
  return {
    Date: entry.date, Batch_ID: entry.batchId, SKU_ID: entry.skuId, Reason: entry.reason,
    Quantity: entry.quantity, Base_Unit: entry.unit, Value_Of_Loss_USD: entry.cost,
  };
}

function wasteError(error: { code: string; message: string }, fallback: string) {
  switch (error.code) {
    case "23505": return "A waste entry already exists for this SKU, batch, and date.";
    case "42501": return "Your account cannot log waste.";
    case "22023": return error.message;
    case "P0002": return "This waste entry has changed. Refresh the report and try again.";
    case "PGRST202": return "The Supabase database functions for this action need to be installed.";
    default: return fallback;
  }
}

export function WasteDialog({ entry, onClose, onSaved, onDeleted }: {
  entry?: WasteEntry; onClose: () => void; onSaved: (date: string) => void; onDeleted: () => void;
}) {
  const { formatDate, t } = useLanguage();
  const today = localDate();
  const [date, setDate] = useState(entry?.date ?? today);
  const [result, setResult] = useState<IngredientOptions>();
  const [skuId, setSkuId] = useState(entry?.skuId ?? "");
  const [batchId, setBatchId] = useState(entry?.batchId ?? "");
  const [quantityInput, setQuantityInput] = useState(entry ? String(entry.quantity) : "");
  const [reason, setReason] = useState(entry?.reason ?? "");
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);

  const dateValid = isDate(date) && (date <= today || date === entry?.date);
  const options = result?.date === date ? result : undefined;
  const item = options?.items.find(row => row.id === skuId);
  const quantity = Number(quantityInput);
  const originalIngredient = entry && date === entry.date && skuId === entry.skuId ? entry : undefined;
  const sameQuantity = !!originalIngredient && batchId.trim() === originalIngredient.batchId &&
    quantity === originalIngredient.quantity && !!quantityInput;
  const unit = sameQuantity ? originalIngredient?.unit : item?.unit ?? originalIngredient?.unit;
  const wholeUnits = pieceUnits.has(unit?.trim().toLowerCase() ?? "");
  const valid = dateValid && !!batchId.trim() && !!reason && (sameQuantity ||
    (!!item && Number.isFinite(quantity) && quantity > 0 && (!wholeUnits || Number.isInteger(quantity))));

  useEffect(() => {
    if (!dateValid) return;
    const controller = new AbortController();
    async function loadOptions() {
      try {
        const snapshot = await loadStockSnapshot(getSupabaseClient(), date, false, controller.signal);
        if (!controller.signal.aborted) setResult({ date, items: snapshot?.items ?? [] });
      } catch {
        if (!controller.signal.aborted) setResult({ date, items: [], failed: true });
      }
    }
    void loadOptions();
    return () => controller.abort();
  }, [date, dateValid]);

  async function save() {
    if (!valid || pending) return;
    setPending(true);
    setSaveError("");
    try {
      const client = getSupabaseClient();
      const values = {
        p_waste_date: date, p_sku_id: skuId, p_batch_id: batchId.trim(), p_quantity: quantity, p_reason: reason,
      };
      const { error } = entry
        ? await client.rpc("update_waste", { ...values, p_existing: originalRecord(entry) })
        : await client.rpc("record_waste", values);
      if (error) {
        setSaveError(wasteError(error, saveFailed));
        return;
      }
      onSaved(date);
    } catch {
      setSaveError(saveFailed);
    } finally {
      setPending(false);
    }
  }

  async function deleteEntry() {
    if (!entry || deleteStep !== 2 || pending) return;
    setPending(true);
    setSaveError("");
    try {
      const { error } = await getSupabaseClient().rpc("delete_waste", { p_existing: originalRecord(entry) });
      if (error) setSaveError(wasteError(error, deleteFailed));
      else onDeleted();
    } catch {
      setSaveError(deleteFailed);
    } finally {
      setPending(false);
    }
  }

  function cancelDeletion() {
    if (pending) return;
    setDeleteStep(0);
    setSaveError("");
  }

  if (entry && deleteStep) {
    const final = deleteStep === 2;
    return <Modal key={deleteStep} title={final ? "Permanently delete this waste entry?" : "Delete this waste entry?"}
      description={final ? "This will remove the entry from Supabase." : "Review the entry before continuing."} onClose={cancelDeletion}>
      <p className={styles.wasteDeleteSummary}>{entry.name} · {entry.batchId} · {formatDate(entry.date, true)}</p>
      {saveError && <p className="notice warning" role="alert">{t(saveError)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" data-modal-autofocus disabled={pending} onClick={cancelDeletion}>{t("Cancel")}</button>
        {final ? <button type="button" className={`button ${styles.wasteDeleteButton}`} disabled={pending} onClick={() => void deleteEntry()}>
          {t(pending ? "Deleting…" : "Delete permanently")}
        </button> : <button type="button" className="button primary" onClick={() => setDeleteStep(2)}>{t("Continue")}</button>}
      </div>
    </Modal>;
  }

  return <Modal title={entry ? "Edit waste entry" : "Log Waste"}
    description={entry ? "Correct the details of this waste entry." : "Record discarded stock in Supabase."}
    onClose={() => { if (!pending) onClose(); }}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); void save(); }} onChange={() => setSaveError("")}>
      <Field label="Waste date"><input type="date" max={entry && entry.date > today ? entry.date : today} value={date} disabled={pending} required onChange={event => {
        setDate(event.target.value);
        if (!entry) {
          setSkuId("");
          setBatchId("");
          setQuantityInput("");
        }
      }} /></Field>
      {date && !dateValid && <p className="notice warning" role="status">{t("Choose a waste date on or before today.")}</p>}
      {dateValid && (!options ? <p className="notice" role="status">{t("Loading SKUs for this date…")}</p>
        : options.failed ? <p className="notice warning" role="alert">{t("Could not load SKUs for this date.")}</p>
        : !options.items.length ? <p className="notice" role="status">{t("No stock snapshot is available for this date.")}</p> : null)}
      <Field label="Ingredient"><Select aria-label={t("Ingredient")} value={skuId} disabled={pending || !options?.items.length} required onChange={event => {
        const selected = options?.items.find(row => row.id === event.target.value);
        setSkuId(event.target.value);
        setBatchId(selected?.fifoBatchId ?? "");
        setQuantityInput("");
      }}>
        <option value="">{t("Select an ingredient")}</option>
        {originalIngredient && !item && <option value={skuId}>{originalIngredient.name} · {skuId}</option>}
        {options?.items.map(row => <option key={row.id} value={row.id}>{row.name} · {row.id}</option>)}
      </Select></Field>
      <Field label="Batch ID" hint={!entry && item?.fifoBatchId ? "Use the batch you discarded. The oldest batch is prefilled." : undefined}>
        <input value={batchId} onChange={event => setBatchId(event.target.value)} disabled={pending || !item} required />
      </Field>
      <div className="field-grid">
        <Field label={unit ? t("Quantity ({1})", t(unit)) : "Quantity"}>
          <input type="number" min={sameQuantity ? undefined : wholeUnits ? 1 : 0} step={wholeUnits && !sameQuantity ? 1 : "any"} value={quantityInput}
            onChange={event => setQuantityInput(event.target.value)} disabled={pending || !item} required />
        </Field>
        <Field label="Reason"><Select aria-label={t("Reason")} value={reason} disabled={pending} required onChange={event => setReason(event.target.value)}>
          <option value="">{t("Choose a waste reason.")}</option>
          {entry?.reason && !reasons.some(value => value === entry.reason) && <option value={entry.reason}>{t(entry.reason)}</option>}
          {reasons.map(value => <option key={value} value={value}>{t(value)}</option>)}
        </Select></Field>
      </div>
      <p className="notice">{t("Loss is calculated from the batch purchase cost.")}</p>
      {saveError && <p className="notice warning" role="alert">{t(saveError)}</p>}
      <div className="dialog-actions">
        {entry && <button type="button" className="button" disabled={pending} onClick={() => { setSaveError(""); setDeleteStep(1); }}>
          {t("Delete entry")}
        </button>}
        <button type="button" className="button" disabled={pending} onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={!valid || pending}>{t(pending ? "Saving…" : entry ? "Save changes" : "Save waste log")}</button>
      </div>
    </form>
  </Modal>;
}
