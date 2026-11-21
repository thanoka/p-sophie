"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Download, Pause, Play, Plus, Search, X } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, Field, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { addDays, campaignEconomics, campaignSchedule, campaignStatus, demo, downloadFeatures, money, number, percent, round, total, type Campaign, type DiscountType } from "@/lib/demo";
import { postedSales, withinCampaign } from "@/lib/pos";
import { preparePromotionImage, promotionImage } from "@/lib/promotion-image";
import styles from "./promotions.module.css";
import { useLanguage, type Translate } from "@/lib/language";

const campaignPrefix = "#campaign-";
const statusOptions = ["Active", "Coming soon", "Pending", "Inactive", "Deleted"] as const;

export function Promotions() {
  const { formatRange, t } = useLanguage();
  const { state } = useDemo();
  const [hash, setHash] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const creating = hash === "#new-promotion";
  const campaign = hash.startsWith(campaignPrefix) ? state.campaigns.find(item => hash === campaignPrefix + item.id) : undefined;
  const active = state.campaigns.filter(item => campaignStatus(item) === "Active");
  const matching = state.campaigns.filter(item => (statusFilter === "all" || campaignStatus(item) === statusFilter) &&
    item.name.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    function reveal() {
      setHash(window.location.hash);
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  if (creating || campaign) return <PromotionEditor key={campaign?.id ?? "new"} campaign={campaign} />;
  return <div id="promotions" className={styles.workspace}>
    <PageHeading title={t("Promotions")} description={t("Manage active offers and plan upcoming campaigns.")} actions={<>
        <Link href="/promotions/calendar/" className="button"><CalendarDays size={17} aria-hidden="true" />{t("Calendar")}</Link>
        <a className="button primary" href="#new-promotion"><Plus size={17} aria-hidden="true" />{t("Create promotion")}</a>
    </>} />
    <PromotionCarousel campaigns={active} />
    <Panel title={t("Promotion list")}>
      <div className="filter-bar panel-filters">
        <div className="search-field"><Search size={16} aria-hidden="true" /><input type="search" aria-label={t("Search promotions")} placeholder={t("Search promotions")} value={query} onChange={event => setQuery(event.target.value)} /></div>
        <Select aria-label={t("Promotion status")} value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
          <option value="all">{t("All statuses")}</option>{statusOptions.map(status => <option key={status} value={status}>{t(status)}</option>)}
        </Select>
      </div>
      {matching.length ? <TableScroll label={t("Promotion list table")}><table className={styles.promotionTable}>
        <thead><tr><th scope="col">{t("Promotion")}</th><th scope="col">{t("Status")}</th><th scope="col">{t("Dates")}</th><th scope="col" className="numeric">{t("Discount")}</th><th scope="col" className="numeric">{t("Menu items")}</th><th scope="col"><span className="sr-only">{t("Action")}</span></th></tr></thead>
        <tbody>{matching.map(item => <tr key={item.id} className={styles.tableRow}>
          <td><a className={styles.promotionLink} href={campaignPrefix + item.id}><img src={promotionImage(item)} alt="" width={44} height={34} />
            <span>{item.name}<small className={styles.promotionMeta}>{formatRange(item.start, item.end)}</small></span>
          </a></td>
          <td><PromotionBadge campaign={item} /></td><td><span className="stacked-data">{formatRange(item.start, item.end)}<small className="flow-added">{campaignSchedule(item, t("All day"))}</small></span></td>
          <td className="numeric">{discountLabel(item, t)}</td><td className="numeric">{item.menuIds.length}</td>
          <td className={styles.openCell}>{t("Open")}</td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message={t("No promotions match your filters.")} />}
    </Panel>
  </div>;
}

function PromotionBadge({ campaign }: { campaign: Campaign }) {
  const { t } = useLanguage();
  const status = campaignStatus(campaign);
  const tone = status === "Active" ? "green" : status === "Coming soon" || status === "Pending" ? "info" : status === "Deleted" ? "red" : "neutral";
  return <Badge tone={tone}>{t(status === "Pending" ? "Pending approval" : status)}</Badge>;
}

function discountLabel({ discount, discountType }: Pick<Campaign, "discount" | "discountType">, t: Translate) {
  const value = discountType === "amount" ? money(discount, Number.isInteger(discount) ? 0 : 2) : `${number(discount, 1)}%`;
  return t("{1} off", value);
}

function PromotionCarousel({ campaigns }: { campaigns: Campaign[] }) {
  const { formatRange, t } = useLanguage();
  const [position, setPosition] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [motion, setMotion] = useState(false);
  const count = campaigns.length;
  const index = count ? position % count : 0;
  const rotating = count > 1 && motion && !paused && !hovered;

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    function syncMotion() { setMotion(!preference.matches); }
    syncMotion();
    preference.addEventListener("change", syncMotion);
    return () => preference.removeEventListener("change", syncMotion);
  }, []);

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => setPosition(previous => (previous + 1) % count), 5500);
    return () => window.clearInterval(timer);
  }, [count, rotating]);

  if (!count) return <Panel title={t("Active promotions")}><Empty message={t("There are no active promotions for the demo date.")} /></Panel>;

  function move(step: number) {
    setPosition(previous => (previous % count + step + count) % count);
  }

  return <section className={styles.carousel} aria-label={t("Active promotions")} aria-roledescription={t("carousel")}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
    <div className={styles.slides} aria-live={rotating ? "off" : "polite"}>
      <div className={styles.track} style={{ transform: `translateX(-${index * 100}%)` }}>
        {campaigns.map((campaign, i) => <div className={styles.hero} key={campaign.id} aria-hidden={i !== index} inert={i !== index}>
          <img src={promotionImage(campaign)} alt="" width={680} height={452} />
          <div className={styles.heroCopy}>
            <PromotionBadge campaign={campaign} />
            <h2>{campaign.name}</h2>
            <p><strong>{discountLabel(campaign, t)}</strong> · {campaign.menuIds.length} {t(campaign.menuIds.length === 1 ? "menu item" : "menu items")}</p>
            <span className={styles.heroDate}><CalendarDays size={15} aria-hidden="true" />{formatRange(campaign.start, campaign.end)}</span>
            <a className="button compact" href={campaignPrefix + campaign.id} onFocus={() => setPaused(true)}>{t("View promotion")}</a>
          </div>
        </div>)}
      </div>
    </div>
    {count > 1 && <div className={styles.carouselControls}>
      <button type="button" className="icon-button" aria-label={t("Previous promotion")} onClick={() => { setPaused(true); move(-1); }}><ChevronLeft size={20} aria-hidden="true" /></button>
      <span aria-label={t("Promotion {1} of {2}", index + 1, count)}>{index + 1} / {count}</span>
      <button type="button" className="icon-button" aria-label={t("Next promotion")} onClick={() => { setPaused(true); move(1); }}><ChevronRight size={20} aria-hidden="true" /></button>
      {motion && <button type="button" className="icon-button" aria-label={paused ? t("Play slideshow") : t("Pause slideshow")} onClick={() => setPaused(value => !value)}>
        {paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}
      </button>}
    </div>}
  </section>;
}

