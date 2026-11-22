"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "light" | "dark";
const preferenceKey = "stocksophie-theme";
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, updateTheme] = useState<Theme>("light");
  useEffect(() => {
    function readPreference() {
      try { updateTheme(localStorage.getItem(preferenceKey) === "dark" ? "dark" : "light"); } catch { /* Storage is optional. */ }
    }
    readPreference();
    function sync(event: StorageEvent) { if (event.key === preferenceKey || event.key === null) readPreference(); }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  function setTheme(next: Theme) {
    updateTheme(next);
    try { localStorage.setItem(preferenceKey, next); } catch { /* Keep the current tab usable. */ }
  }
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeProvider is required");
  return context;
}
