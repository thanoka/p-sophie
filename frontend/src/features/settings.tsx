"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Field, Modal, PageHeading, Panel } from "@/components/ui";
import { WorkspaceTools } from "@/components/workspace";
import { demo, zones } from "@/lib/demo";
import { AuthAccountPanel } from "@/components/auth-account-panel";
import { useLanguage } from "@/lib/language";

export function Settings() {
  const { formatDate, t } = useLanguage();
  const { state, update, notify, reset } = useDemo();
  const [confirm, setConfirm] = useState(false);
  const { profile, assumptions } = state;

  return <>
    <PageHeading title={t("Settings")} description={t("Manage this restaurant workspace and its operating assumptions.")} />
    <Panel title={t("Account")}><AuthAccountPanel /></Panel>
    <div className="settings-grid">
      <Panel title={t("Restaurant profile")} description={t("Name and labels shown in the workspace.")}>
        <form className="form-stack panel-form" key={JSON.stringify(profile)} onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const name = String(form.get("name")).trim();
          const role = String(form.get("role")).trim();
          const store = String(form.get("store")).trim();
          if (!name || !role || !store) {
            notify("Enter a value in each profile field.", "warning");
            return;
          }
          update(previous => ({ ...previous, profile: { name, role, store } }));
          notify("Profile settings saved.");
        }}>
          <Field label={t("Restaurant name")}><input name="store" required maxLength={50} defaultValue={profile.store} /></Field>
          <Field label={t("Display name")}><input name="name" required maxLength={40} defaultValue={profile.name} /></Field>
          <Field label={t("Role")}><input name="role" required maxLength={40} defaultValue={profile.role} /></Field>
          <div className="form-end"><button type="submit" className="button primary">{t("Save profile")}</button></div>
        </form>
      </Panel>
      <Panel title={t("Operating assumptions")} description={t("Used in pricing, promotion checks, and stock capacity.")}>
        <form className="form-stack panel-form" key={JSON.stringify(assumptions)} onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const next = {
            overhead: Number(form.get("overhead")), foodCostLimit: Number(form.get("foodCost")), minimumPromoMargin: Number(form.get("promoMargin")),
            capacities: { Chilled: Number(form.get("Chilled")), Dry: Number(form.get("Dry")), Frozen: Number(form.get("Frozen")) },
          };
          update(previous => ({ ...previous, assumptions: next }));
          notify("Operating assumptions saved.");
        }}>
          <Field label={t("Overhead multiplier")} hint={t("Applied to the recipe ingredient cost.")}>
            <input type="number" name="overhead" min="1" max="3" step="0.01" defaultValue={assumptions.overhead} required />
          </Field>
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