function ScenarioResults({ result }: { result: ReturnType<typeof campaignEconomics> }) {
  const { t } = useLanguage();
  const { state } = useDemo();
  return <>
    <div className="detail-box">
      <div><span>{t("Regular price")}</span><strong>{money(result.regularPrice)}</strong></div>
      <div><span>{t("Offer price")}</span><strong>{money(result.price)}</strong></div>
      <div><span>{t("Profit per offer")}</span><strong>{money(result.profit)}</strong></div>
      <div><span>{t("Regular margin")}</span><strong>{percent(result.regularMargin)}</strong></div>
      <div><span>{t("Offer margin")}</span><strong className={result.margin < state.assumptions.minimumPromoMargin ? "negative" : "positive"}>{percent(result.margin)}</strong></div>
      <div><span>{t("Offer food cost")}</span><strong className={result.foodCost > state.assumptions.foodCostLimit ? "negative" : "positive"}>{percent(result.foodCost)}</strong></div>
    </div>
    <p className={result.eligible ? "notice" : "notice warning"}>{result.eligible ?
      t("Meets the {1} minimum margin and {2} food cost ceiling.", percent(state.assumptions.minimumPromoMargin), percent(state.assumptions.foodCostLimit)) :
      t("Outside pricing limits. Required margin is at least {1} and food cost at most {2}.", percent(state.assumptions.minimumPromoMargin), percent(state.assumptions.foodCostLimit))}
      {result.extraVolume !== null && t(" To match regular profit, sales volume would need to rise by {1}.", percent(result.extraVolume))}</p>
  </>;
}

