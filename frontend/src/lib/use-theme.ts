"use client";

import { useSyncExternalStore } from "react";
import { themeStorageKey, type Theme } from "./theme";

function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function readTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {
    // The chosen palette still works for the current tab.
  }
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "light" as const);
  return { theme, setTheme };
}
