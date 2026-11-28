"use client";
import { useState } from "react";
import { useAuthenticatedAccount } from "./auth-session-boundary";
import { useLanguage } from "../lib/language";
export function AuthAccountPanel() {
  const { language } = useLanguage();
  const account = useAuthenticatedAccount();
  const [busy, setBusy] = useState(false);
  const c = (en: string, th: string) => language === "th" ? th : en;
  return <div className="panel-form form-stack">
    <p>{c("Signed in with Supabase. Forecast supports Demo and LightGBM Simulation. Sophie AI also supports validated read-only Supabase answers. Live Forecast remains disabled.", "รองรับ Demo, LightGBM Simulation และ Supabase แบบอ่านอย่างเดียว Live Forecast ยังปิดอยู่")}</p>
    <details><summary>{c("Read-only data access checks", "ผลตรวจสิทธิ์อ่านข้อมูล")}</summary>
      <p>{c("Matches the reference read-policy account", "ตรงกับบัญชีอ้างอิงใน Read Policy")}: {account.report ? account.report.userMatchesPolicyReference ? c("Yes", "ตรงกัน") : c("No (login remains allowed; RLS controls data)", "ไม่ตรง (ยังเข้าแอปได้ สิทธิ์ข้อมูลขึ้นกับ RLS)") : c("Not checked", "ยังไม่ได้ตรวจ")}</p>
      {account.checkingReads && <p role="status">{c("Checking one row per table…", "กำลังตรวจไม่เกิน 1 แถวต่อตาราง…")}</p>}
      {account.readError && <p role="alert">{c("Read check failed. No Demo fallback or data permissions were changed.", "ตรวจสิทธิ์อ่านไม่สำเร็จ ไม่มีการแทนเป็น Demo หรือเปลี่ยนสิทธิ์")}</p>}
      <ul>{account.report?.reports.map(row => <li key={row.table}>{row.table}: {row.status} ({row.httpStatus}) · {c("Rows read", "แถวที่อ่านได้")}: {row.rowsRead}</li>)}</ul>
      <p>{c("Zero visible rows do not prove a physical table is empty. No row contents or tokens are displayed.", "ไม่พบแถวที่มองเห็นไม่ได้ยืนยันว่าตารางว่าง ไม่มีการแสดงข้อมูลแถวหรือ Token")}</p>
      <button type="button" className="button" disabled={account.checkingReads} onClick={account.refreshReads}>{c("Check access again", "ตรวจสิทธิ์อ่านอีกครั้ง")}</button>
    </details>
    <button type="button" className="button" disabled={busy} onClick={async () => { setBusy(true); await account.logout(); setBusy(false); }}>{busy ? c("Signing out…", "กำลังออกจากระบบ…") : c("Log out", "ออกจากระบบ")}</button>
    {account.logoutError && <p role="alert">{c("Sign-out failed. Please retry.", "ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง")}</p>}
  </div>;
}
