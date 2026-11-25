"use client";

import { useEffect, useState } from "react";
import { Field, Modal, Select, TableScroll } from "@/components/ui";
import { number, zones } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { loadStockSkuOptions, stockBaseUnits, stockIsCountedByPiece, type StockItem, type StockSkuOption } from "./data";
import styles from "./daily-stock.module.css";

function validQuantity(value: string, unit: string) {
  const quantity = Number(value);
  return !!value.trim() && Number.isFinite(quantity) && quantity >= 0 &&
    (!stockIsCountedByPiece(unit) || Number.isInteger(quantity));
}

function stockWriteError(error: { code: string; message: string }, fallback: string) {
  return ["22023", "42501", "23505", "P0002"].includes(error.code) ? error.message : fallback;
}

type StockDialogProps = { date: string; onClose: () => void; onSaved: () => void };

export function ConfirmStockDialog({ date, item, onClose, onSaved }: StockDialogProps & { item: StockItem }) {
  const { formatDate, t } = useLanguage();
  const [counted, setCounted] = useState(item.closing >= 0 ? String(item.closing) : "");
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const valid = validQuantity(counted, item.unit);
  const quantity = Number(counted);
  const difference = quantity - item.closing;
  const fallback = "Could not confirm closing stock. Refresh and try again.";

  async function confirm() {
    if (!valid || !checked || pending) return;
    setPending(true);
    setError("");
    try {
      const result = await getSupabaseClient().rpc("confirm_stock_count", {
        p_date: date, p_sku_id: item.id, p_expected: item.closing, p_counted: quantity,
      });
      if (result.error) setError(stockWriteError(result.error, fallback));
      else onSaved();
    } catch {
      setError(fallback);
    } finally {
      setPending(false);
    }
  }

  return <Modal title="Confirm closing stock" description={`${item.name} · ${item.id} · ${formatDate(date, true)}`}
    onClose={() => { if (!pending) onClose(); }}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); void confirm(); }}>
      <dl className={styles.systemQuantity}>
        <dt>{t("System closing stock")}</dt>
        <dd>{number(item.closing, 6)} {t(item.unit)}</dd>
      </dl>
      <Field label={t("Physical count ({1})", t(item.unit))}>
        <input type="number" data-modal-autofocus min={0} step={stockIsCountedByPiece(item.unit) ? 1 : "any"}
          value={counted} disabled={pending} required onChange={event => {
            setCounted(event.target.value);
            setChecked(false);
            setError("");
          }} />
      </Field>
      {valid && <p className={difference ? "notice warning" : "notice"} role="status">
        {difference ? t("Closing stock will change by {1} {2}.", number(difference, 6), t(item.unit)) : t("The physical count matches the system.")}
      </p>}
      <label className={styles.acknowledgement}>
        <input type="checkbox" checked={checked} disabled={pending} onChange={event => setChecked(event.target.checked)} />
        {t("I checked the physical stock.")}
      </label>
      {error && <p className="notice warning" role="alert">{t(error)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" disabled={pending} onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={!valid || !checked || pending}>
          {t(pending ? "Saving…" : "Confirm closing stock")}
        </button>
      </div>
    </form>
  </Modal>;
}

export function UnconfirmStockDialog({ date, item, confirmedAt, onClose, onSaved }: StockDialogProps & {
  item: StockItem; confirmedAt: string;
}) {
  const { formatDate, t } = useLanguage();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const fallback = "Could not unconfirm closing stock. Refresh and try again.";

  async function unconfirm() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { error } = await getSupabaseClient().rpc("unconfirm_stock_count", {
        p_date: date, p_sku_id: item.id, p_confirmed_at: confirmedAt,
      });
      if (error) setError(error.code === "PGRST202" ? "Run the latest daily stock SQL before using Unconfirm." : stockWriteError(error, fallback));
      else onSaved();
    } catch {
      setError(fallback);
    } finally {
      setPending(false);
    }
  }

  return <Modal title="Unconfirm closing stock?" description={`${item.name} · ${item.id} · ${formatDate(date, true)}`}
    onClose={() => { if (!pending) onClose(); }}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); void unconfirm(); }}>
      <p>{t("Reopen this count for review using the saved quantity of {1} {2}.", number(item.closing, 6), t(item.unit))}</p>
      {error && <p className="notice warning" role="alert">{t(error)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" data-modal-autofocus disabled={pending} onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={pending}>{t(pending ? "Saving…" : "Unconfirm")}</button>
      </div>
    </form>
  </Modal>;
}

export function ConfirmAllStockDialog({ date, items, onClose, onSaved }: StockDialogProps & { items: StockItem[] }) {
  const { formatDate, t } = useLanguage();
  const [draft, setDraft] = useState(() => Object.fromEntries(items.map(item => [item.id, item.closing >= 0 ? String(item.closing) : ""])));
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const valid = items.length > 0 && items.every(item => validQuantity(draft[item.id], item.unit));
  const fallback = "Could not confirm all closing counts. Refresh and try again.";

  async function confirm() {
    if (!valid || !checked || pending) return;
    setPending(true);
    setError("");
    try {
      const { error } = await getSupabaseClient().rpc("confirm_all_stock_counts", {
        p_date: date,
        p_counts: items.map(item => ({ sku_id: item.id, expected: item.closing, counted: Number(draft[item.id]) })),
      });
      if (error) setError(error.code === "PGRST202" ? "Run the latest daily stock SQL before using Confirm all." : stockWriteError(error, fallback));
      else onSaved();
    } catch {
      setError(fallback);
    } finally {
      setPending(false);
    }
  }

  return <Modal title="Confirm all closing stock" description={t("Stock date · {1}", formatDate(date, true))}
    onClose={() => { if (!pending) onClose(); }}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); void confirm(); }}>
      <p className="form-hint">{t("Compare the remaining SKUs with your physical counts and correct any differences.")}</p>
      <TableScroll label={t("Review closing counts")} className={styles.bulkReview}>
        <table className={styles.table}>
          <thead><tr><th>{t("Ingredient")}</th><th className="numeric">{t("System closing stock")}</th><th>{t("Physical count")}</th></tr></thead>
          <tbody>{items.map(item => <tr key={item.id}>
            <th scope="row"><span className="stacked-data"><strong>{item.name}</strong><small>{item.id} · {t(item.unit)}</small></span></th>
            <td className="numeric">{number(item.closing, 6)}</td>
            <td><input type="number" min={0} step={stockIsCountedByPiece(item.unit) ? 1 : "any"} required
              className={styles.bulkQuantity} aria-label={t("Physical count for {1}", item.id)}
              value={draft[item.id]} disabled={pending} onChange={event => {
                const value = event.target.value;
                setDraft(previous => ({ ...previous, [item.id]: value }));
                setChecked(false);
                setError("");
              }} /></td>
          </tr>)}</tbody>
        </table>
      </TableScroll>
      <label className={styles.acknowledgement}>
        <input type="checkbox" checked={checked} disabled={pending} onChange={event => setChecked(event.target.checked)} />
        {t("I checked all physical counts.")}
      </label>
      {error && <p className="notice warning" role="alert">{t(error)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" disabled={pending} onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={!valid || !checked || pending}>{t(pending ? "Saving…" : "Confirm all")}</button>
      </div>
    </form>
  </Modal>;
}

export function AddStockSkuDialog({ date, items, onClose, onSaved }: StockDialogProps & { items: StockItem[] }) {
  const { formatDate, t } = useLanguage();
  const [source, setSource] = useState("catalog");
  const [catalog, setCatalog] = useState<StockSkuOption[] | "failed">();
  const [existingId, setExistingId] = useState("");
  const [newId, setNewId] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [zone, setZone] = useState("");
  const [opening, setOpening] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    loadStockSkuOptions(getSupabaseClient(), controller.signal)
      .then(data => { if (!controller.signal.aborted) setCatalog(data); })
      .catch(() => { if (!controller.signal.aborted) setCatalog("failed"); });
    return () => controller.abort();
  }, []);

  const stockedIds = new Set(items.map(item => item.id));
  const options = Array.isArray(catalog) ? catalog.filter(item => !stockedIds.has(item.SKU_ID)) : [];
  const selected = options.find(item => item.SKU_ID === existingId);
  const creating = source === "new";
  const baseUnit = creating ? unit : selected?.Base_Unit ?? "";
  const valid = (creating ? /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(newId.trim()) && !!name.trim() && !!unit && !!zone : !!selected)
    && validQuantity(opening, baseUnit);
  const fallback = "Could not add this SKU. Refresh and try again.";

  async function add() {
    if (!valid || pending) return;
    setPending(true);
    setError("");
    try {
      const result = await getSupabaseClient().rpc("add_daily_stock_sku", {
        p_date: date, p_sku_id: creating ? newId.trim() : existingId, p_opening: Number(opening),
        p_name: creating ? name.trim() : null, p_unit: creating ? unit : null, p_zone: creating ? zone : null,
      });
      if (result.error) setError(stockWriteError(result.error, fallback));
      else onSaved();
    } catch {
      setError(fallback);
    } finally {
      setPending(false);
    }
  }

  return <Modal title="Add SKU to stock" description={t("Stock date · {1}", formatDate(date, true))}
    onClose={() => { if (!pending) onClose(); }}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); void add(); }} onChange={() => setError("")}>
      <Field label="SKU source"><Select aria-label={t("SKU source")} value={source} disabled={pending} onChange={event => {
        setSource(event.target.value);
        setOpening("");
      }}>
        <option value="catalog">{t("Existing catalog SKU")}</option>
        <option value="new">{t("New SKU")}</option>
      </Select></Field>
      {creating ? <>
        <Field label="SKU ID" hint="Use letters, numbers, dashes, dots, or underscores."><input value={newId} required maxLength={64}
          disabled={pending} onChange={event => setNewId(event.target.value)} /></Field>
        <Field label="Ingredient name"><input value={name} required maxLength={100} disabled={pending} onChange={event => setName(event.target.value)} /></Field>
        <div className="field-grid">
          <Field label="Base unit"><Select aria-label={t("Base unit")} value={unit} disabled={pending} required onChange={event => setUnit(event.target.value)}>
            <option value="">{t("Choose a base unit")}</option>
            {stockBaseUnits.map(value => <option key={value} value={value}>{t(value)}</option>)}
          </Select></Field>
          <Field label="Storage zone"><Select aria-label={t("Storage zone")} value={zone} disabled={pending} required onChange={event => setZone(event.target.value)}>
            <option value="">{t("Choose a storage zone")}</option>
            {zones.map(value => <option key={value} value={value}>{t(value)}</option>)}
          </Select></Field>
        </div>
      </> : <>
        <Field label="Ingredient"><Select aria-label={t("Ingredient")} value={existingId}
          disabled={pending || !options.length} required onChange={event => setExistingId(event.target.value)}>
          <option value="">{t("Select an ingredient")}</option>
          {options.map(item => <option key={item.SKU_ID} value={item.SKU_ID}>{item.SKU_Name} · {item.SKU_ID}</option>)}
        </Select></Field>
        {!catalog && <p role="status" className="form-hint">{t("Loading SKU catalog…")}</p>}
        {catalog === "failed" && <p role="alert" className="notice warning">{t("Could not load the SKU catalog.")}</p>}
        {Array.isArray(catalog) && !options.length && <p className="form-hint">{t("Every catalog SKU is already listed for this date.")}</p>}
      </>}
      <Field label={baseUnit ? t("Starting quantity ({1})", t(baseUnit)) : "Starting quantity"}>
        <input type="number" value={opening} required min={0} step={stockIsCountedByPiece(baseUnit) ? 1 : "any"}
          disabled={pending || !baseUnit} onChange={event => setOpening(event.target.value)} />
      </Field>
      {error && <p className="notice warning" role="alert">{t(error)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" disabled={pending} onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={pending || !valid}>{t(pending ? "Saving…" : "Add SKU to stock")}</button>
      </div>
    </form>
  </Modal>;
}
