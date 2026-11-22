"use client";

import { Check, Moon, Sun } from "lucide-react";
import { useLanguage } from "@/lib/language";
import { useTheme } from "@/lib/use-theme";
import styles from "./workspace-appearance.module.css";

const options = [
  { value: "light", label: "Light mode", icon: Sun },
  { value: "dark", label: "Dark mode", icon: Moon },
] as const;

export function WorkspaceAppearance() {
  const { t } = useLanguage();
  const { theme, setTheme } = useTheme();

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
