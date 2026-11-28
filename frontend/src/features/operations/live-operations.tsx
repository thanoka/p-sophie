"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { Empty, Field, PageHeading, Panel, TableScroll } from "@/components/ui";
import { isDate } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { getSupabaseClient } from "@/lib/supabase";
import { operationSources, readOperationsPage, type OperationSection } from "./read";
import { ProductionOperations, liveDescriptions, liveSections } from "./production-operations";
import type { LiveSection } from "./production";

type Connection =
  | { state: "loading" | "unavailable" }
  | { state: "ready"; client: SupabaseClient; userId?: string };

const sections = Object.keys(operationSources) as OperationSection[];

export function LiveOperations({ initialSection = "inventory", historical = false, showSignOut = true }: {
  initialSection?: LiveSection; historical?: boolean; showSignOut?: boolean;
} = {}) {
  const { t } = useLanguage();
  const [section, setSection] = useState<OperationSection>(initialSection);
  const [signOutPending, setSignOutPending] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const [connection, setConnection] = useState<Connection>({ state: "loading" });

  useEffect(() => {
    function selectSection() {
      const hash = window.location.hash.slice(1);
      setSection((historical ? sections.includes(hash as OperationSection) : Object.hasOwn(liveSections, hash))
        ? hash as OperationSection : initialSection);
    }
    selectSection();
    window.addEventListener("hashchange", selectSection);
    return () => window.removeEventListener("hashchange", selectSection);
  }, [historical, initialSection]);

  useEffect(() => {
    try {
      const client = getSupabaseClient();
      const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
        setConnection({ state: "ready", client, userId: session?.user.id });
      });
      return () => subscription.unsubscribe();
    } catch {
      setConnection({ state: "unavailable" });
    }
  }, []);

  async function signOut() {
    if (connection.state !== "ready" || signOutPending) return;
    setSignOutPending(true);
    setSignOutError(false);
    try {
      const { error } = await connection.client.auth.signOut({ scope: "local" });
      setSignOutError(!!error);
    } catch {
      setSignOutError(true);
    } finally {
      setSignOutPending(false);
    }
  }

  const liveSection = Object.hasOwn(liveSections, section) ? section as LiveSection : initialSection;
  const sessionActions = <>
    <Link className="button" href={historical ? "/operations/" : "/operations/history/"}>{t(historical ? "Live Operations" : "Historical records")}</Link>
    {showSignOut && connection.state === "ready" && connection.userId &&
      <button className="button" type="button" onClick={signOut} disabled={signOutPending}>{t("Sign out")}</button>}
  </>;
  const authNotice = signOutError && <p className="empty" role="alert">{t("Supabase sign-out failed. Try again.")}</p>;
  if (!historical && connection.state === "ready" && connection.userId) return <>
    {authNotice}
    <ProductionOperations key={`${connection.userId}:${liveSection}`} section={liveSection} client={connection.client} sessionActions={sessionActions} />
  </>;
  const heading = liveSection === "purchasing" || liveSection === "suppliers" ? "Orders & Suppliers" : liveSections[liveSection];
  return <>
    <PageHeading title={historical ? "Historical Operations records" : heading}
      description={historical ? "Read-only inventory, waste, purchasing, and supplier records." : liveDescriptions[liveSection]}
      actions={sessionActions} />
    {authNotice}
    {historical && <nav className="segmented" aria-label={t("Operations data sources")}>
      {sections.map(key => <a href={`#${key}`} key={key} aria-current={key === section ? "true" : undefined}>{t(operationSources[key].label)}</a>)}
    </nav>}
    {historical && connection.state === "ready" && connection.userId &&
      <OperationsRows key={`${connection.userId}:${section}`} section={section} client={connection.client} />}
    {connection.state === "ready" && !connection.userId && <OperationsSignIn client={connection.client} />}
    {connection.state !== "ready" && <p className="empty" role="status">
      {t(connection.state === "loading" ? "Checking Supabase session…" : "Supabase is unavailable for this workspace.")}
    </p>}
  </>;
}

