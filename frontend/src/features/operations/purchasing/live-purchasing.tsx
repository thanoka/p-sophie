"use client";

import { useEffect, useState } from "react";
import { SupabaseAccountGate } from "@/components/supabase-account-gate";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { canReadPurchasing, loadSuppliers, type LiveSupplier } from "./data";
import { PurchaseOrderList } from "./purchase-orders";
import { SupplierDirectory } from "./suppliers";

export function LivePurchasing({ view }: { view: "orders" | "suppliers" }) {
  const next = view === "suppliers" ? "/purchasing/?view=suppliers" : "/purchasing/";
  return <SupabaseAccountGate prompt="Sign in to view orders and suppliers"
    message="Use your Supabase account to view purchasing records."
    signInHref={`/login/?next=${encodeURIComponent(next)}`}>
    <PurchasingRecords view={view} />
  </SupabaseAccountGate>;
}

function PurchasingRecords({ view }: { view: "orders" | "suppliers" }) {
  const { t } = useLanguage();
  const [access, setAccess] = useState<"allowed" | "denied" | "failed">();
  const [suppliers, setSuppliers] = useState<LiveSupplier[] | "failed">();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const allowed = await canReadPurchasing(getSupabaseClient(), signal);
        if (signal.aborted) return;
        setAccess(allowed ? "allowed" : "denied");
        if (!allowed) return;
      } catch {
        if (!signal.aborted) setAccess("failed");
        return;
      }
      try {
        const directory = await loadSuppliers(getSupabaseClient(), signal);
        if (!signal.aborted) setSuppliers(directory);
      } catch {
        if (!signal.aborted) setSuppliers("failed");
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  if (view === "suppliers") {
    const notice = !access ? t("Checking purchasing access…") : access === "denied" ? t("Your account needs an operations role to view orders and suppliers.") : access === "failed" ? t("Could not check purchasing access. Refresh to try again.") : suppliers === "failed" ? t("Could not load suppliers from Supabase. Refresh to try again.") : !suppliers ? t("Loading suppliers from Supabase…") : suppliers.length === 0 ? t("No supplier records are available.") : undefined;
    return <SupplierDirectory liveSuppliers={Array.isArray(suppliers) ? suppliers : []} liveNotice={notice} />;
  }
  if (!access) return <p className="notice" role="status">{t("Checking purchasing access…")}</p>;
  if (access === "denied") return <p className="notice warning" role="alert">{t("Your account needs an operations role to view orders and suppliers.")}</p>;
  if (access === "failed") return <p className="notice warning" role="alert">{t("Could not check purchasing access. Refresh to try again.")}</p>;
  return <PurchaseOrderList suppliers={suppliers === "failed" ? undefined : suppliers} />;
}
