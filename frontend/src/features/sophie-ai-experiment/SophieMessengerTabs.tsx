"use client";
import { useRef } from "react";
import { ChartNoAxesCombined, MessagesSquare } from "lucide-react";
import { navigateMessengerTab, type MessengerTab } from "./sophieMessengerController";
import type { AdviceLocale } from "./adviceMessengerAdapter";

export function SophieMessengerTabs({ tab, locale, onChange, className }: { tab: MessengerTab; locale: AdviceLocale; onChange: (tab: MessengerTab) => void; className?: string }) {
  const refs = useRef<Partial<Record<MessengerTab, HTMLButtonElement | null>>>({});
  return <div className={className} role="tablist" aria-label={locale === "th" ? "โหมด Sophie AI" : "Sophie AI mode"} aria-orientation="horizontal">
    {(["forecast", "assistant"] as const).map(value => <button type="button" key={value} id={`sophie-tab-${value}`} role="tab" aria-selected={tab === value} aria-controls={`sophie-panel-${value}`} tabIndex={tab === value ? 0 : -1} ref={element => { refs.current[value] = element; }} onClick={() => onChange(value)} onKeyDown={event => navigateMessengerTab(event, value, onChange, next => refs.current[next]?.focus())}>
      {value === "forecast" ? <ChartNoAxesCombined size={17} aria-hidden="true" /> : <MessagesSquare size={17} aria-hidden="true" />}
      <span>{value === "forecast" ? locale === "th" ? "พยากรณ์" : "Forecast" : locale === "th" ? "ผู้ช่วยถามตอบ" : "Ask Sophie"}</span>
    </button>)}
  </div>;
}
