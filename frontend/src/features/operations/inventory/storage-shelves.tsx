"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLanguage } from "@/lib/language";
import styles from "./storage-room.module.css";

function shelfColumns(width: number) {
  if (width < 380) return 2;
  if (width < 600) return 3;
  return 4;
}

export function StorageShelves<T>({ entries, label, entryKey, renderEntry, onScroll }: {
  entries: T[];
  label: string;
  entryKey: (entry: T) => string;
  renderEntry: (entry: T) => ReactNode;
  onScroll: () => void;
}) {
  const { t } = useLanguage();
  const shelves = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(4);

  useEffect(() => {
    const element = shelves.current;
    if (!element) return;
    const measure = () => setColumns(shelfColumns(element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rows = Math.max(2, Math.ceil(entries.length / columns));
  const layout = { "--shelf-columns": columns } as CSSProperties;

  return <div ref={shelves} className={styles.shelves} role="region" tabIndex={0} aria-label={label} onScroll={onScroll}>
    <div className={styles.rackFrame} style={layout}>
      {Array.from({ length: rows }, (_, row) => <ul key={row} className={styles.shelf} aria-label={t("Shelf {1}", row + 1)}>
        {Array.from({ length: columns }, (_, column) => {
          const entry = entries[row * columns + column];
          return entry === undefined
            ? <li key={column} className={styles.slot} aria-hidden="true" />
            : <li key={entryKey(entry)} className={styles.slot}>{renderEntry(entry)}</li>;
        })}
      </ul>)}
    </div>
  </div>;
}