export function OperationsSignIn({ client }: { client: SupabaseClient }) {
  const { t } = useLanguage();
  const [method, setMethod] = useState<"password" | "link">("password");
  const [status, setStatus] = useState<"idle" | "pending" | "sent" | "error">("idle");
  const pending = status === "pending";
  const usePassword = method === "password";

  function chooseMethod(next: typeof method) {
    setMethod(next);
    setStatus("idle");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email") ?? "").trim();
    if (!email || pending) return;
    const password = String(fields.get("password") ?? "");
    if (usePassword && !password) return;

    const passwordInput = form.elements.namedItem("password");
    if (passwordInput instanceof HTMLInputElement) passwordInput.value = "";
    setStatus("pending");

    try {
      if (usePassword) {
        const { error } = await client.auth.signInWithPassword({ email, password });
        setStatus(error ? "error" : "idle");
      } else {
        const { error } = await client.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false, emailRedirectTo: new URL("/operations/", window.location.origin).href },
        });
        setStatus(error ? "error" : "sent");
      }
    } catch {
      setStatus("error");
    }
  }

  return <Panel title="Sign in" className="section-gap">
    <form className="panel-form" onSubmit={submit}>
      <div className="segmented" role="group" aria-label={t("Supabase sign-in method")}>
        <button type="button" aria-pressed={usePassword} onClick={() => chooseMethod("password")} disabled={pending}>{t("Email and password")}</button>
        <button type="button" aria-pressed={!usePassword} onClick={() => chooseMethod("link")} disabled={pending}>{t("Email link")}</button>
      </div>
      <p className="panel-copy section-gap">{t(usePassword
        ? "Sign in with an existing Supabase account."
        : "Enter your approved email to receive a Supabase sign-in link.")}</p>
      <div className="field-grid section-gap">
        <Field label="Email address"><input name="email" type="email" autoComplete="username" required disabled={pending} /></Field>
        {usePassword && <Field label="Password"><input name="password" type="password" autoComplete="current-password" required disabled={pending} /></Field>}
      </div>
      <button className="button primary section-gap" type="submit" disabled={pending}>
        {t(usePassword ? pending ? "Signing in…" : "Sign in" : pending ? "Sending sign-in link…" : "Send sign-in link")}
      </button>
      {status === "sent" && <p className="panel-copy section-gap" role="status">{t("Check your email for a Supabase sign-in link.")}</p>}
      {status === "error" && <p className="notice warning section-gap" role="alert">{t(usePassword
        ? "Unable to sign in. Check your credentials and try again."
        : "Could not send a sign-in link. Check your email address and try again.")}</p>}
    </form>
  </Panel>;
}

function OperationsRows({ client, section }: { client: SupabaseClient; section: OperationSection }) {
  const { t, formatDate, locale } = useLanguage();
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof readOperationsPage>> | "error" | null>(null);
  const source = operationSources[section];
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });

  useEffect(() => {
    const request = new AbortController();
    readOperationsPage(client, section, page, request.signal).then(
      value => { if (!request.signal.aborted) setResult(value); },
      () => { if (!request.signal.aborted) setResult("error"); },
    );
    return () => request.abort();
  }, [client, section, page, retry]);

  function changePage(next: number) {
    setResult(null);
    setPage(next);
  }

  return <Panel title={source.label} description={section === "inventory" ? "Imported daily closing balances." : undefined}
    className="section-gap">
    {result === null && <p className="empty" role="status">{t("Loading Supabase records…")}</p>}
    {result === "error" && <div className="panel-form">
      <p className="notice warning" role="alert">{t("Supabase records could not be loaded.")}</p>
      <button type="button" className="button section-gap" onClick={() => { setResult(null); setRetry(previous => previous + 1); }}>
        {t("Retry loading records")}
      </button>
    </div>}
    {result && result !== "error" && <>
      {result.rows.length === 0 ? <Empty message="No records are visible to this account. Check table read permissions if you expected data." /> :
        <TableScroll label={t(source.label)}>
          <table>
            <thead><tr>{source.columns.map(column => <th key={column} scope="col">{t(column.replaceAll("_", " "))}</th>)}</tr></thead>
            <tbody>{result.rows.map((row, index) => <tr key={index}>{source.columns.map(column => {
              const value = row[column];
              return <td key={column} className={typeof value === "number" ? "numeric" : undefined}>
                {typeof value === "number" ? formatter.format(value) : value && isDate(value) ? formatDate(value, true) : value || "—"}
              </td>;
            })}</tr>)}</tbody>
          </table>
        </TableScroll>}
      {(page > 0 || result.more) && <div className="panel-form section-gap">
        <div className="segmented" role="group" aria-label={t("Operation records pages")}>
          <button type="button" disabled={page === 0} onClick={() => changePage(page - 1)}>{t("Previous page")}</button>
          <button type="button" disabled={!result.more} onClick={() => changePage(page + 1)}>{t("Next page")}</button>
        </div>
      </div>}
    </>}
  </Panel>;
}
