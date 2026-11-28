"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { RotateCcw, Store } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Field, Modal, PageHeading, Panel } from "@/components/ui";
import { WorkspaceTools } from "@/components/workspace";
import { demo, zones } from "@/lib/demo";
import { useLanguage } from "@/lib/language";
import { localImageAccept, prepareLocalImage } from "@/lib/local-image";
import { getSupabaseClient } from "@/lib/supabase";
import styles from "./settings.module.css";
import { AuthAccountPanel } from "@/components/auth-account-panel";

export function Settings() {
  const { formatDate, t } = useLanguage();
  const { state, update, notify, reset } = useDemo();
  const [confirm, setConfirm] = useState(false);
  const { profile, assumptions } = state;

  return <>
    <PageHeading title={t("Settings")} description={t("Manage this restaurant workspace and its operating assumptions.")} />
    <Panel title={t("Account")}><AuthAccountPanel /></Panel>
    <div className="settings-grid">
      <RestaurantProfileForm key={JSON.stringify(profile)} profile={profile} />
      <Panel title={t("Operating assumptions")} description={t("Used in pricing, promotion checks, and stock capacity.")}>
        <StoreOverheadForm />
        <form className="form-stack panel-form" key={JSON.stringify(assumptions)} onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const next = {
            foodCostLimit: Number(form.get("foodCost")), minimumPromoMargin: Number(form.get("promoMargin")),
            capacities: { Chilled: Number(form.get("Chilled")), Dry: Number(form.get("Dry")), Frozen: Number(form.get("Frozen")) },
          };
          update(previous => ({ ...previous, assumptions: { ...previous.assumptions, ...next } }));
          notify("Operating assumptions saved.");
        }}>
          <div className="field-grid">
            <Field label={t("Food cost ceiling (%)")}><input type="number" name="foodCost" min="1" max="100" step="0.1" defaultValue={assumptions.foodCostLimit} required /></Field>
            <Field label={t("Minimum promo margin (%)")}><input type="number" name="promoMargin" min="0" max="100" step="0.1" defaultValue={assumptions.minimumPromoMargin} required /></Field>
          </div>
          <fieldset className="capacity-fields">
            <legend>{t("Storage capacity (m²)")}</legend>
            <div className="field-grid three">{zones.map(zone => <Field key={zone} label={t(zone)}>
              <input type="number" name={zone} min="0.01" max="1000" step="0.01" defaultValue={assumptions.capacities[zone]} required />
            </Field>)}</div>
          </fieldset>
          <div className="form-end"><button type="submit" className="button primary">{t("Save assumptions")}</button></div>
        </form>
      </Panel>
    </div>
    <div className="settings-grid section-gap">
      <Panel title={t("Workspace tools")}><WorkspaceTools /></Panel>
      <Panel title={t("Demo data")} description={t("Sample reporting date · {1}", formatDate(demo.asOf, true))}>
        <div className="form-stack panel-form">
          <p className="panel-copy">{t("Your changes are saved in this browser. Resetting restores the original sample data.")}</p>
          <div className="form-end"><button type="button" className="button" onClick={() => setConfirm(true)}><RotateCcw size={16} />{t("Reset demo")}</button></div>
        </div>
      </Panel>
    </div>
    {confirm && <Modal title={t("Reset demo data?")} description={t("This will remove local changes to pricing, stock, campaigns, and settings.")} onClose={() => setConfirm(false)}>
      <div className="dialog-actions"><button type="button" className="button" onClick={() => setConfirm(false)}>{t("Cancel")}</button><button type="button" className="button primary" onClick={() => { reset(); setConfirm(false); }}>{t("Restore sample data")}</button></div>
    </Modal>}
  </>;
}

