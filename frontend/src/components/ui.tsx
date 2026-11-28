"use client";

import { useEffect, useEffectEvent, useId, useRef, type ReactNode, type SelectHTMLAttributes } from "react";
import { ChevronDown, X, type LucideIcon } from "lucide-react";
import { useLanguage } from "@/lib/language";

export function PageHeading({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  const { t } = useLanguage();
  return <div className="page-heading">
    <div><h1>{t(title)}</h1><p>{t(description)}</p></div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>;
}

export function Panel({ title, description, actions, className = "", children }: {
  title: string; description?: string; actions?: ReactNode; className?: string; children: ReactNode;
}) {
  const { t } = useLanguage();
  return <section className={`panel ${className}`}>
    <div className="panel-heading">
      <div><h2>{t(title)}</h2>{description && <p>{t(description)}</p>}</div>
      {actions && <div className="panel-actions">{actions}</div>}
    </div>
    {children}
  </section>;
}

export function TableScroll({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return <div className={`table-scroll ${className}`} role="region" aria-label={label} tabIndex={0}>{children}</div>;
}

export function Metric({ label, value, icon: Icon, children }: {
  label: string; value: ReactNode; icon: LucideIcon; children?: ReactNode;
}) {
  const { t } = useLanguage();
  return <article className="metric">
    <div className="metric-label"><span>{t(label)}</span><Icon size={17} aria-hidden="true" /></div>
    <strong>{value}</strong>
    {children && <div className="metric-note">{children}</div>}
  </article>;
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "green" | "info" | "amber" | "red" }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Select({ children, icon: Icon, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { icon?: LucideIcon }) {
  return <span className={`select-wrap ${Icon ? "select-icon" : ""}`}>
    {Icon && <Icon size={15} className="select-leading" aria-hidden="true" />}
    <select {...props}>{children}</select>
    <ChevronDown size={15} className="select-chevron" aria-hidden="true" />
  </span>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const { t } = useLanguage();
  return <label className="field"><span>{t(label)}</span>{children}{hint && <small>{t(hint)}</small>}</label>;
}

export function Empty({ message }: { message: string }) {
  const { t } = useLanguage();
  return <p className="empty">{t(message)}</p>;
}

export function useRevealRow(prefix: string, reveal: () => void, enabled = true) {
  const resetFilters = useEffectEvent(reveal);
  useEffect(() => {
    if (!enabled) return;
    let frame: number;
    function scrollToRow() {
      const id = window.location.hash.slice(1);
      if (!id.startsWith(prefix)) return;
      resetFilters();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "center" }));
    }
    scrollToRow();
    window.addEventListener("hashchange", scrollToRow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", scrollToRow);
    };
  }, [enabled, prefix]);
}

export function Modal({ title, description, children, onClose }: {
  title: string; description?: string; children: ReactNode; onClose: () => void;
}) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-modal-autofocus]")?.focus();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="dialog" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-content">
      <div className="dialog-heading">
        <div><h2 id={titleId}>{t(title)}</h2>{description && <p id={descriptionId}>{t(description)}</p>}</div>
        <button type="button" className="icon-button" aria-label={t("Close dialog")} onClick={onClose}><X size={20} /></button>
      </div>
      {children}
    </div>
  </dialog>;
}
