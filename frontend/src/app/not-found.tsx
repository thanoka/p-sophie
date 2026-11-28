"use client";

import Link from "next/link";
import { useLanguage } from "@/lib/language";

export default function NotFound() {
  const { t } = useLanguage();
  return <main className="not-found">
    <h1>{t("Page unavailable")}</h1>
    <p>{t("Return to the StockSophie workspace.")}</p>
    <Link className="button primary" href="/">{t("Back to Home")}</Link>
  </main>;
}
