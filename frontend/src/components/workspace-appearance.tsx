"use client";

import { useSyncExternalStore } from "react";
import { Check, Moon, Sun } from "lucide-react";
import { useLanguage } from "@/lib/language";
import { themeStorageKey, type Theme } from "@/lib/theme";
import styles from "./workspace-appearance.module.css";

const options = [
  { value: "light", label: "Light mode", icon: Sun },
  { value: "dark", label: "Dark mode", icon: Moon },
] as const;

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

export function WorkspaceAppearance() {
  const { t } = useLanguage();
  const theme = useSyncExternalStore(subscribe, readTheme, () => "light" as const);

  return <fieldset className={styles.appearance}>
    <legend>{t("Appearance")}</legend>
    <div className={styles.choices}>
      {options.map(({ value, label, icon: Icon }) => (
        <button key={value} type="button" className={styles.choice} data-preview={value}
          aria-pressed={theme === value} onClick={() => setTheme(value)}>
          <span className={styles.preview} aria-hidden="true">
            <span className={styles.mockWindow}><i /><i /><i /></span>
            <Icon className={styles.celestial} size={26} strokeWidth={1.55} />
          </span>
          <span className={styles.caption}>
            <span>{t(label)}</span>
            <span className={styles.mark} aria-hidden="true"><Check size={12} strokeWidth={2.6} /></span>
          </span>
        </button>
      ))}
    </div>
  </fieldset>;
}
