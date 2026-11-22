"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, ChevronLeft, ChevronRight, Download, Refrigerator, Snowflake, Warehouse } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge } from "@/components/ui";
import { daysUntil, downloadCsv, incomingSpace, number, storageUsed, type Batch, type Ingredient, type Zone } from "@/lib/demo";
import styles from "./storage-room.module.css";
import { useLanguage } from "@/lib/language";

const rooms = [
  { zone: "Dry", name: "Dry storage", fixture: "Dry goods rack", icon: Warehouse },
  { zone: "Chilled", name: "Chiller", fixture: "Chilled cabinet", icon: Refrigerator },
  { zone: "Frozen", name: "Freezer", fixture: "Freezer cabinet", icon: Snowflake },
] as const;
const boxesPerShelf = 4;

type StoredBatch = { batch: Batch; ingredient: Ingredient };
type BoxTooltip = { entry: StoredBatch; left: number; top: number; above: boolean; source: "pointer" | "focus" };

export function StorageRoom({ zone, onZone, onOpenBatch }: {
  zone: Zone; onZone: (zone: Zone) => void; onOpenBatch: (entry: StoredBatch) => void;
}) {
  const { formatDate, t } = useLanguage();
  const { state, notify } = useDemo();
  const roomIndex = rooms.findIndex(room => room.zone === zone);
  const room = rooms[roomIndex];
  const Icon = room.icon;
  const [tooltip, setTooltip] = useState<BoxTooltip | null>(null);
  const tooltipId = useId();
  const closeTimer = useRef<number>(undefined);
  const ingredients = new Map(state.ingredients.filter(item => item.zone === zone).map(item => [item.id, item]));
  const stock = state.batches.flatMap(batch => {
    const ingredient = ingredients.get(batch.ingredientId);
    return ingredient && batch.quantity > 0 ? [{ batch, ingredient }] : [];
  }).sort((a, b) => a.batch.expiry.localeCompare(b.batch.expiry));
  const rows = Math.max(4, Math.ceil(stock.length / boxesPerShelf));
  const used = storageUsed(zone, state.ingredients, state.batches);
  const reserved = incomingSpace(zone, state.ingredients, state.orders);
  const capacity = state.assumptions.capacities[zone];
  const occupancy = (used + reserved) / capacity * 100;

  useEffect(() => {
    if (!tooltip) return;
    function close() { setTooltip(null); }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    window.addEventListener("resize", close);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [tooltip]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  function keepTooltipOpen() {
    window.clearTimeout(closeTimer.current);
  }

  function closePointerTooltip() {
    keepTooltipOpen();
    closeTimer.current = window.setTimeout(() => {
      setTooltip(current => current?.source === "pointer" ? null : current);
    }, 150);
  }

  function changeZone(value: Zone) {
    setTooltip(null);
    onZone(value);
  }

  function showTooltip(entry: StoredBatch, trigger: HTMLButtonElement, source: BoxTooltip["source"]) {
    keepTooltipOpen();
    const rect = trigger.getBoundingClientRect();
    const half = Math.min(125, (window.innerWidth - 24) / 2);
    const left = Math.max(half + 12, Math.min(window.innerWidth - half - 12, rect.left + rect.width / 2));
    const above = rect.top >= 185;
    setTooltip(current => source === "pointer" && current?.source === "focus" && current.entry.batch.id === entry.batch.id
      ? current : { entry, left, top: above ? rect.top - 9 : rect.bottom + 9, above, source });
  }

  function exportRoom() {
    downloadCsv(`stocksophie-${zone.toLowerCase()}-storage.csv`, [
      ["Zone", "Batch", "Ingredient", "Quantity", "Unit", "Expiry"],
      ...stock.map(({ batch, ingredient }) => [zone, batch.id, ingredient.name, batch.quantity, ingredient.unit, batch.expiry]),
    ]);
    notify(t("{1} inventory downloaded.", t(room.name)));
  }

  return <div id="storage-room" className={styles.room}>
    <div className={styles.toolbar}>
      <div className={`segmented ${styles.rooms}`} role="group" aria-label={t("Storage rooms")}>
        {rooms.map(({ zone: value, name, icon: RoomIcon }) => <button key={value} type="button" aria-pressed={value === zone} onClick={() => changeZone(value)}><RoomIcon size={17} aria-hidden="true" />{t(name)}</button>)}
      </div>
      <div className={styles.roomTools}>
        <div className={styles.capacity}>
          <progress max={100} value={Math.min(100, occupancy)} className={occupancy >= 85 ? "near-limit" : ""} aria-label={t("{1} used and reserved capacity", t(room.name))} />
          <small>{number(used, 2)} {t("m² used")}{reserved > 0 && t(" + {1} m² reserved", number(reserved, 2))} / {number(capacity, 2)} {t("m²")}</small>
        </div>
        <button type="button" className="icon-button outline" aria-label={t("Download storage room CSV")} title={t("Download storage room CSV")} onClick={exportRoom}><Download size={17} /></button>
      </div>
    </div>
    <div className={styles.stage} data-zone={zone}>
      <button type="button" className={`icon-button ${styles.roomArrow}`} aria-label={t("Previous storage zone")}
        onClick={() => changeZone(rooms[(roomIndex + rooms.length - 1) % rooms.length].zone)}><ChevronLeft size={26} aria-hidden="true" /></button>
      <div className={styles.cabinet}>
        <div className={styles.cabinetHeader}><Icon size={17} aria-hidden="true" /><h2>{t(room.fixture)}</h2><span>{stock.length} {t(stock.length === 1 ? "batch" : "batches")}</span></div>
        <div key={zone} className={styles.shelves} role="region" tabIndex={0} aria-label={t("{1} shelves", t(room.fixture))} onScroll={() => setTooltip(null)}>
          <div className={styles.rackFrame}>
            {Array.from({ length: rows }, (_, row) => <ul key={row} className={styles.shelf} aria-label={t("Shelf {1}", row + 1)}>
              {Array.from({ length: boxesPerShelf }, (_, column) => {
                const entry = stock[row * boxesPerShelf + column];
                if (!entry) return <li key={column} className={styles.slot} aria-label={t("Empty box slot")} />;
                const { batch, ingredient } = entry;
                const expiresIn = daysUntil(batch.expiry);
                const expiry = expiresIn < 0 ? t("Expired") : expiresIn === 0 ? t("Due today") : t("expires {1}", formatDate(batch.expiry));
                return <li key={batch.id} className={styles.slot}>
                  <button type="button" className={styles.box}
                    aria-describedby={tooltip?.entry.batch.id === batch.id ? tooltipId : undefined}
                    onClick={() => { setTooltip(null); onOpenBatch(entry); }}
                    onPointerEnter={event => {
                      if (event.pointerType !== "touch") showTooltip(entry, event.currentTarget, "pointer");
                    }}
                    onPointerLeave={closePointerTooltip}
                    onFocus={event => {
                      if (event.currentTarget.matches(":focus-visible")) showTooltip(entry, event.currentTarget, "focus");
                    }}
                    onBlur={() => setTooltip(current => current?.source === "focus" ? null : current)}
                    aria-label={t("{1}, batch {2}, {3} {4}, {5}", ingredient.name, batch.id, number(batch.quantity, 2), t(ingredient.unit), expiry)}>
                    <span className={styles.boxLabel} aria-hidden="true">{ingredient.name}</span>
                    <span className={styles.shippingMark} aria-hidden="true"><ArrowUp /><ArrowUp /></span>
                  </button>
                </li>;
              })}
            </ul>)}
          </div>
        </div>
      </div>
      <button type="button" className={`icon-button ${styles.roomArrow}`} aria-label={t("Next storage zone")}
        onClick={() => changeZone(rooms[(roomIndex + 1) % rooms.length].zone)}><ChevronRight size={26} aria-hidden="true" /></button>
    </div>
    {tooltip && createPortal(<BatchTooltip id={tooltipId} tooltip={tooltip}
      onEnter={keepTooltipOpen} onLeave={closePointerTooltip} />, document.body)}
  </div>;
}

function BatchTooltip({ id, tooltip, onEnter, onLeave }: { id: string; tooltip: BoxTooltip; onEnter: () => void; onLeave: () => void }) {
  const { formatDate, t } = useLanguage();
  const { entry: { batch, ingredient }, left, top, above } = tooltip;
  const days = daysUntil(batch.expiry);
  return <div className={styles.tooltip} role="tooltip" id={id} data-above={above} style={{ left, top }}
    onPointerEnter={onEnter} onPointerLeave={onLeave}>
    <div className={styles.tooltipHeading}>
      <strong>{ingredient.name}</strong>
      <Badge tone={days <= 0 ? "red" : days <= 2 ? "info" : "neutral"}>{days < 0 ? t("Expired") : days === 0 ? t("Due today") : t(ingredient.zone)}</Badge>
    </div>
    <dl>
      <div><dt>{t("Batch")}</dt><dd>{batch.id}</dd></div>
      <div><dt>{t("Quantity")}</dt><dd>{number(batch.quantity, 2)} {t(ingredient.unit)}</dd></div>
      <div><dt>{t("Expiry date")}</dt><dd>{formatDate(batch.expiry, true)}</dd></div>
    </dl>
    <p>{t("Open box for batch details")}</p>
  </div>;
}
