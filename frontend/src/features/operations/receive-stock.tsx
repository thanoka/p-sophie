"use client";

import { useRef, useState } from "react";
import { useDemo } from "@/components/demo-provider";
import { Field, Modal, Select } from "@/components/ui";
import { addDays, incomingSpace, localDate, number, storageUsed, type Batch } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { validReceipt } from "../../../../backend/modules/operations/inventory";

export function ReceiveStock({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const [ingredientId, setIngredientId] = useState(state.ingredients[0]?.id ?? "");
  const [quantity, setQuantity] = useState("");
  const [receivedOn, setReceivedOn] = useState(localDate);
  const [expiry, setExpiry] = useState(() => addDays(localDate(), 5));
  const submitted = useRef(false);
  const ingredient = state.ingredients.find(item => item.id === ingredientId);
  const zone = ingredient?.zone as keyof typeof state.assumptions.capacities | undefined;
  const today = localDate();
  const units = Number(quantity);
  const step = ingredient?.unit === "each" ? 1 : 0.01;
  const draft = { id: "", ingredientId, quantity: units, receivedQuantity: units, receivedOn, expiry };
  const valid = !!ingredient && !!zone && validReceipt(draft, today, Infinity, step);
  const capacity = zone ? state.assumptions.capacities[zone] : 0;
  const space = ingredient && zone
    ? storageUsed(zone, state.ingredients, state.batches) + incomingSpace(zone, state.ingredients, state.orders) + units * ingredient.area
    : 0;
  const fits = space <= capacity + 1e-8;

  return <Modal title={t("Receive stock into a new lot")} onClose={onClose}>
    <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      if (!valid || !ingredient || !zone || !fits || submitted.current) return;
      submitted.current = true;
      const batch: Batch = { ...draft, id: `RC-${crypto.randomUUID()}` };
      update(previous => {
        const reserved = storageUsed(zone, previous.ingredients, previous.batches) + incomingSpace(zone, previous.ingredients, previous.orders);
        return reserved + units * ingredient.area <= previous.assumptions.capacities[zone] + 1e-8
          ? { ...previous, batches: [...previous.batches, batch] } : previous;
      });
      notify("Stock received into a new lot.");
      onClose();
    }}>
      <Field label="Ingredient"><Select value={ingredientId} onChange={event => setIngredientId(event.target.value)} required>
        {state.ingredients.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select></Field>
      <Field label={t("Quantity ({1})", t(ingredient?.unit ?? ""))}>
        <input type="number" value={quantity} min={step} step={step} required onChange={event => setQuantity(event.target.value)} />
      </Field>
      <div className="field-grid">
        <Field label="Received on"><input type="date" value={receivedOn} max={today} required onChange={event => setReceivedOn(event.target.value)} /></Field>
        <Field label="Batch use-by date"><input type="date" value={expiry} min={receivedOn} required onChange={event => setExpiry(event.target.value)} /></Field>
      </div>
      {zone && <p className={fits ? "notice" : "notice warning"}>
        {t(zone)} {t("storage after this action:")} <strong>{number(space, 2)} / {number(capacity, 2)} {t("m²")}</strong>
      </p>}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={!valid || !fits}>{t("Receive batch")}</button>
      </div>
    </form>
  </Modal>;
}
