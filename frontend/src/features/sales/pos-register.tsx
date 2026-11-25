"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";
import { Empty, Field, Panel, Select } from "@/components/ui";
import { money, number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { readInvoiceQuote, readPosOffers, reserveInvoiceKey, useSales } from "./sales-provider";
import { saleChannels, type InvoiceDraft, type InvoiceQuote, type PosOffer, type SaleChannel } from "./pos-invoice-model";
import styles from "./point-of-sale.module.css";

type DraftLine = { menuId: string; quantity: string };
type RequestResult<T> = { key: string; data?: T; error?: string };

const maxQuantity = 999999;
const maxMenuItems = 50;
const isQuantityValid = (value: number) => Number.isInteger(value) && value >= 1 && value <= maxQuantity;

export function PosRegister({ onSaved }: { onSaved: () => void }) {
  const { t } = useLanguage();
  const { state, bangkokTime, checkoutInvoice, notify, pending } = useSales();
  const [menuLines, setMenuLines] = useState<DraftLine[]>([]);
  const [sets, setSets] = useState("1");
  const [channel, setChannel] = useState<SaleChannel>("Dine-in");
  const [promotionId, setPromotionId] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [invoiceId, setInvoiceId] = useState(() => crypto.randomUUID());
  const [reservation, setReservation] = useState<RequestResult<string>>();
  const [reservationAttempt, setReservationAttempt] = useState(0);
  const [offers, setOffers] = useState<RequestResult<PosOffer[]>>();
  const [summary, setSummary] = useState<RequestResult<InvoiceQuote>>();
  const [message, setMessage] = useState("");
  const saving = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);

  const currentOffers = offers?.key === channel ? offers : undefined;
  const availableOffers = currentOffers?.data ?? [];
  const offer = availableOffers.find(item => item.id === promotionId);
  const isSet = Boolean(offer?.items.length);
  const promotionGroups = [
    { label: "Set promotions", empty: "No set promotions available", offers: availableOffers.filter(item => item.items.length > 0) },
    { label: "Whole-bill discounts", empty: "No whole-bill discounts available", offers: availableOffers.filter(item => item.items.length === 0) },
  ];
  const presetCount = isSet ? Number(sets) : 1;
  const presetLines = (offer?.items ?? []).map(item => ({ menuId: item.menuId, quantity: item.quantity * presetCount }));
  const menuItems = menuLines.map(line => ({ menuId: line.menuId, quantity: Number(line.quantity) }));
  const hasItems = menuItems.length > 0 || presetLines.length > 0;
  const currentReservation = reservation?.key === invoiceId ? reservation : undefined;
  const receiptKey = currentReservation?.data;
  const reservationError = hasItems ? currentReservation?.error : undefined;
  const valid = hasItems && isQuantityValid(presetCount)
    && [...menuItems, ...presetLines].every(item => isQuantityValid(item.quantity));
  const request = valid && (!promotionId || offer)
    ? JSON.stringify({ items: menuItems, channel, promotionId: promotionId || null, presetCount } satisfies InvoiceDraft)
    : "";
  const current = summary?.key === request ? summary : undefined;
  const quote = current?.data;
  const prices = new Map(quote?.items.map(line => [`${line.source}:${line.menuId}`, line]));
  const catalog = new Map(state.menu.map(item => [item.id, item]));
  const quantities = new Map(menuItems.map(item => [item.menuId, item.quantity]));
  const today = bangkokTime.slice(0, 10);
  const sellable = state.menu.filter(item => item.status?.toLowerCase() !== "discontinued" && item.storedPrice != null &&
    (!item.availableFrom || item.availableFrom <= today) && (!item.availableThrough || item.availableThrough >= today));
  const categories = [...new Set(sellable.map(item => item.category).filter(Boolean))];
  const activeCategory = categories.includes(category) ? category : "";
  const searchText = search.trim().toLowerCase();
  const matches = sellable.filter(item => (!activeCategory || item.category === activeCategory) &&
    item.name.toLowerCase().includes(searchText));

  useEffect(() => {
    const controller = new AbortController();
    void readPosOffers(channel, controller.signal).then(data => {
      if (!controller.signal.aborted) setOffers({ key: channel, data });
    }, (error: unknown) => {
      if (!controller.signal.aborted) {
        setOffers({ key: channel, error: error instanceof Error ? error.message : "Could not load promotions." });
      }
    });
    return () => controller.abort();
  }, [channel, bangkokTime]);

  useEffect(() => {
    if (!hasItems || receiptKey) return;
    const controller = new AbortController();
    void reserveInvoiceKey(invoiceId, controller.signal).then(data => {
      if (!controller.signal.aborted) setReservation({ key: invoiceId, data });
    }, (error: unknown) => {
      if (!controller.signal.aborted) {
        setReservation({ key: invoiceId, error: error instanceof Error ? error.message : "Could not reserve a bill number." });
      }
    });
    return () => controller.abort();
  }, [hasItems, invoiceId, receiptKey, reservationAttempt]);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void readInvoiceQuote(JSON.parse(request) as InvoiceDraft, controller.signal).then(data => {
        if (!controller.signal.aborted) setSummary({ key: request, data });
      }, (error: unknown) => {
        if (!controller.signal.aborted) {
          setSummary({ key: request, error: error instanceof Error ? error.message : "Could not load the sale price." });
        }
      });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  function addMenu(menuId: string) {
    setMenuLines(previous => {
      const line = previous.find(item => item.menuId === menuId);
      if (line) {
        const quantity = 1 + Number(line.quantity);
        return isQuantityValid(quantity)
          ? previous.map(item => item.menuId === menuId ? { ...item, quantity: String(quantity) } : item)
          : previous;
      }
      return previous.length < maxMenuItems ? [...previous, { menuId, quantity: "1" }] : previous;
    });
    setMessage("");
  }

  function updateQuantity(menuId: string, quantity: string) {
    setMenuLines(previous => previous.map(item => item.menuId === menuId ? { ...item, quantity } : item));
    setMessage("");
  }

  function removeMenu(menuId: string) {
    setMenuLines(previous => previous.filter(item => item.menuId !== menuId));
    setMessage("");
  }

  function stockError(error: string) {
    const match = /^Insufficient usable stock for ingredient (.+?) in sale .+\.$/.exec(error);
    if (!match) return error;
    const sku = match[1];
    const ingredient = state.ingredients.find(item => item.id === sku)?.name ?? sku;
    const affected = [...new Set(quote?.items.flatMap(line => {
      const menu = catalog.get(line.menuId);
      return menu?.recipe.some(item => item.ingredientId === sku) ? [menu.name] : [];
    }))];
    return affected.length
      ? t("{1} is low for {2}. Adjust the bill and try again.", ingredient, affected.join(", "))
      : t("{1} is low. Adjust the bill and try again.", ingredient);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || pending || !receiptKey || !request || !quote || quote.issue) return;
    saving.current = true;
    setMessage("");
    try {
      const result = await checkoutInvoice(invoiceId, JSON.parse(request) as InvoiceDraft, quote);
      if (result.status === "quote_changed") {
        setSummary({ key: request, data: result.quote });
        setMessage("Price or promotion changed. Review the new total before saving.");
        return;
      }
      notify(t("Bill {1} saved.", result.invoiceKey));
      setInvoiceId(crypto.randomUUID());
      setMenuLines([]);
      setPromotionId("");
      setSets("1");
      setChannel("Dine-in");
      setSearch("");
      setCategory("");
      setSummary(undefined);
      onSaved();
      searchInput.current?.focus({ preventScroll: true });
    } catch (error) {
      setMessage(error instanceof Error ? stockError(error.message) : "The sale line could not be saved.");
    } finally {
      saving.current = false;
    }
  }

  function describeOffer(item: PosOffer) {
    const value = item.percent === null ? money(item.fixedAmount ?? 0) : `${number(item.percent, 2)}%`;
    return t("{1} off", value);
  }

  const error = reservationError || message || current?.error || currentOffers?.error;
  let issue = "";
  if (quote?.issue === "minimum") {
    issue = t("Add items to reach the promotion’s minimum of {1}.", money(quote.promotion?.minimum ?? 0));
  } else if (quote?.issue === "unavailable" || (promotionId && currentOffers?.data && !offer)) {
    issue = t("This promotion is no longer available for this channel or time.");
  } else if (quote?.issue) {
    issue = t("This bill no longer matches the promotion. Select the promotion again.");
  } else if (hasItems && !valid) {
    issue = t("Enter a valid quantity for each item or set.");
  }

  return <form className={styles.register} onSubmit={save} aria-label={t("New sale bill")} onKeyDown={event => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
  }}>
    <Panel title="Menu" className={styles.menuPanel}>
      <div className={styles.menuTools}>
        <div className="search-field">
          <Search size={17} aria-hidden="true" />
          <input ref={searchInput} type="search" aria-label={t("Search menu")} placeholder={t("Search menu")}
            value={search} onChange={event => setSearch(event.target.value)} />
        </div>
        <div className={styles.categoryList} role="group" aria-label={t("Category")}>
          {["", ...categories].map(value => <button key={value} type="button" className="button compact"
            aria-pressed={value === activeCategory} onClick={() => setCategory(value)}>{t(value || "All categories")}</button>)}
        </div>
      </div>
      {matches.length ? <div className={styles.menuGrid}>
        {matches.map(item => {
          const quantity = quantities.get(item.id) ?? 0;
          return <button type="button" key={item.id} className={styles.menuCard} data-selected={quantities.has(item.id)}
            aria-label={t("Add {1} to bill", item.name)}
            disabled={pending || quantity >= maxQuantity || (!quantities.has(item.id) && menuLines.length >= maxMenuItems)}
            onClick={() => addMenu(item.id)}>
            <strong>{item.name}</strong>
            <span><span>{money(item.storedPrice ?? 0)}</span>{quantity > 0 ? <b>× {quantity}</b> : <Plus size={17} aria-hidden="true" />}</span>
          </button>;
        })}
      </div> : <Empty message="No matching menu items." />}
    </Panel>

    <Panel title="Current bill" className={styles.billPanel}
      actions={<small className={styles.billStatus} aria-live="polite">
        {receiptKey ?? t(reservationError ? "Bill number unavailable" : hasItems ? "Reserving bill number…" : "Bill not saved yet")}
      </small>}>
      <div className={styles.billTop}>
        <Field label="Sales channel"><Select value={channel} disabled={pending} onChange={event => {
          setChannel(event.target.value as SaleChannel);
          setMessage("");
        }}>{saleChannels.map(option => <option key={option} value={option}>{t(option)}</option>)}</Select></Field>
        <Field label="Promotion (optional)"><Select value={promotionId} disabled={pending} onChange={event => {
          setPromotionId(event.target.value);
          setSets("1");
          setMessage("");
        }}>
          <option value="">{t("Regular sale")}</option>
          {promotionId && !offer && <option value={promotionId} disabled>{t("Unavailable promotion")}</option>}
          {currentOffers?.data && promotionGroups.map(group => <optgroup key={group.label} label={t(group.label)}>
            {group.offers.length ? group.offers.map(item => <option key={item.id} value={item.id}>
              {item.name} · {describeOffer(item)}
            </option>) : <option disabled>{t(group.empty)}</option>}
          </optgroup>)}
        </Select></Field>
        {!currentOffers && <p className="form-hint" role="status">{t("Loading promotions…")}</p>}
        {offer && <div className={styles.promotionSummary}>
          <div>
            <strong>{t(isSet ? "Preset menu set" : "Applies to the bill")}</strong>
            {isSet && <small>{t("The promotion adds its configured menu items to the bill.")}</small>}
            {offer.minimum > 0 && <small>{t("Minimum bill {1}", money(offer.minimum))}</small>}
          </div>
          {isSet && <Field label="Number of sets"><input type="number" min="1"
            max={Math.floor(maxQuantity / Math.max(...offer.items.map(line => line.quantity)))} step="1" value={sets}
            required disabled={pending} onChange={event => { setSets(event.target.value); setMessage(""); }} /></Field>}
        </div>}
      </div>

      {hasItems ? <ul className={styles.cart} aria-label={t("Items in this bill")}>
        {presetLines.map(line => {
          const price = prices.get(`promotion:${line.menuId}`);
          return <li key={`promotion:${line.menuId}`} className={styles.presetRow}>
            <span><strong>{catalog.get(line.menuId)?.name ?? line.menuId}</strong><small>{t("Promotion item")}</small></span>
            <span className={styles.presetQuantity}>× {line.quantity || "—"}</span>
            <strong className={styles.lineTotal}>{price ? money(price.net) : "—"}</strong>
          </li>;
        })}
        {menuLines.map(line => {
          const price = prices.get(`menu:${line.menuId}`);
          const name = catalog.get(line.menuId)?.name ?? line.menuId;
          const quantity = Number(line.quantity);
          return <li key={`menu:${line.menuId}`}>
            <div className={styles.lineName}>
              <strong>{name}</strong>
              {price && <small>{money(price.unitPrice)} {t("per item")}</small>}
            </div>
            <strong className={styles.lineTotal}>{price ? money(price.net) : "—"}</strong>
            <div className={styles.quantityStepper}>
              <button type="button" className="icon-button outline" aria-label={t("Decrease quantity for {1}", name)}
                disabled={pending || !isQuantityValid(quantity - 1)} onClick={() => updateQuantity(line.menuId, String(quantity - 1))}><Minus size={15} aria-hidden="true" /></button>
              <input type="number" aria-label={t("Quantity for {1}", name)} min="1" max={maxQuantity} step="1"
                value={line.quantity} required disabled={pending} onChange={event => updateQuantity(line.menuId, event.target.value)} />
              <button type="button" className="icon-button outline" aria-label={t("Increase quantity for {1}", name)}
                disabled={pending || quantity >= maxQuantity} onClick={() => addMenu(line.menuId)}><Plus size={15} aria-hidden="true" /></button>
            </div>
            <button type="button" className={`icon-button ${styles.removeLine}`} aria-label={t("Remove {1}", name)} disabled={pending}
              onClick={() => removeMenu(line.menuId)}><Trash2 size={16} aria-hidden="true" /></button>
          </li>;
        })}
      </ul> : <Empty message={offer ? "Choose menu items to use this promotion." : "Choose items or a promotion to start the bill."} />}

      <div className={styles.billFooter}>
        {request && !current && <p className="form-hint" role="status">{t("Calculating price and promotion…")}</p>}
        {issue && <p className="notice warning" role="status">{issue}</p>}
        {error && <p className="notice warning" role="alert">{t(error)}</p>}
        <dl className={styles.totals}>
          <div><dt>{t("Subtotal (USD)")}</dt><dd>{quote ? money(quote.subtotal) : "—"}</dd></div>
          <div><dt>{t("Discount")}</dt><dd>{quote ? money(quote.discount) : "—"}</dd></div>
          <div className={styles.amountDue}><dt>{t("Bill total")}</dt><dd><output>{quote ? money(quote.net) : "—"}</output></dd></div>
        </dl>
        {reservationError && <button className="button" type="button" onClick={() => {
          setReservation(undefined);
          setReservationAttempt(attempt => attempt + 1);
        }}>{t("Retry reserving bill number")}</button>}
        <button className="button primary" type="submit" disabled={!receiptKey || !quote || !request || pending || Boolean(quote.issue)}>
          {t(pending ? "Saving sale…" : "Save sale bill")}
        </button>
      </div>
    </Panel>
  </form>;
}
