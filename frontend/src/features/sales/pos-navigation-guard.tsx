"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { Field, Modal } from "@/components/ui";
import { isPublicAuthPath } from "@/lib/auth";
import { useLanguage } from "@/lib/language";

const registerPath = "/pos/";
const lockKey = "stocksophie-pos-navigation-locked";
const lockEvent = "stocksophie-pos-navigation-change";
type TabLock = "locked" | `unlocked:${string}` | "";
let memoryLock: TabLock = "";

function writeLock(value: TabLock) {
  memoryLock = value;
  try {
    if (value) sessionStorage.setItem(lockKey, value);
    else sessionStorage.removeItem(lockKey);
  } catch {
    // The current tab can still guard navigation when storage is unavailable.
  }
  window.dispatchEvent(new Event(lockEvent));
}

function subscribe(notify: () => void) {
  window.addEventListener(lockEvent, notify);
  return () => window.removeEventListener(lockEvent, notify);
}

function lockSnapshot() {
  try {
    const saved = sessionStorage.getItem(lockKey);
    if (saved === "1" || saved === "locked") return "locked";
    if (saved?.startsWith("unlocked:")) return saved;
  } catch {
    // Fall back to the current tab's in-memory state.
  }
  return memoryLock;
}

function route(path: string) {
  return path.replace(/\/+$/, "");
}

export function openPosAfterLogin() {
  if (lockSnapshot().startsWith("unlocked:")) writeLock("locked");
  window.location.replace(registerPath);
}

type LockStatus = { configured: boolean; canManage: boolean };
const ManagerSettings = createContext<{
  status?: LockStatus;
  checking: boolean;
  locked: boolean;
  open: () => void;
  toggle: () => void;
  retry: () => void;
} | null>(null);

export function PosLockSettingsButton() {
  const { t } = useLanguage();
  const settings = useContext(ManagerSettings);
  if (!settings) return null;
  const { status, checking, locked } = settings;
  if (checking || !status) return <button className="button compact" type="button" disabled={checking} onClick={settings.retry}>
    <LockKeyhole size={16} aria-hidden="true" />{t(checking ? "Checking POS lock…" : "Retry POS lock")}
  </button>;

  const canToggle = status.configured || status.canManage;
  const Icon = locked ? LockKeyhole : LockKeyholeOpen;
  const action = t(!canToggle ? "The manager must set a POS PIN first."
    : !status.configured ? "Set POS PIN" : locked ? "Unlock POS" : "Lock POS");
  return <>
    <button className="button compact" type="button" onClick={settings.toggle} disabled={!canToggle}
      aria-haspopup={locked || !status.configured ? "dialog" : undefined}
      aria-description={action} title={action}>
      <Icon size={16} aria-hidden="true" />{t(locked ? "Lock" : "Unlock")}
    </button>
    {status.canManage && status.configured && <button className="button compact" type="button" aria-haspopup="dialog" onClick={settings.open}>
      {t("Change POS PIN")}
    </button>}
  </>;
}

