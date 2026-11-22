"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, Languages, LockKeyhole, Mail, Moon, Sun, UtensilsCrossed } from "lucide-react";
import { useLanguage } from "@/lib/language";
import { useTheme } from "@/lib/use-theme";
import styles from "./login.module.css";

export function Login() {
  const { language, setLanguage, t } = useLanguage();
  const { theme, setTheme } = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [submitted, setSubmitted] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = event.currentTarget.elements.namedItem("email") as HTMLInputElement;
    const password = event.currentTarget.elements.namedItem("password") as HTMLInputElement;
    const next = {
      email: !email.value.trim() ? "Enter your email address." : email.validity.typeMismatch ? "Enter a valid email address." : undefined,
      password: !password.value ? "Enter your password." : undefined,
    };
    setErrors(next);
    setSubmitted(false);
    if (next.email) { email.focus(); return; }
    if (next.password) { password.focus(); return; }
    // Account authentication will be connected when a backend is available.
    // Never persist or send credentials from this demo form.
    password.value = "";
    setSubmitted(true);
  }

  return <div className={styles.page}>
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label={t("StockSophie home")}>
        <span className={styles.brandIcon}><UtensilsCrossed size={20} strokeWidth={1.6} aria-hidden="true" /></span>
        <span>Stock<span className={styles.brandAccent}>Sophie</span></span>
      </Link>
      <div className={styles.preferences}>
        <button type="button" className={styles.language} aria-label={t("App language")} onClick={() => setLanguage(language === "en" ? "th" : "en")}>
          <Languages size={16} aria-hidden="true" /><span lang={language === "en" ? "th" : "en"}>{language === "en" ? "ไทย" : "EN"}</span>
        </button>
        <button type="button" className={styles.theme} role="switch" aria-checked={theme === "dark"} aria-label={t("Dark mode")} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
        </button>
      </div>
    </header>

    <main className={styles.main}>
      <section className={styles.card} aria-labelledby="login-title">
        <div className={styles.intro}>
          <span className={styles.eyebrow}>{t("Your restaurant workspace")}</span>
          <h1 id="login-title">{t("Welcome back")}</h1>
          <p>{t("A little clarity for your busy kitchen.")}</p>
        </div>

        <form className={styles.form} noValidate onSubmit={submit} onChange={() => setSubmitted(false)}>
          <div className={styles.field}>
            <label htmlFor="login-email">{t("Email address")}</label>
            <div className={styles.inputWrap}>
              <Mail size={17} aria-hidden="true" />
              <input id="login-email" name="email" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} placeholder="you@restaurant.com" required
                aria-invalid={!!errors.email} aria-describedby={errors.email ? "login-email-error" : undefined}
                onChange={() => setErrors(previous => ({ ...previous, email: undefined }))} />
            </div>
            {errors.email && <p id="login-email-error" className={styles.error} role="alert">{t(errors.email)}</p>}
          </div>
          <div className={styles.field}>
            <label htmlFor="login-password">{t("Password")}</label>
            <div className={styles.inputWrap}>
              <LockKeyhole size={17} aria-hidden="true" />
              <input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder={t("Enter your password")} required
                aria-invalid={!!errors.password} aria-describedby={errors.password ? "login-password-error" : undefined}
                onChange={() => setErrors(previous => ({ ...previous, password: undefined }))} />
              <button type="button" className={styles.passwordToggle} aria-controls="login-password" aria-label={t(showPassword ? "Hide password" : "Show password")} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </div>
            {errors.password && <p id="login-password-error" className={styles.error} role="alert">{t(errors.password)}</p>}
          </div>
          <button type="submit" className={`button primary ${styles.signIn}`}>{t("Sign in")}<ArrowRight size={17} aria-hidden="true" /></button>
          {submitted && <p className={styles.notice} role="status">{t("Account sign-in is not available in this demo. Open the demo workspace below to continue.")}</p>}
        </form>

        <div className={styles.divider}><span>{t("or explore first")}</span></div>
        <Link href="/" className={`button ${styles.demo}`}>{t("Explore demo workspace")}<ArrowRight size={16} aria-hidden="true" /></Link>
        <p className={styles.demoNote}>{t("Try the demo without an account. Account sign-in is coming soon.")}</p>
      </section>
      <p className={styles.tagline}>{t("Less guesswork. More room to create.")}</p>
    </main>
    <footer className={styles.footer}>StockSophie<span aria-hidden="true">·</span>{t("Made for your everyday service.")}</footer>
  </div>;
}
