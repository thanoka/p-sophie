"use client";

import Link from "next/link";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Empty, PageHeading, Panel } from "@/components/ui";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";

export function SupabaseAccountGate({ children, title, description, prompt, message, signInHref = "/login/" }: {
  children: ReactNode; title?: string; description?: string; prompt: string; message: string; signInHref?: string;
}) {
  const { t } = useLanguage();
  const [account, setAccount] = useState<string | null | undefined>();
  const [authUnavailable, setAuthUnavailable] = useState(false);

  useEffect(() => {
    try {
      const { data: { subscription } } = getSupabaseClient().auth.onAuthStateChange((_event, session) => {
        setAccount(session?.user.id ?? null);
      });
      return () => subscription.unsubscribe();
    } catch {
      setAuthUnavailable(true);
    }
  }, []);

  if (account) return <Fragment key={account}>{children}</Fragment>;

  return <>
    {title && <PageHeading title={title} description={description ?? ""} />}
    {authUnavailable ? <p className="notice warning" role="alert">{t("The Supabase connection is unavailable.")}</p>
      : account === undefined ? <p className="notice" role="status">{t("Checking your sign-in…")}</p>
      : <Panel title={prompt} actions={<Link href={signInHref} className="button primary">{t("Sign in")}</Link>}>
        <Empty message={message} />
      </Panel>}
  </>;
}
