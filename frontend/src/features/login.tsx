"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, Languages, LockKeyhole, Mail, Moon, Sun } from "lucide-react";
import { useLanguage } from "@/lib/language";
import { useTheme } from "@/lib/use-theme";
import styles from "./login-screen.module.css";
import { getSupabaseClient } from "@/lib/supabase";
import { loginWithPassword, restoreAuthentication, validateLogin } from "@/lib/auth";

export function Login() {
  const { language, setLanguage, t } = useLanguage();
  const { theme, setTheme } = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [showRecoveryNotice, setShowRecoveryNotice] = useState(false);
  const [pending, setPending] = useState(false), [checking, setChecking] = useState(true), [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const c = (en: string, th: string) => language === "th" ? th : en;
  function destination() { const next = new URLSearchParams(window.location.search).get("next"); return next && new Set(["/inventory/", "/waste/", "/purchasing/", "/purchasing/?view=suppliers"]).has(next) ? next : "/"; }
  async function confirmServerSession() {
    const response = await fetch("/api/auth/session/", { cache: "no-store", signal: AbortSignal.timeout(15000) });
    return response.ok && (await response.json()).authenticated === true;
  }
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const result = await restoreAuthentication(getSupabaseClient().auth);
        if (active && result.status === "authenticated") { const confirmed = await confirmServerSession(); if (active && confirmed) window.location.replace(destination()); }
        else if (active && result.status === "error") setError(result.reason);
      } catch { if (active) setError("AUTH_UNAVAILABLE"); }
      finally { if (active) setChecking(false); }
    }
    void restore(); return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || checking) return;
    const form = event.currentTarget;
    const emailInput = form.elements.namedItem("email") as HTMLInputElement;
    const passwordInput = form.elements.namedItem("password") as HTMLInputElement;
    const invalid = validateLogin(emailInput.value, passwordInput.value);
    if (invalid) { setError(invalid); (!emailInput.value.trim() || invalid === "INVALID_EMAIL" ? emailInput : passwordInput).focus(); return; }
    submitting.current = true; setPending(true); setError(null);
    try {
      const result = await loginWithPassword(getSupabaseClient().auth, emailInput.value, passwordInput.value);
      passwordInput.value = "";
      if (result.status === "authenticated" && await confirmServerSession()) window.location.replace(destination());
      else setError(result.status === "authenticated" ? "SERVER_SESSION_FAILED" : result.reason);
    } catch { passwordInput.value = ""; setError("AUTH_UNAVAILABLE"); }
    finally { submitting.current = false; setPending(false); }
  }

  return <div className={styles.page}>
    <div className={styles.topbar}>
      <div className={styles.preferences}>
        <button type="button" className={styles.language} aria-label={t("App language")} onClick={() => setLanguage(language === "en" ? "th" : "en")}>
          <Languages size={16} aria-hidden="true" /><span lang={language === "en" ? "th" : "en"}>{language === "en" ? "ไทย" : "EN"}</span>
        </button>
        <button type="button" className={styles.theme} role="switch" aria-checked={theme === "dark"} aria-label={t("Dark mode")} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>

    <main className={styles.main}>
      <div className={styles.card}>
        <section className={styles.welcome} aria-labelledby="welcome-title">
          <div className={styles.brand}>
            {/* Preserve the supplied logo artwork and its original colors. */}
            <img src="/meals/Logo_StockSophie.png" alt="StockSophie" width={310} height={103}
              style={{ display: "block", width: "100%", maxWidth: 310, height: "auto" }} className={styles.logo} />
            <span className={styles.logoStockLight} aria-hidden="true" />
          </div>
          <div className={styles.intro}>
            <span className={styles.eyebrow}>{t("Your restaurant workspace")}</span>
            <h1 id="welcome-title">{t("Welcome back")}<span className={styles.period}>.</span></h1>
            <p>{t("A little clarity for your busy kitchen.")}</p>
            <span className={styles.accentLine} aria-hidden="true" />
          </div>
          <p className={styles.welcomeFooter}>{t("Made for your everyday service.")}</p>
        </section>

        <section className={styles.signInPanel} aria-labelledby="login-title">
          <div className={styles.formContent}>
            <header className={styles.formHeading}>
              <h2 id="login-title">{t("Sign in")}</h2>
              <p>{language === "th" ? "กรอกข้อมูลบัญชีของคุณ" : "Enter your account details"}</p>
            </header>
            <form className={styles.form} noValidate onSubmit={submit}>
              <div className={styles.field}>
                <label htmlFor="login-email" className="sr-only">{t("Email address")}</label>
                <div className={styles.inputWrap}>
                  <Mail size={20} strokeWidth={1.7} aria-hidden="true" />
                  <input id="login-email" name="email" type="email" required maxLength={254} disabled={pending} aria-invalid={!!error} aria-describedby={error ? "login-auth-error" : undefined} autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} placeholder={t("Email address")} />
                </div>
              </div>
              <div className={styles.field}>
                <label htmlFor="login-password" className="sr-only">{t("Password")}</label>
                <div className={styles.inputWrap}>
                  <LockKeyhole size={20} strokeWidth={1.7} aria-hidden="true" />
                  <input id="login-password" name="password" type={showPassword ? "text" : "password"} required maxLength={4096} disabled={pending} aria-invalid={!!error} aria-describedby={error ? "login-auth-error" : undefined} autoComplete="current-password" placeholder={t("Password")} />
                  <button type="button" className={styles.passwordToggle} aria-controls="login-password" aria-label={t(showPassword ? "Hide password" : "Show password")} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                    {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              <div className={styles.recovery}>
                <button type="button" aria-expanded={showRecoveryNotice} aria-controls="recovery-notice" onClick={() => setShowRecoveryNotice(value => !value)}>
                  {language === "th" ? "ลืมรหัสผ่าน?" : "Forgot password?"}
                </button>
              </div>
              {showRecoveryNotice && <p id="recovery-notice" className={styles.notice} role="status">
                {c("Password reset is not configured here. Contact your account administrator.", "หน้านี้ยังไม่เปิดกู้คืนรหัสผ่าน กรุณาติดต่อผู้ดูแลบัญชี")}
              </p>}
              {error && <p id="login-auth-error" className={styles.notice} role="alert">{error === "MISSING_CREDENTIALS" ? c("Enter email and password.", "กรอกอีเมลและรหัสผ่าน") : error === "INVALID_EMAIL" ? c("Enter a valid email address.", "กรอกอีเมลให้ถูกต้อง") : error === "INVALID_CREDENTIALS" ? c("Email or password is incorrect.", "อีเมลหรือรหัสผ่านไม่ถูกต้อง") : c("Sign-in could not be verified. Check your connection and try again.", "ยืนยันการเข้าสู่ระบบไม่สำเร็จ ตรวจการเชื่อมต่อแล้วลองอีกครั้ง")}</p>}
              <button type="submit" disabled={pending || checking} aria-busy={pending || checking} className={`button primary ${styles.signIn}`}>
                <span>{pending ? c("Signing in…", "กำลังเข้าสู่ระบบ…") : checking ? c("Checking session…", "กำลังตรวจ Session…") : c("Login", "เข้าสู่ระบบ")}</span><ArrowRight size={18} aria-hidden="true" />
              </button>
              <p className={styles.demoNote}>{c("Sign in with your existing account. Forecast and Sophie AI remain in Demo mode.", "ใช้บัญชีที่มีอยู่เข้าสู่ระบบ Forecast และ Sophie AI ยังคงเป็น Demo")}</p>
            </form>
          </div>
        </section>
      </div>
    </main>
    <footer className={styles.footer}>StockSophie <span aria-hidden="true">·</span> {t("Less guesswork. More room to create.")}</footer>
  </div>;
}