function PromotionEditor({ campaign }: { campaign?: Campaign }) {
  const { t } = useLanguage();
  const { state, update, notify } = useDemo();
  const heading = useRef<HTMLHeadingElement>(null);
  const [name, setName] = useState(campaign?.name ?? "");
  const [note, setNote] = useState(campaign?.note ?? "");
  const [menuIds, setMenuIds] = useState(campaign?.menuIds ?? []);
  const [scope, setScope] = useState<"selected" | "all">("selected");
  const [candidate, setCandidate] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>(campaign?.discountType ?? "percent");
  const [discountPercent, setDiscountPercent] = useState(String(campaign?.discountType === "amount" ? 10 : campaign?.discount ?? 10));
  const [discountAmount, setDiscountAmount] = useState(campaign?.discountType === "amount" ? String(campaign.discount) : "");
  const [start, setStart] = useState(campaign?.start ?? demo.asOf);
  const [end, setEnd] = useState(campaign?.end ?? addDays(demo.asOf, 7));
  const [startTime, setStartTime] = useState(campaign?.startTime ?? "");
  const [endTime, setEndTime] = useState(campaign?.endTime ?? "");
  const [occasion, setOccasion] = useState(campaign?.occasion ?? "");
  const [image, setImage] = useState(campaign?.image);
  const [imageError, setImageError] = useState("");
  const [uploading, setUploading] = useState(false);
  const deleted = campaign?.status === "Deleted";
  const minDate = campaign && campaign.start < demo.asOf ? campaign.start : demo.asOf;
  const amountOff = discountType === "amount";
  const discount = amountOff ? discountAmount : discountPercent;
  const value = Number(discount);
  const validValue = discount !== "" && Number.isFinite(value) && value >= 0 && (amountOff || value <= 95);
  const selected = state.menu.filter(item => scope === "all" || menuIds.includes(item.id));
  const available = state.menu.filter(item => !menuIds.includes(item.id));
  const economics = campaignEconomics(selected, state.ingredients, state.assumptions, validValue ? value : 0, discountType);
  const exceedsTotal = amountOff && validValue && selected.length > 0 && economics.price === 0;
  const changesOffer = campaign && (value !== campaign.discount || discountType !== (campaign.discountType ?? "percent") || selected.length !== campaign.menuIds.length ||
    selected.some(item => !campaign.menuIds.includes(item.id)));
  const outsideLimits = campaign?.status === "Approved" && changesOffer && !economics.eligible;
  const validHours = (!startTime && !endTime) || Boolean(startTime && endTime && startTime < endTime);
  const unsaved = Boolean(campaign && (changesOffer || name.trim() !== campaign.name || note.trim() !== campaign.note ||
    start !== campaign.start || end !== campaign.end || image !== campaign.image || startTime !== (campaign.startTime ?? "") ||
    endTime !== (campaign.endTime ?? "") || occasion.trim() !== (campaign.occasion ?? "")));
  const valid = Boolean(!deleted && !uploading && name.trim() && validValue && !exceedsTotal && selected.length && (scope === "all" || !candidate) &&
    start >= minDate && end >= start && validHours && !outsideLimits);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);

  async function uploadPhoto(file: File) {
    setImageError("");
    setUploading(true);
    try {
      const photo = await preparePromotionImage(file);
      const stored = state.campaigns
        .filter(item => item.id !== campaign?.id && item.image?.startsWith("data:image/"))
        .reduce((size, item) => size + (item.image?.length ?? 0), 0);
      if (stored + photo.length > 2_500_000) {
        setImageError("Promotion photos are using all the image storage in this browser. Remove a saved photo to add another.");
        return;
      }
      setImage(photo);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "This image could not be opened.");
    } finally {
      setUploading(false);
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    const record: Campaign = {
      id: campaign?.id ?? `CP-${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(), menuIds: selected.map(item => item.id), discount: amountOff ? round(value) : value, discountType, start, end,
      startTime: startTime || undefined, endTime: endTime || undefined, occasion: occasion.trim() || undefined,
      status: campaign?.status ?? "Pending", note: note.trim(), image,
    };
    update(previous => ({
      ...previous,
      campaigns: campaign ? previous.campaigns.map(item => item.id === campaign.id ? record : item) : [record, ...previous.campaigns],
    }));
    notify(campaign ? "Promotion updated." : "Promotion created and ready for review.");
    if (!campaign) window.location.hash = campaignPrefix + record.id;
  }

  return <div className={styles.workspace}>
    <a className={`button compact ${styles.backLink}`} href="#promotions">{t("Back to promotions")}</a>
    <div className={styles.heading}>
      <h1 ref={heading} tabIndex={-1}>{campaign?.name ?? t("Create promotion")}</h1>
      {campaign && <PromotionBadge campaign={campaign} />}
    </div>
    <form className={styles.editor} onSubmit={save}>
      <Panel title={t("Promotion details")} description={t("Choose the dishes, discount, and promotion dates.")}>
        <fieldset className={`form-stack ${styles.editorFields}`} disabled={deleted}>
          <Field label={t("Promotion name")}><input value={name} maxLength={60} onChange={event => setName(event.target.value)} required /></Field>
          <Field label={t("Description (optional)")}><textarea maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></Field>
          <Field label={t("Applies to")}><Select value={scope} onChange={event => setScope(event.target.value === "all" ? "all" : "selected")}>
            <option value="selected">{t("Selected menu items")}</option><option value="all">{t("All menu items")}</option>
          </Select></Field>
          {scope === "selected" && <fieldset className={styles.itemPicker}>
            <legend>{t("Menu items")}</legend>
            <div className={styles.itemPickerControls}>
              <Select aria-label={t("Choose a dish for the promotion")} value={candidate} disabled={!available.length} onChange={event => setCandidate(event.target.value)}>
                <option value="">{available.length ? t("Choose a dish") : t("All dishes added")}</option>
                {available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
              <button type="button" className="button" disabled={!candidate} onClick={() => {
                setMenuIds(previous => [...previous, candidate]);
                setCandidate("");
              }}><Plus size={15} aria-hidden="true" />{t("Add dish")}</button>
            </div>
            {selected.length > 0 && <ul className={styles.selectedDishes}>
              {selected.map(item => <li key={item.id}>{item.name}
                <button type="button" className="icon-button" aria-label={t("Remove {1}", item.name)} onClick={() => setMenuIds(previous => previous.filter(id => id !== item.id))}><X size={14} aria-hidden="true" /></button>
              </li>)}
            </ul>}
          </fieldset>}
          <div className="field-grid">
            <Field label={t("Discount type")}><Select value={discountType} onChange={event => setDiscountType(event.target.value === "amount" ? "amount" : "percent")}>
              <option value="percent">{t("Percentage off")}</option><option value="amount">{t("Amount off")}</option>
            </Select></Field>
            <Field label={amountOff ? t("Amount off (USD)") : t("Discount (%)")} hint={amountOff ? t("Subtracted once from the offer total.") : undefined}>
              <input type="number" min="0" max={amountOff ? undefined : 95} step={amountOff ? ".01" : ".1"} required value={discount}
                onChange={event => (amountOff ? setDiscountAmount : setDiscountPercent)(event.target.value)} />
            </Field>
          </div>
          {exceedsTotal && <p className="notice warning">{t("The discount must be less than the")} {money(economics.regularPrice)} {t("offer total.")}</p>}
          <div className="field-grid">
            <Field label={t("Start date")}><input type="date" min={minDate} required value={start} onChange={event => {
              setStart(event.target.value);
              if (event.target.value > end) setEnd(event.target.value);
            }} /></Field>
            <Field label={t("End date")}><input type="date" min={start || minDate} required value={end} onChange={event => setEnd(event.target.value)} /></Field>
          </div>
          <div className="field-grid">
            <Field className="flow-added" label={t("Daily start time")} hint={t("Leave both times blank for an all-day offer.")}><input type="time" value={startTime} onChange={event => setStartTime(event.target.value)} /></Field>
            <Field className="flow-added" label={t("Daily end time")}><input type="time" value={endTime} onChange={event => setEndTime(event.target.value)} /></Field>
          </div>
          {!validHours && <p className="notice warning">{t("Enter both times with the end later than the start.")}</p>}
          <Field className="flow-added" label={t("Holiday or occasion (optional)")}><input value={occasion} maxLength={80} onChange={event => setOccasion(event.target.value)} /></Field>
          {selected.length > 0 && validValue && !exceedsTotal && <details className={styles.preview}>
            <summary>{t("Offer preview")} <span>{money(economics.price)} · {percent(economics.margin)} {t("margin")}</span></summary>
            <ScenarioResults result={economics} />
          </details>}
          {outsideLimits && !exceedsTotal && <p className="notice warning">{t("Adjust the offer to meet your margin and food cost limits before saving.")}</p>}
          {selected.length > 0 && validValue && !exceedsTotal && <ul className={styles.offerItems} aria-label={t("Prices for promotion items")}>{selected.map((item, index) => {
            const line = economics.itemPrices[index];
            return <li key={item.id}><Link className="table-link" href={`/menu/#menu-${item.id}`}>{item.name}</Link>
              <span><s>{money(line.regularPrice)}</s> <strong>{money(line.price)}</strong></span></li>;
          })}</ul>}
        </fieldset>
      </Panel>
      <aside className={styles.editorSide}>
        <Panel title={t("Promotion image")}>
          <div className={styles.editorFields}>
            <img className={styles.imagePreview} src={promotionImage({ image, menuIds: selected.map(item => item.id) })} alt={t("Promotion banner preview")} width={680} height={452} />
            {!deleted && <>
              <Field label={t("Upload promotion image")} hint={t("JPG, PNG, or WebP. The image stays in this browser.")}>
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void uploadPhoto(file);
                }} />
              </Field>
              {uploading && <p role="status" className="form-hint">{t("Preparing image…")}</p>}
              {imageError && <p role="alert" className="notice warning">{t(imageError)}</p>}
              {image && <button type="button" className="button compact" disabled={uploading} onClick={() => { setImage(undefined); setImageError(""); }}>
                {t("Use menu photo")}
              </button>}
            </>}
          </div>
        </Panel>
        {campaign && <PromotionActions campaign={campaign} unsaved={unsaved}
          onDecision={entry => setNote(previous => [previous, entry].filter(Boolean).join("\n"))} />}
      </aside>
      {!deleted && <div className={`form-end ${styles.editorFooter}`}>
        <button type="submit" className="button primary" disabled={!valid}>{campaign ? t("Save changes") : t("Create promotion")}</button>
      </div>}
    </form>
    {campaign && <PromotionSales campaign={campaign} />}
  </div>;
}