export function PosNavigationGuard({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const inRegister = route(pathname) === route(registerPath);
  const isPublic = isPublicAuthPath(pathname);
  const tabLock = useSyncExternalStore(subscribe, lockSnapshot, () => "");
  const locked = tabLock === "locked";
  const openingRegister = useRef<boolean | undefined>(undefined);
  const [entryReady, setEntryReady] = useState(false);
  const [member, setMember] = useState<string | null>();
  const [outcome, setOutcome] = useState<{ member: string; status?: LockStatus }>();
  const [statusAttempt, setStatusAttempt] = useState(0);
  const status = outcome?.member === member ? outcome?.status : undefined;
  const isReadingStatus = member !== null && (!outcome || outcome.member !== member);
  const [destination, setDestination] = useState("");
  const [unlockRequested, setUnlockRequested] = useState(false);
  const [managing, setManaging] = useState(false);

  useEffect(() => {
    if (openingRegister.current === undefined) {
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      openingRegister.current = !isPublic && !inRegister && (pathname === "/" || navigation?.type === "reload");
      if (openingRegister.current) router.replace(registerPath);
    }
    if (!openingRegister.current || inRegister || isPublic) setEntryReady(true);
  }, [inRegister, isPublic, pathname, router]);

  useEffect(() => {
    if (!inRegister) return;
    let active = true;
    let stop: (() => void) | undefined;
    void import("@/lib/supabase").then(({ getSupabaseClient }) => {
      if (!active) return;
      const { data } = getSupabaseClient().auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        if (_event === "SIGNED_OUT" && lockSnapshot().startsWith("unlocked:")) writeLock("locked");
        setMember(session?.user.id ?? null);
      });
      stop = () => data.subscription.unsubscribe();
    }).catch(() => { if (active) setMember(null); });
    return () => { active = false; stop?.(); };
  }, [inRegister]);

  useEffect(() => {
    if (!inRegister || !member) return;
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10000)]);
    void import("@/lib/supabase").then(async ({ getSupabaseClient }) => {
      const { data, error } = await getSupabaseClient().rpc("sales_pos_lock_status").abortSignal(signal);
      if (request.signal.aborted) return;
      if (error || typeof data?.configured !== "boolean" || typeof data?.canManage !== "boolean") {
        setOutcome({ member });
        return;
      }
      if (data.configured && lockSnapshot() !== `unlocked:${member}`) writeLock("locked");
      else if (!data.configured && lockSnapshot()) writeLock("");
      setOutcome({ member, status: data });
    }).catch(() => {
      if (!request.signal.aborted) setOutcome({ member });
    });
    return () => request.abort();
  }, [inRegister, member, statusAttempt]);

  useEffect(() => {
    if (inRegister || isPublic || !entryReady) return;
    setOutcome(undefined);
    setManaging(false);
    setUnlockRequested(false);
    if (locked) {
      setDestination(window.location.pathname + window.location.search + window.location.hash);
      router.replace(registerPath);
    }
  }, [entryReady, inRegister, isPublic, locked, router]);

  useEffect(() => {
    if (!inRegister || (!locked && !isReadingStatus)) return;
    function intercept(event: MouseEvent) {
      if ((member && lockSnapshot() === `unlocked:${member}`) ||
        event.defaultPrevented || event.button > 1 || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.hasAttribute("download")) return;
      const next = new URL(link.href, window.location.href);
      if (next.origin !== window.location.origin || route(next.pathname) === route(registerPath) || isPublicAuthPath(next.pathname)) return;
      event.preventDefault();
      event.stopPropagation();
      setDestination(next.pathname + next.search + next.hash);
    }
    document.addEventListener("click", intercept, true);
    document.addEventListener("auxclick", intercept, true);
    return () => {
      document.removeEventListener("click", intercept, true);
      document.removeEventListener("auxclick", intercept, true);
    };
  }, [inRegister, isReadingStatus, locked, member]);

  useEffect(() => {
    if (!inRegister || !destination || locked || isReadingStatus || managing || unlockRequested) return;
    setDestination("");
    router.push(destination);
  }, [destination, inRegister, isReadingStatus, locked, managing, router, unlockRequested]);

  function toggleLock() {
    if (!status?.configured) {
      if (status?.canManage) setManaging(true);
      return;
    }
    if (locked) setUnlockRequested(true);
    else writeLock("locked");
  }

  function closeUnlock() {
    setUnlockRequested(false);
    setDestination("");
  }

  return <ManagerSettings.Provider value={{
    status: member ? status : undefined,
    checking: isReadingStatus,
    locked,
    open: () => setManaging(true),
    toggle: toggleLock,
    retry: () => { setOutcome(undefined); setStatusAttempt(attempt => attempt + 1); },
  }}>
    {!inRegister && !isPublic && (!entryReady || locked) ? <p role="status">{t("Returning to POS…")}</p> : children}
    {inRegister && locked && !managing && (unlockRequested || destination) && <PinDialog onClose={closeUnlock} onSuccess={() => {
      if (!member) return;
      writeLock(`unlocked:${member}`);
      closeUnlock();
      if (destination) router.push(destination);
    }} />}
    {inRegister && managing && member && status?.canManage && <PinDialog manage configured={status.configured}
      onClose={() => setManaging(false)} onSuccess={() => {
        setOutcome({ member, status: { ...status, configured: true } });
        writeLock("locked");
        setManaging(false);
      }} />}
  </ManagerSettings.Provider>;
}

const pinErrors: Record<string, string> = {
  incorrect: "Incorrect manager PIN.",
  locked: "Too many attempts. Try again in 5 minutes.",
  not_configured: "The manager must set a POS PIN first.",
  invalid_new: "Enter a 6-digit PIN.",
};

function PinDialog({ manage = false, configured = false, onClose, onSuccess }: {
  manage?: boolean; configured?: boolean; onClose: () => void; onSuccess: () => void;
}) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const action = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => action.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.current) return;
    const form = new FormData(event.currentTarget);
    const current = String(form.get("current") ?? "");
    const next = String(form.get("new") ?? "");
    if (manage && next !== form.get("repeat")) {
      setError("The PINs do not match.");
      return;
    }
    const request = new AbortController();
    action.current = request;
    setBusy(true);
    setError("");
    try {
      const { getSupabaseClient } = await import("@/lib/supabase");
      const client = getSupabaseClient();
      const query = manage
        ? client.rpc("sales_set_pos_manager_pin", { new_pin: next, current_pin: current || null })
        : client.rpc("sales_verify_pos_manager_pin", { pin: current });
      const { data, error } = await query.abortSignal(request.signal);
      if (request.signal.aborted) return;
      if (error) throw error;
      if (data === "ok") {
        onSuccess();
        return;
      }
      setError(pinErrors[data] ?? "Could not verify the POS PIN.");
    } catch {
      if (!request.signal.aborted) setError("Could not verify the POS PIN.");
    } finally {
      action.current = undefined;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  const title = manage ? configured ? "Change POS PIN" : "Set POS PIN" : "Unlock POS";
  return <Modal title={title} description={manage ? "Enter a 6-digit PIN." : "Enter the manager PIN to unlock workspace navigation."}
    onClose={() => { if (!busy) onClose(); }}>
    <form className="form-stack" onSubmit={submit}>
      {(!manage || configured) && <Field label={t(manage ? "Current manager PIN" : "Manager PIN")}>
        <input type="password" name="current" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}"
          maxLength={6} data-modal-autofocus required />
      </Field>}
      {manage && <>
        <Field label={t("New manager PIN")}><input type="password" name="new" inputMode="numeric"
          autoComplete="new-password" pattern="[0-9]{6}" maxLength={6} data-modal-autofocus={!configured || undefined} required /></Field>
        <Field label={t("Confirm manager PIN")}><input type="password" name="repeat" inputMode="numeric"
          autoComplete="new-password" pattern="[0-9]{6}" maxLength={6} required /></Field>
      </>}
      {error && <p role="alert" className="notice warning">{t(error)}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" disabled={busy} onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="button primary" disabled={busy}>{t(busy ? "Checking PIN…" : manage ? "Save PIN" : "Unlock POS")}</button>
      </div>
    </form>
  </Modal>;
}