function StoreOverheadForm() {
  const { t } = useLanguage();
  const { notify } = useDemo();
  const [userId, setUserId] = useState<string | null>();
  const [multiplier, setMultiplier] = useState<number>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    try {
      const { data: { subscription } } = getSupabaseClient().auth.onAuthStateChange((_event, session) => {
        setUserId(session?.user.id ?? null);
      });
      return () => subscription.unsubscribe();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the store overhead multiplier.");
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setMultiplier(undefined);
    setError("");
    async function load() {
      try {
        const { data, error } = await getSupabaseClient().rpc("sales_read_overhead");
        if (error) throw new Error(error.message);
        if (typeof data !== "number") throw new Error("Could not load the store overhead multiplier.");
        if (active) setMultiplier(data);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load the store overhead multiplier.");
      }
    }
    void load();
    return () => { active = false; };
  }, [userId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !userId) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      const { data, error } = await getSupabaseClient().rpc("sales_save_overhead", {
        new_multiplier: Number(form.get("overhead")),
      });
      if (error) throw new Error(error.message);
      if (typeof data !== "number") throw new Error("Could not save the store overhead multiplier.");
      setMultiplier(data);
      notify("Store overhead multiplier saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the store overhead multiplier.");
    } finally {
      setSaving(false);
    }
  }

  if (userId === null) return <div className="panel-form">
    <Link href="/menu/">{t("Sign in to change the store overhead multiplier.")}</Link>
  </div>;

  return <form className="form-stack panel-form" onSubmit={save}>
    {error && <p className="notice warning" role="alert">{t(error)}</p>}
    {multiplier === undefined ? (!error && <p role="status">{t("Loading Supabase records…")}</p>) : <>
      <Field label={t("Overhead multiplier")} hint={t("Saved in Supabase and applied to the recipe ingredient cost.")}>
        <input key={multiplier} type="number" name="overhead" min="1" max="3" step="0.01" defaultValue={multiplier} disabled={saving} required />
      </Field>
      <div className="form-end"><button type="submit" className="button primary" disabled={saving}>{t("Save overhead multiplier")}</button></div>
    </>}
  </form>;
}

function RestaurantProfileForm({ profile }: { profile: typeof demo.profile }) {
  const { t } = useLanguage();
  const { update, notify } = useDemo();
  const [picture, setPicture] = useState(profile.picture);
  const [preparing, setPreparing] = useState(false);
  const [pictureError, setPictureError] = useState("");

  async function selectPicture(file: File) {
    setPreparing(true);
    setPictureError("");
    try {
      setPicture(await prepareLocalImage(file, [384, 256, 192], 120_000));
    } catch (error) {
      setPictureError(error instanceof Error && !(error instanceof DOMException) ? error.message : "This image could not be opened.");
    } finally {
      setPreparing(false);
    }
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preparing) return;
    const form = new FormData(event.currentTarget);
    const next = {
      store: String(form.get("store") ?? "").trim(),
      name: String(form.get("name") ?? "").trim(),
      role: String(form.get("role") ?? "").trim(),
      email: String(form.get("email") ?? "").trim(),
      phone: String(form.get("phone") ?? "").trim(),
      address: String(form.get("address") ?? "").trim(),
      picture,
    };
    if (!next.store || !next.name || !next.role) {
      notify("Enter the restaurant name, display name, and role.", "warning");
      return;
    }
    update(previous => ({ ...previous, profile: { ...previous.profile, ...next } }));
    notify("Profile settings saved.");
  }

  return <Panel title="Restaurant profile" description="Edit your restaurant details and workspace labels.">
    <form className="form-stack panel-form" onSubmit={saveProfile}>
      <div className={styles.pictureField}>
        <span className={styles.picturePreview}>
          {picture ? <img src={picture} alt={t("Profile picture preview")} width={64} height={64} /> : <Store size={24} aria-hidden="true" />}
        </span>
        <div className={styles.pictureControls}>
          <Field label="Profile picture" hint="JPG, PNG, or WebP. The image stays in this browser.">
            <input type="file" aria-label={t("Profile picture")} accept={localImageAccept} disabled={preparing} onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void selectPicture(file);
            }} />
          </Field>
          {picture && <button type="button" className="button compact" disabled={preparing} onClick={() => {
            setPicture("");
            setPictureError("");
          }}>{t("Remove picture")}</button>}
        </div>
      </div>
      {preparing && <p className="form-hint" role="status">{t("Preparing image…")}</p>}
      {pictureError && <p className="notice warning" role="alert">{t(pictureError)}</p>}
      <Field label="Restaurant name"><input name="store" autoComplete="organization" required maxLength={50} defaultValue={profile.store} /></Field>
      <div className="field-grid">
        <Field label="Display name"><input name="name" autoComplete="name" required maxLength={40} defaultValue={profile.name} /></Field>
        <Field label="Role"><input name="role" autoComplete="organization-title" required maxLength={40} defaultValue={profile.role} /></Field>
      </div>
      <div className="field-grid">
        <Field label="Restaurant email"><input name="email" type="email" autoComplete="email" maxLength={254} defaultValue={profile.email} /></Field>
        <Field label="Restaurant phone"><input name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={profile.phone} /></Field>
      </div>
      <Field label="Restaurant address"><textarea name="address" aria-label={t("Restaurant address")} autoComplete="street-address" rows={2} maxLength={300} defaultValue={profile.address} /></Field>
      <div className="form-end"><button type="submit" className="button primary" disabled={preparing}>{t("Save profile")}</button></div>
    </form>
  </Panel>;
}
