"use client";

import Link from "next/link";
import { Database } from "lucide-react";
import { useLanguage } from "@/lib/language";

export function OperationsDatabaseLink({ section }: { section: "inventory" | "waste" | "purchasing" }) {
  const { t } = useLanguage();
  return <Link className="button" href={`/operations/#${section}`}>
    <Database size={16} aria-hidden="true" />{t("View Supabase data")}
  </Link>;
}
