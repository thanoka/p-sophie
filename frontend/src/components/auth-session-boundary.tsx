"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { getSupabaseClient } from "../lib/supabase";
import { restoreAuthentication, logoutCurrentSession } from "../lib/auth";
import { useLanguage } from "../lib/language";
import type { ReadAccessReport } from "../features/sophie-ai-experiment/supabaseLiveAccess";

type ReadCheck = { authenticated: boolean; userMatchesPolicyReference: boolean | null; reports: ReadAccessReport[] };
type AccountContext = { report: ReadCheck | null; checkingReads: boolean; readError: boolean; refreshReads: () => void; logout: () => Promise<void>; logoutError: boolean };
const Context = createContext<AccountContext | null>(null);
export function useAuthenticatedAccount() { const context = useContext(Context); if (!context) throw new Error("Authenticated account boundary required"); return context; }
export function AuthSessionBoundary({ children }: { children: ReactNode }) {
  const { language } = useLanguage();
  const [verified, setVerified] = useState(false), [unavailable, setUnavailable] = useState(false);
  const [report, setReport] = useState<ReadCheck | null>(null), [checkingReads, setCheckingReads] = useState(false), [readError, setReadError] = useState(false), [logoutError, setLogoutError] = useState(false);
  const mounted = useRef(false), readGeneration = useRef(0), logoutBusy = useRef(false);
  async function refreshReads() {
    const request = ++readGeneration.current;
    setCheckingReads(true); setReadError(false);
    try {
      const response = await fetch("/api/auth/read-access/", { cache: "no-store", signal: AbortSignal.timeout(60000) });
      if (response.status === 401) { window.location.replace("/login/"); return; }
      if (!response.ok) throw new Error("Read check failed");
      const payload = await response.json() as ReadCheck;
      if (!payload.authenticated || !Array.isArray(payload.reports)) throw new Error("Invalid read check");
      if (mounted.current && request === readGeneration.current) setReport(payload);
    } catch { if (mounted.current && request === readGeneration.current) setReadError(true); }
    finally { if (mounted.current && request === readGeneration.current) setCheckingReads(false); }
  }
  useEffect(() => {
    mounted.current = true;
    let generation = 0, readsStarted = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    async function verify() {
      const request = ++generation;
      try {
        const identity = await restoreAuthentication(getSupabaseClient().auth);
        if (!mounted.current || request !== generation) return;
        if (identity.status === "unauthenticated") { setVerified(false); window.location.replace("/login/"); return; }
        if (identity.status !== "authenticated") { setVerified(false); setUnavailable(true); return; }
        const response = await fetch("/api/auth/session/", { cache: "no-store", signal: AbortSignal.timeout(15000) });
        if (!mounted.current || request !== generation) return;
        if (response.status === 401) { setVerified(false); window.location.replace("/login/"); return; }
        if (!response.ok) throw new Error("Server authentication unavailable");
        setVerified(true); setUnavailable(false);
        if (!readsStarted) { readsStarted = true; void refreshReads(); }
      } catch { if (mounted.current && request === generation) { setVerified(false); setUnavailable(true); } }
    }
    const schedule = () => { const timer = setTimeout(() => { timers.delete(timer); if (mounted.current) void verify(); }, 0); timers.add(timer); };
    let unsubscribe = () => {};
    try { const subscription = getSupabaseClient().auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") { setVerified(false); window.location.replace("/login/"); }
      else schedule(); // Never await another Auth method inside the SDK's callback lock.
    }).data.subscription; unsubscribe = () => subscription.unsubscribe(); } catch { setUnavailable(true); }
    void verify();
    const onVisible = () => { if (document.visibilityState === "visible") schedule(); };
    const interval = setInterval(onVisible, 60000);
    window.addEventListener("focus", onVisible); document.addEventListener("visibilitychange", onVisible);
    return () => { mounted.current = false; generation++; readGeneration.current++; unsubscribe(); timers.forEach(clearTimeout); clearInterval(interval); window.removeEventListener("focus", onVisible); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  async function logout() {
    if (logoutBusy.current) return; logoutBusy.current = true; setLogoutError(false);
    try {
      if ((await logoutCurrentSession(getSupabaseClient().auth)).success) { setVerified(false); window.location.replace("/login/"); }
      else setLogoutError(true);
    } catch { setLogoutError(true); } finally { logoutBusy.current = false; }
  }
  if (!verified) return <div role="status" className="notice">{unavailable ? (language === "th" ? "ยืนยันตัวตนไม่ได้ โปรดโหลดหน้าใหม่หรือลงชื่อเข้าใช้อีกครั้ง" : "Authentication unavailable. Reload or sign in again.") : (language === "th" ? "กำลังตรวจสอบการลงชื่อเข้าใช้…" : "Checking sign-in…")} {unavailable && <a href="/login/">{language === "th" ? "เข้าสู่ระบบ" : "Sign in"}</a>}</div>;
  return <Context.Provider value={{ report, checkingReads, readError, refreshReads: () => { void refreshReads(); }, logout, logoutError }}>{children}</Context.Provider>;
}