function PromotionSales({ campaign }: { campaign: Campaign }) {
  const { t } = useLanguage();
  const { state } = useDemo();
  const linked = postedSales(state.sales.filter(line => line.promotionId === campaign.id));
  const outside = linked.filter(line => !withinCampaign(line, campaign)).length;
  const units = total(linked.map(line => line.units));
  const sales = round(total(linked.map(line => line.net)));
  const discount = round(total(linked.map(line => line.netDiscount)));
  const meals = state.menu.filter(item => campaign.menuIds.includes(item.id));
  const offer = campaignEconomics(meals, state.ingredients, state.assumptions, campaign.discount, campaign.discountType);

  function exportFeatures() {
    downloadFeatures("promotion", ["promotion_id", "start_date", "end_date", "daily_start", "daily_end", "occasion", "menu_ids",
      "status", "discount_type", "discount_value", "offer_price_usd", "offer_margin_percent", "pos_lines", "pos_net_units", "pos_net_sales_usd",
      "pos_net_discount_usd", "lines_outside_current_rules"], [[campaign.id, campaign.start, campaign.end,
      campaign.startTime ?? "", campaign.endTime ?? "", campaign.occasion ?? "", campaign.menuIds.join("|"), campaign.status,
      campaign.discountType ?? "percent", campaign.discount, offer.price, round(offer.margin), linked.length, units, sales, discount, outside]]);
  }

  return <Panel className="flow-added" title={t("Promotion sales")} description={t("POS promotion ID {1} · {2}", campaign.id, campaignSchedule(campaign, t("All day")))}
    actions={<button type="button" className="button" onClick={exportFeatures}><Download size={16} aria-hidden="true" />{t("Export promotion features")}</button>}>
    <div className="panel-form form-stack">
      {linked.length ? <div className="detail-box">
        <div><span>{t("Posted lines")}</span><strong>{number(linked.length)}</strong></div>
        <div><span>{t("Net units")}</span><strong>{number(units)}</strong></div>
        <div><span>{t("Net sales")}</span><strong>{money(sales)}</strong></div>
        <div><span>{t("Net discount")}</span><strong>{money(discount)}</strong></div>
      </div> : <p className="form-hint">{t("No paid or refunded POS lines use this promotion ID.")}</p>}
      {outside > 0 && <p className="notice warning">{number(outside)} {t("linked lines fall outside the saved dates, hours, or menu items. They remain in the totals.")}</p>}
      <div><Link className="button compact" href="/pos/">{t("Open POS sales")}</Link></div>
    </div>
  </Panel>;
}

