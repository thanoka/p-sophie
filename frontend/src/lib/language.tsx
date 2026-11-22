"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { dateLabel, rangeLabel } from "./demo";
import thai from "./thai.json";
import { interpolate, type Translate, type TranslationMessage } from "./translation";

type Language = "en" | "th";
export type { Translate } from "./translation";
const dictionary: Readonly<Record<string, string>> = thai;
// Stored validation messages keep their original values; translate them at render time.
const messageTemplates = Object.entries(dictionary).filter(([key]) => /\{\d+\}/.test(key)).map(([key, value]) => {
  const slots: number[] = [];
  const pattern = key.split(/(\{\d+\})/).map(part => {
    if (/^\{\d+\}$/.test(part)) { slots.push(Number(part.slice(1, -1))); return "(.+?)"; }
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
  return { pattern: new RegExp(`^${pattern}$`), value, slots };
});
const preferenceKey = "stocksophie-language";
const LanguageContext = createContext<{ language: Language; setLanguage: (language: Language) => void } | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>("en");

  useEffect(() => {
    function readPreference() {
      try {
        setLanguage(localStorage.getItem(preferenceKey) === "th" ? "th" : "en");
      } catch {
        // Keep the language selectable when browser storage is unavailable.
      }
    }
    readPreference();
    function syncPreference(event: StorageEvent) {
      if (event.key === preferenceKey || event.key === null) readPreference();
    }
    window.addEventListener("storage", syncPreference);
    return () => window.removeEventListener("storage", syncPreference);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  function chooseLanguage(next: Language) {
    setLanguage(next);
    try {
      localStorage.setItem(preferenceKey, next);
    } catch {
      // The current tab can still use the selected language.
    }
  }

  return <LanguageContext.Provider value={{ language, setLanguage: chooseLanguage }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("LanguageProvider is required");
  const locale = context.language === "th" ? "th-TH-u-ca-gregory" : "en-US";
  const t: Translate = (copy, ...values) => {
<<<<<<< HEAD
    const template = context.language === "th" && Object.hasOwn(dictionary, copy) ? dictionary[copy] : copy;
    return interpolate(template, ...values);
=======
    const key = copy.trim();
    let translated = Object.hasOwn(dictionary, copy) ? dictionary[copy] : Object.hasOwn(dictionary, key) ? copy.replace(key, () => dictionary[key]) : copy;
    if (context.language === "th" && translated === copy && !values.length) {
      for (const { pattern, value, slots } of messageTemplates) {
        const match = pattern.exec(copy);
        if (match) {
          translated = value.replace(/\{(\d+)\}/g, (token, digit) => match[slots.indexOf(Number(digit)) + 1] ?? token);
          break;
        }
      }
    }
    const template = context.language === "th" ? translated : copy;
    return values.length ? template.replace(/\{(\d+)\}/g, (token, digit) => String(values[Number(digit) - 1] ?? token)) : template;
>>>>>>> 66645b3be8435d5187da508efb39268bcf5312a4
  };
  return {
    ...context, locale, t,
    formatMessage: (message: TranslationMessage) => t(...message),
    formatDate: (date: string, year = false) => dateLabel(date, year, locale),
    formatRange: (from: string, to: string) => rangeLabel(from, to, locale),
  };
}
