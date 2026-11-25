"use client";

import { useRef, useState } from "react";
import { recordBatchWaste } from "../../../backend/modules/operations/waste";
import { useDemo } from "@/components/demo-provider";
import { Field, Modal, Select } from "@/components/ui";
import { isDate, localDate, money, number, round, type Waste } from "@/lib/demo";
import { useLanguage } from "@/lib/language";

export function WasteDialog({ batchId, onClose, onSaved }: { batchId?: string; onClose: () => void; onSaved?: () => void }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const batches = state.batches.filter(batch => batch.quantity > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const [id, setId] = useState(batchId ?? batches[0]?.id ?? "");
  const submitted = useRef(false);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("Expired");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(localDate);
  const today = localDate();
  const batch = batches.find(record => record.id === id);
  const ingredient = state.ingredients.find(item => item.id === batch?.ingredientId);
  if (!batch || !ingredient) return <Modal title={t("Log waste")} onClose={onClose}>
    <p className="notice">{t("There is no stock available in this lot.")}</p>
    <div className="dialog-actions"><button type="button" className="button" onClick={onClose}>{t("Done")}</button></div>
  </Modal>;
  const weight = Number(quantity);
  const step = ingredient.unit === "each" ? 1 : 0.01;
  const valid = isDate(date) && date <= today && (!batch.receivedOn || date >= batch.receivedOn) &&
    Number.isFinite(weight) && weight >= step && weight <= batch.quantity && (step !== 1 || Number.isInteger(weight));
  const cost = round(weight * ingredient.cost);
  return <Modal title={t("Log waste")} description={t("Record a loss and remove the quantity from its inventory batch.")} onClose={onClose}>
    <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      if (!valid || submitted.current) return;
      submitted.current = true;
      const record: Waste = { id: `WT-${crypto.randomUUID().slice(0, 8)}`, batchId: id, ingredientId: ingredient.id,
        quantity: weight, cost, reason, note: note.trim(), date, batchExpiry: batch.expiry, batchReceivedOn: batch.receivedOn };
      update(previous => {
        const next = recordBatchWaste(previous.batches, previous.waste, record);
        return next ? { ...previous, ...next } : previous;
      });
      notify("Waste logged and stock updated.");
      onSaved?.();
      onClose();
    }}>
      <Field label={t("Ingredient batch")}><Select value={id} onChange={event => { setId(event.target.value); setQuantity(""); }}>
        {batches.map(record => <option key={record.id} value={record.id}>{state.ingredients.find(item => item.id === record.ingredientId)?.name} · {record.id}</option>)}
      </Select></Field>
      <Field label={t("Waste date")}><input type="date" min={batch.receivedOn} max={today} value={date} onChange={event => setDate(event.target.value)} required /></Field>
      <div className="field-grid">
        <Field label={t("Quantity ({1})", t(ingredient.unit))} hint={t("{1} {2} available", number(batch.quantity, 2), t(ingredient.unit))}><input type="number" min={step} max={batch.quantity} step={step} value={quantity} onChange={event => setQuantity(event.target.value)} required /></Field>
        <Field label={t("Reason")}><Select value={reason} onChange={event => setReason(event.target.value)}>{["Expired", "Spoiled", "Damaged", "Overcooked", "Other"].map(value => <option key={value} value={value}>{t(value)}</option>)}</Select></Field>
      </div>
      <Field label={t("Note (optional)")}><textarea maxLength={240} value={note} onChange={event => setNote(event.target.value)} /></Field>
      <p className="notice">{t("Estimated loss at current ingredient cost:")} <strong>{money(valid ? cost : 0)}</strong></p>
      <div className="dialog-actions"><button type="button" className="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="button primary" disabled={!valid}>{t("Save waste log")}</button></div>
    </form>
  </Modal>;
}