function PromotionActions({ campaign, unsaved, onDecision }: { campaign: Campaign; unsaved: boolean; onDecision: (entry: string) => void }) {
  const { formatDate, t } = useLanguage();
  const { state, update, notify } = useDemo();
  const [reason, setReason] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const status = campaignStatus(campaign);
  const pending = status === "Pending";
  const live = status === "Active" || status === "Coming soon";
  const selected = state.menu.filter(item => campaign.menuIds.includes(item.id));
  const report = campaignEconomics(selected, state.ingredients, state.assumptions, campaign.discount, campaign.discountType);
  const canActivate = !unsaved && report.eligible && campaign.end >= demo.asOf;
  const activationHint = unsaved ? "Save changes before activating." : campaign.end < demo.asOf ? "Save a new date range before activating." :
    !report.eligible ? "The saved offer must meet your margin and food cost limits." : "";

  function changeStatus(nextStatus: Campaign["status"], message: string) {
    const entry = pending && nextStatus !== "Deleted" ? `${nextStatus} · ${formatDate(demo.asOf, true)}: ${reason.trim()}` : "";
    update(previous => ({ ...previous, campaigns: previous.campaigns.map(item => item.id === campaign.id ? {
      ...item, status: nextStatus,
      note: entry ? [item.note, entry].filter(Boolean).join("\n") : item.note,
    } : item) }));
    if (entry) onDecision(entry);
    setConfirmDelete(false);
    setReason("");
    notify(message);
  }

  return <Panel title={t("Status")} actions={<PromotionBadge campaign={campaign} />}>
    <div className={`form-stack ${styles.editorFields}`}>
      {pending && <Field label={t("Manager decision reason")}><textarea value={reason} maxLength={240} onChange={event => setReason(event.target.value)} /></Field>}
      {status === "Deleted" ? <button type="button" className="button" onClick={() => changeStatus("Inactive", "Promotion restored as inactive.")}>{t("Restore as inactive")}</button> :
        <div className={styles.statusActions}>
          {pending && <>
            <button type="button" className="button primary" disabled={!reason.trim() || !canActivate}
              onClick={() => changeStatus("Approved", "Promotion approved.")}>{t("Approve promotion")}</button>
            <button type="button" className="button" disabled={!reason.trim()} onClick={() => changeStatus("Rejected", "Promotion rejected.")}>{t("Reject")}</button>
          </>}
          {live && <button type="button" className="button" onClick={() => changeStatus("Inactive", "Promotion set to inactive.")}>{t("Set inactive")}</button>}
          {status === "Inactive" && <button type="button" className="button primary" disabled={!canActivate}
            onClick={() => changeStatus("Approved", "Promotion activated.")}>{t("Activate promotion")}</button>}
          {!confirmDelete && <button type="button" className={`button ${styles.deleteAction}`} onClick={() => setConfirmDelete(true)}>{t("Delete promotion")}</button>}
        </div>}
      {(pending || status === "Inactive") && activationHint && <p className="form-hint">{t(activationHint)}</p>}
      {confirmDelete && <div className={styles.deleteConfirm} role="group" aria-label={t("Confirm deletion")}>
        <p><strong>{t("Delete this promotion?")}</strong> {t("It will move to Deleted in the promotion list.")}</p>
        <div className={styles.statusActions}>
          <button type="button" className="button" onClick={() => setConfirmDelete(false)}>{t("Cancel")}</button>
          <button type="button" className={`button ${styles.deleteButton}`} onClick={() => changeStatus("Deleted", "Promotion moved to Deleted.")}>{t("Confirm deletion")}</button>
        </div>
      </div>}
    </div>
  </Panel>;
}
