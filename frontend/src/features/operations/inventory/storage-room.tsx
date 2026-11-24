"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, ChevronLeft, ChevronRight, Download, Refrigerator, Snowflake, Warehouse } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { daysBetween, downloadCsv, number, type Zone } from "@/lib/demo";
import type { StockItem, StockSnapshot } from "./data";
import styles from "./storage-room.module.css";
import { useLanguage } from "@/lib/language";

const rooms = [
  { zone: "Dry", name: "Dry storage", fixture: "Dry goods rack", icon: Warehouse },
  { zone: "Chilled", name: "Chiller", fixture: "Chilled cabinet", icon: Refrigerator },
  { zone: "Frozen", name: "Freezer", fixture: "Freezer cabinet", icon: Snowflake },
] as const;
const boxesPerShelf = 4;

type BoxTooltip = { entry: StockItem; left: number; top: number; above: boolean; source: "pointer" | "focus" };

export function StorageRoom({ snapshot, zone, onZone, onOpenItem }: {
  snapshot: StockSnapshot; zone: Zone; onZone: (zone: Zone) => void; onOpenItem: (entry: StockItem) => void;
}) {
  const { t } = useLanguage();
  const { notify } = useDemo();
  const roomIndex = rooms.findIndex(room => room.zone === zone);
  const room = rooms[roomIndex];
  const Icon = room.icon;
  const [tooltip, setTooltip] = useState<BoxTooltip | null>(null);
  const tooltipId = useId();
  const closeTimer = useRef<number>(undefined);
  const stock = snapshot.items.filter(item => item.zone === zone && item.closing > 0)
    .sort((a, b) => (a.fifoExpiry ?? "9999").localeCompare(b.fifoExpiry ?? "9999") || a.name.localeCompare(b.name));
  const rows = Math.max(4, Math.ceil(stock.length / boxesPerShelf));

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

  function showTooltip(entry: StockItem, trigger: HTMLButtonElement, source: BoxTooltip["source"]) {
    keepTooltipOpen();
    const rect = trigger.getBoundingClientRect();
    const half = Math.min(125, (window.innerWidth - 24) / 2);
    const left = Math.max(half + 12, Math.min(window.innerWidth - half - 12, rect.left + rect.width / 2));
    const above = rect.top >= 185;
    setTooltip(current => source === "pointer" && current?.source === "focus" && current.entry.id === entry.id
      ? current : { entry, left, top: above ? rect.top - 9 : rect.bottom + 9, above, source });
  }

  function exportRoom() {
    downloadCsv(`stocksophie-${zone.toLowerCase()}-storage-${snapshot.date}.csv`, [
      ["Date", "Zone", "SKU", "Ingredient", "Closing stock", "Unit", "FIFO batch", "FIFO expiry"],
      ...stock.map(item => [snapshot.date, zone, item.id, item.name, item.closing, item.unit, item.fifoBatchId ?? "", item.fifoExpiry ?? ""]),
    ]);
    notify(t("{1} inventory downloaded.", t(room.name)));
  }

  return <div id="storage-room" className={styles.room}>
    <div className={styles.toolbar}>
      <div className={`segmented ${styles.rooms}`} role="group" aria-label={t("Storage rooms")}>
        {rooms.map(({ zone: value, name, icon: RoomIcon }) => <button key={value} type="button" aria-pressed={value === zone} onClick={() => changeZone(value)}><RoomIcon size={17} aria-hidden="true" />{t(name)}</button>)}
      </div>
      <button type="button" className="icon-button outline" aria-label={t("Download storage room CSV")} title={t("Download storage room CSV")} onClick={exportRoom} disabled={!stock.length}><Download size={17} /></button>
    </div>
    <div className={styles.stage} data-zone={zone}>
      <button type="button" className={`icon-button ${styles.roomArrow}`} aria-label={t("Previous storage zone")}
        onClick={() => changeZone(rooms[(roomIndex + rooms.length - 1) % rooms.length].zone)}><ChevronLeft size={26} aria-hidden="true" /></button>
      <div className={styles.cabinet}>
        <div className={styles.cabinetHeader}><Icon size={17} aria-hidden="true" /><h2>{t(room.fixture)}</h2><span>{t("{1} SKUs with stock", stock.length)}</span></div>
        <div key={zone} className={styles.shelves} role="region" tabIndex={0} aria-label={t("{1} shelves", t(room.fixture))} onScroll={() => setTooltip(null)}>
          <div className={styles.rackFrame}>
            {Array.from({ length: rows }, (_, row) => <ul key={row} className={styles.shelf} aria-label={t("Shelf {1}", row + 1)}>
              {Array.from({ length: boxesPerShelf }, (_, column) => {
                const entry = stock[row * boxesPerShelf + column];
                if (!entry) return <li key={column} className={styles.slot} aria-label={t("Empty box slot")} />;
                return <li key={entry.id} className={styles.slot}>
                  <button type="button" className={styles.box}
                    aria-describedby={tooltip?.entry.id === entry.id ? tooltipId : undefined}
                    onClick={() => { setTooltip(null); onOpenItem(entry); }}
                    onPointerEnter={event => {
                      if (event.pointerType !== "touch") showTooltip(entry, event.currentTarget, "pointer");
                    }}
                    onPointerLeave={closePointerTooltip}
                    onFocus={event => {
                      if (event.currentTarget.matches(":focus-visible")) showTooltip(entry, event.currentTarget, "focus");
                    }}
                    onBlur={() => setTooltip(current => current?.source === "focus" ? null : current)}
                    aria-label={t("{1}, {2} {3} in stock", entry.name, number(entry.closing, 6), t(entry.unit))}>
                    <span className={styles.boxLabel} aria-hidden="true">{entry.name}</span>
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
    {tooltip && createPortal(<StockTooltip id={tooltipId} date={snapshot.date} tooltip={tooltip}
      onEnter={keepTooltipOpen} onLeave={closePointerTooltip} />, document.body)}
  </div>;
}

function StockTooltip({ id, date, tooltip, onEnter, onLeave }: { id: string; date: string; tooltip: BoxTooltip; onEnter: () => void; onLeave: () => void }) {
  const { formatDate, t } = useLanguage();
  const { entry, left, top, above } = tooltip;
  const expiresOn = entry.fifoExpiry;
  return <div className={styles.tooltip} role="tooltip" id={id} data-above={above} style={{ left, top }}
    onPointerEnter={onEnter} onPointerLeave={onLeave}>
    <div className={styles.tooltipHeading}>
      <strong>{entry.name}</strong>
    </div>
    <dl>
      <div><dt>SKU</dt><dd>{entry.id}</dd></div>
      <div><dt>{t("Closing stock")}</dt><dd>{number(entry.closing, 6)} {t(entry.unit)}</dd></div>
      {entry.fifoBatchId && <div><dt>{t("Oldest batch")}</dt><dd>{entry.fifoBatchId}</dd></div>}
      {expiresOn && <div><dt>{t("Oldest batch expiry")}</dt><dd>{daysBetween(date, expiresOn) < 0 ? t("Expired") + " · " : ""}{formatDate(expiresOn, true)}</dd></div>}
    </dl>
  </div>;
}
