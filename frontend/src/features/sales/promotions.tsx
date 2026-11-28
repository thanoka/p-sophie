"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Download, Pause, Play, Plus, Search, X } from "lucide-react";
import { useSales } from "@/features/sales/sales-provider";
import { Badge, Empty, Field, PageHeading, Panel, Select, TableScroll } from "@/components/ui";
import { addDays, campaignEconomics, campaignSchedule, campaignStatus, downloadFeatures, isDate, money, number, percent, round, total, type Campaign, type DiscountType, type MenuItem } from "@/lib/demo";
import { localImageAccept } from "@/lib/local-image";
import { campaignStatusAt, postedSales, withinCampaign } from "@/lib/pos";
import { preparePromotionImage, promotionImage } from "@/lib/promotion-image";
import styles from "./promotions.module.css";
import { useLanguage, type Translate } from "@/lib/language";

const campaignPrefix = "#campaign-";
const promotionTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const statusOptions = ["Active", "Coming soon", "Pending", "Outside promotion hours", "Inactive", "Deleted"] as const;
const festivalSelectionHint = "Choose a festival from the calendar or select No festival.";

export function Promotions() {
  const { formatRange, t } = useLanguage();
  const { state, bangkokTime } = useSales();
  const [hash, setHash] = useState("");
  const [calendarDate, setCalendarDate] = useState<string>();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const creating = hash === "#new-promotion";
  const campaign = hash.startsWith(campaignPrefix) ? state.campaigns.find(item => hash === campaignPrefix + item.id) : undefined;
  const active = state.campaigns.filter(item => campaignStatusAt(item, bangkokTime) === "Active");
  const matching = state.campaigns.filter(item => (statusFilter === "all" || campaignStatusAt(item, bangkokTime) === statusFilter) &&
    item.name.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    function reveal() {
      setHash(window.location.hash);
      const date = new URLSearchParams(window.location.search).get("calendarDate");
      setCalendarDate(date && isDate(date) ? date : undefined);
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);

  if (creating || campaign) return <PromotionEditor key={campaign?.id ?? calendarDate ?? "new"}
    campaign={campaign} calendarDate={creating ? calendarDate : undefined} />;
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
          <option value="all">{t("All statuses")}</option>{statusOptions.map(status => <option key={status} value={status}>{t(status === "Pending" ? "Not active yet" : status)}</option>)}
        </Select>
      </div>
      {matching.length ? <TableScroll label={t("Promotion list table")}><table className={styles.promotionTable}>
        <thead><tr><th scope="col">{t("Promotion")}</th><th scope="col">{t("Status")}</th><th scope="col">{t("Dates")}</th><th scope="col" className="numeric">{t("Discount")}</th><th scope="col" className="numeric">{t("Menu items")}</th><th scope="col"><span className="sr-only">{t("Action")}</span></th></tr></thead>
        <tbody>{matching.map(item => <tr key={item.id} className={styles.tableRow}>
          <td><a className={styles.promotionLink} href={campaignPrefix + item.id}><img src={promotionImage(item)} alt="" width={44} height={34} />
            <span>{item.name}<small className={styles.promotionMeta}>{formatRange(item.start, item.end)}</small></span>
          </a></td>
          <td><PromotionBadge campaign={item} /></td><td><span className="stacked-data">{formatRange(item.start, item.end)}<small>{campaignSchedule(item, t("All day"))}</small></span></td>
          <td className="numeric">{discountLabel(item, t)}</td><td className="numeric">{item.menuIds.length}</td>
          <td className={styles.openCell}>{t("Open")}</td>
        </tr>)}</tbody>
      </table></TableScroll> : <Empty message={t("No promotions match your filters.")} />}
    </Panel>
  </div>;
}

function PromotionBadge({ campaign }: { campaign: Campaign }) {
  const { t } = useLanguage();
  const { bangkokTime } = useSales();
  const status = campaignStatusAt(campaign, bangkokTime);
  const tone = status === "Active" ? "green" : status === "Pending" ? "amber" : status === "Coming soon" ? "info" : status === "Deleted" ? "red" : "neutral";
  return <Badge tone={tone}>{t(status === "Pending" ? "Not active yet" : status)}</Badge>;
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

  if (!count) return <Panel title={t("Active promotions")}><Empty message={t("There are no active promotions right now.")} /></Panel>;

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
  const { state } = useSales();
  return <>
    <div className="detail-box">
      <div><span>{t("Regular price")}</span><strong>{money(result.regularPrice)}</strong></div>
      <div><span>{t("Offer price")}</span><strong>{money(result.price)}</strong></div>
      <div><span>{t("Profit per offer")}</span><strong>{money(result.profit)}</strong></div>
      <div><span>{t("Regular margin")}</span><strong>{percent(result.regularMargin)}</strong></div>
      <div><span>{t("Offer margin")}</span><strong className={!state.pricingTargetsAvailable ? undefined : result.margin < state.assumptions.minimumPromoMargin ? "negative" : "positive"}>{percent(result.margin)}</strong></div>
      <div><span>{t("Offer food cost")}</span><strong className={!state.pricingTargetsAvailable ? undefined : result.foodCost > state.assumptions.foodCostLimit ? "negative" : "positive"}>{percent(result.foodCost)}</strong></div>
    </div>
    <p className={result.eligible ? "notice" : "notice warning"}>{!state.pricingTargetsAvailable ? t("Live pricing targets are unavailable. No pass/fail assessment is made.") : result.eligible ?
      t("Meets the {1} minimum margin and {2} food cost ceiling.", percent(state.assumptions.minimumPromoMargin), percent(state.assumptions.foodCostLimit)) :
      t("Outside pricing targets. The target margin is at least {1} and food cost at most {2}.", percent(state.assumptions.minimumPromoMargin), percent(state.assumptions.foodCostLimit))}
      {result.extraVolume !== null && t(" To match regular profit, sales volume would need to rise by {1}.", percent(result.extraVolume))}</p>
  </>;
}

function isDishAvailableForPromotion(dish: MenuItem, start: string, end: string) {
  const availableFrom = dish.availableFrom?.trim();
  const availableThrough = dish.availableThrough?.trim();
  return dish.status?.toLowerCase() !== "discontinued" &&
    dish.storedPrice != null && dish.storedPrice >= 0 && dish.storedPrice <= 9999999.99 &&
    (!availableFrom || availableFrom <= start) && (!availableThrough || end <= availableThrough);
}

function PromotionEditor({ campaign, calendarDate }: { campaign?: Campaign; calendarDate?: string }) {
  const { t } = useLanguage();
  const router = useRouter();
  const { state, bangkokTime, createPromotion, savePromotion, pending: saving, notify } = useSales();
  const today = bangkokTime.slice(0, 10);
  const initialDate = calendarDate && calendarDate >= today ? calendarDate : today;
  const heading = useRef<HTMLHeadingElement>(null);
  const [promotionId] = useState(() => campaign?.id ?? crypto.randomUUID());
  const [name, setName] = useState(campaign?.name ?? "");
  const [note, setNote] = useState(campaign?.note ?? "");
  const [menuIds, setMenuIds] = useState(campaign?.menuIds ?? []);
  const [scope, setScope] = useState<"preset" | "order">(campaign && !campaign.menuIds.length ? "order" : "preset");
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(
    (campaign?.menuIds ?? []).map(id => [id, String(campaign?.menuQuantities?.[id] ?? 1)])));
  const [minimumBasket, setMinimumBasket] = useState(String(campaign?.minimumBasket ?? 0));
  const [candidate, setCandidate] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>(campaign?.discountType ?? "percent");
  const [discountPercent, setDiscountPercent] = useState(String(campaign?.discountType === "amount" ? 10 : campaign?.discount ?? 10));
  const [discountAmount, setDiscountAmount] = useState(campaign?.discountType === "amount" ? String(campaign.discount) : "");
  const [start, setStart] = useState(campaign?.start ?? initialDate);
  const [end, setEnd] = useState(campaign?.end ?? (calendarDate ? initialDate : addDays(today, 7)));
  const [startTime, setStartTime] = useState(campaign?.startTime ?? "");
  const [endTime, setEndTime] = useState(campaign?.endTime ?? "");
  const [occasion, setOccasion] = useState(campaign?.occasion ?? "");
  const [image, setImage] = useState(campaign?.image);
  const [imageError, setImageError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [uploading, setUploading] = useState(false);
  const festivalNames = [...new Set(state.festivals.map(festival => festival.name))]
    .filter(name => name && name === name.trim())
    .sort((left, right) => left.localeCompare(right));
  const validFestival = occasion === "" || festivalNames.includes(occasion);
  const deleted = campaign?.status === "Deleted";
  const minDate = campaign && campaign.start < today ? campaign.start : today;
  const amountOff = discountType === "amount";
  const discount = amountOff ? discountAmount : discountPercent;
  const value = Number(discount);
  const validValue = Number.isFinite(value) && value > 0 && value <= (amountOff ? 100000 : 95);
  const minimum = Number(minimumBasket);
  const validMinimum = minimumBasket.trim() !== "" && Number.isFinite(minimum) && minimum >= 0 &&
    minimum <= 9999999.99 && Number(minimum.toFixed(2)) === minimum;
  const selected = scope === "preset" ? state.menu.filter(item => menuIds.includes(item.id)) : [];
  const validDates = isDate(start) && isDate(end) && start >= minDate && end >= start;
  const scheduledDishes = validDates ? state.menu.filter(item => isDishAvailableForPromotion(item, start, end)) : [];
  const scheduledIds = new Set(scheduledDishes.map(item => item.id));
  const available = scheduledDishes.filter(item => !menuIds.includes(item.id));
  const dishToAdd = available.find(item => item.id === candidate);
  const unavailableNames = scope === "preset" && validDates
    ? menuIds.filter(id => !scheduledIds.has(id)).map(id => selected.find(item => item.id === id)?.name ?? id)
    : [];
  const availabilityHint = unavailableNames.length
    ? t("These dishes cannot be sold for the full promotion period: {1}. Change the dates or choose other dishes.", unavailableNames.join(", "))
    : "";
  const menuQuantities = Object.fromEntries(selected.map(item => [item.id, Number(quantities[item.id] ?? 1)]));
  const validQuantities = Object.values(menuQuantities).every(quantity => Number.isInteger(quantity) && quantity >= 1 && quantity <= 999999);
  const economics = campaignEconomics(selected, state.ingredients, state.assumptions, validValue ? value : 0,
    discountType, validQuantities ? menuQuantities : undefined);
  const hasOfferPreview = selected.length > 0 && validQuantities && validValue;
  const zeroOfferTotal = hasOfferPreview && economics.price === 0;
  const outsidePricingTargets = state.pricingTargetsAvailable && hasOfferPreview && !zeroOfferTotal && !economics.eligible;
  const changesOffer = campaign && (value !== campaign.discount || discountType !== (campaign.discountType ?? "percent") ||
    minimum !== (campaign.minimumBasket ?? 0) || selected.length !== campaign.menuIds.length ||
    selected.some(item => !campaign.menuIds.includes(item.id) || menuQuantities[item.id] !== (campaign.menuQuantities?.[item.id] ?? 1)));
  let hoursHint = "";
  if (startTime && !endTime) hoursHint = t("Enter the daily end time or choose Use all day.");
  else if (!startTime && endTime) hoursHint = t("Enter the daily start time or choose Use all day.");
  else if ((startTime && !promotionTime.test(startTime)) ||
    (endTime && !promotionTime.test(endTime) && endTime !== "24:00")) {
    hoursHint = t("Use 24-hour time, for example 09:00 and 18:00.");
  } else if (startTime && endTime && startTime >= endTime) {
    hoursHint = t("Set an end time after the start time on the same day, or choose Use all day.");
  }
  const unsaved = Boolean(campaign && (changesOffer || name.trim() !== campaign.name || note.trim() !== campaign.note ||
    start !== campaign.start || end !== campaign.end || image !== campaign.image || startTime !== (campaign.startTime ?? "") ||
    endTime !== (campaign.endTime ?? "") || occasion !== (campaign.occasion ?? "")));
  const discountPrecision = amountOff ? 2 : 1;
  const pendingDish = scope === "preset" && Boolean(dishToAdd);
  let saveHint = "";
  if (uploading) saveHint = t("Preparing image…");
  else if (!name.trim()) saveHint = t("Enter a promotion name.");
  else if (!validDates) saveHint = t("Check the start and end dates. The end date cannot be before the start date.");
  else if (!validFestival) saveHint = t(festivalSelectionHint);
  else if (availabilityHint) saveHint = availabilityHint;
  else if (scope === "preset" && (selected.length > 50 || (pendingDish && selected.length === 50))) {
    saveHint = t("Use up to 50 dishes per set. Remove or clear a dish before saving.");
  } else if (pendingDish) saveHint = t("Click Add dish to include the selected dish in the set.");
  else if (scope === "preset" && selected.length === 0) saveHint = t("Add at least one dish to the set.");
  else if (!validQuantities) saveHint = t("Use a whole number from 1 to 999,999 for each dish.");
  else if (!validValue || Number(value.toFixed(discountPrecision)) !== value) {
    saveHint = t(amountOff ? "Enter a discount from 0.01 to 100,000 USD, with up to two decimal places."
      : "Enter a discount from 0.1% to 95%, with up to one decimal place.");
  } else if (!validMinimum) saveHint = t("Enter a minimum purchase from 0 to 9,999,999.99 USD, with up to two decimal places.");
  else if (zeroOfferTotal) saveHint = t(amountOff
    ? "The discount must be lower than the set price."
    : "The offer price must be greater than zero.");
  else if (hoursHint) saveHint = hoursHint;
  const valid = !deleted && !saveHint;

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

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || saving) return;
    setSaveError("");
    const record: Campaign = {
      id: promotionId,
      name: name.trim(), menuIds: selected.map(item => item.id), discount: amountOff ? round(value) : value, discountType, start, end,
      startTime: startTime || undefined, endTime: endTime || undefined, occasion: occasion || undefined,
      status: campaign?.status ?? "Approved", note: note.trim(), image,
      offerScope: scope, menuQuantities, minimumBasket: round(minimum),
    };
    try {
      let savedId = record.id;
      if (campaign) {
        await savePromotion(record);
      } else {
        savedId = await createPromotion(record);
      }
      notify(campaign ? "Promotion updated." : "Promotion created. It can be used during its scheduled hours.");
      if (calendarDate) {
        router.replace(`/promotions/calendar/?date=${record.start}`);
      } else if (!campaign) {
        window.location.hash = campaignPrefix + savedId;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "The promotion could not be saved.";
      setSaveError(message.includes("promotion_festival_fk") ? festivalSelectionHint : message);
    }
  }

  return <div className={styles.workspace}>
    {calendarDate
      ? <Link className={`button compact ${styles.backLink}`} href={`/promotions/calendar/?date=${calendarDate}`}>{t("Back to calendar")}</Link>
      : <a className={`button compact ${styles.backLink}`} href="#promotions">{t("Back to promotions")}</a>}
    <div className={styles.heading}>
      <h1 ref={heading} tabIndex={-1}>{campaign?.name ?? t("Create promotion")}</h1>
      {campaign && <PromotionBadge campaign={campaign} />}
    </div>
    <form className={styles.editor} onSubmit={save}>
      <Panel title={t("Promotion details")} description={t("Promotion dates and times use Thailand time (UTC+7).")}>
        <fieldset className={`form-stack ${styles.editorFields}`} disabled={deleted}>
          <Field label={t("Promotion name")}><input value={name} maxLength={60} onChange={event => setName(event.target.value)} required /></Field>
          <div className="field-grid">
            <Field label={t("Start date")}><input type="date" min={minDate} required value={start} onChange={event => {
              setStart(event.target.value);
              if (event.target.value > end) setEnd(event.target.value);
            }} /></Field>
            <Field label={t("End date")}><input type="date" min={start || minDate} required value={end} onChange={event => setEnd(event.target.value)} /></Field>
          </div>
          <div className="field-grid">
            <Field label={t("Daily start time")} hint={t("Use HH:mm, or leave both times blank for an all-day offer.")}>
              <input type="text" placeholder="09:00" autoComplete="off" maxLength={5}
                value={startTime} onChange={event => setStartTime(event.target.value)} />
            </Field>
            <Field label={t("Daily end time")} hint={t("Use 24:00 to end at midnight.")}>
              <input type="text" placeholder="18:00" autoComplete="off" maxLength={5}
                value={endTime} onChange={event => setEndTime(event.target.value)} />
            </Field>
          </div>
          {hoursHint && <p className="notice warning">{hoursHint}</p>}
          <Field label={t("Description (optional)")}><textarea maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></Field>
          <Field label={t("Applies to")}><Select value={scope} onChange={event => setScope(event.target.value === "order" ? "order" : "preset")}>
            <option value="preset">{t("Preset menu set")}</option><option value="order">{t("Entire bill")}</option>
          </Select></Field>
          {scope === "preset" && <fieldset className={styles.itemPicker}>
            <legend>{t("Menu items per set")}</legend>
            <p className="form-hint">{t("POS adds these items and quantities when this promotion is selected.")}</p>
            <div className={styles.itemPickerControls}>
              <Select aria-label={t("Choose a dish for the promotion")} value={dishToAdd?.id ?? ""} disabled={!available.length} onChange={event => setCandidate(event.target.value)}>
                <option value="">{available.length ? t("Choose a dish") : t("No more dishes available for these dates")}</option>
                {available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
              <button type="button" className="button" disabled={!dishToAdd || selected.length >= 50} onClick={() => {
                if (!dishToAdd) return;
                setMenuIds(previous => [...previous, dishToAdd.id]);
                setQuantities(previous => ({ ...previous, [dishToAdd.id]: "1" }));
                setCandidate("");
              }}><Plus size={15} aria-hidden="true" />{t("Add dish")}</button>
            </div>
            {pendingDish && selected.length < 50 && <p className="form-hint">
              {t("Click Add dish to include the selected dish in the set.")}
            </p>}
            {selected.length > 0 && <ul className={styles.selectedDishes}>
              {selected.map(item => <li key={item.id}><span>{item.name}</span>
                <input type="number" aria-label={t("Quantity for {1}", item.name)} min="1" max="999999" step="1" required
                  value={quantities[item.id] ?? "1"} onChange={event => {
                    const quantity = event.target.value;
                    setQuantities(previous => ({ ...previous, [item.id]: quantity }));
                  }} />
                <button type="button" className="icon-button" aria-label={t("Remove {1}", item.name)} onClick={() => setMenuIds(previous => previous.filter(id => id !== item.id))}><X size={14} aria-hidden="true" /></button>
              </li>)}
            </ul>}
          </fieldset>}
          <div className="field-grid">
            <Field label={t("Discount type")}><Select value={discountType} onChange={event => setDiscountType(event.target.value === "amount" ? "amount" : "percent")}>
              <option value="percent">{t("Percentage off")}</option><option value="amount">{t("Amount off")}</option>
            </Select></Field>
            <Field label={amountOff ? t("Amount off (USD)") : t("Discount (%)")} hint={amountOff ? t("Subtracted once from the offer total.") : undefined}>
              <input type="number" min="0" max={amountOff ? 100000 : 95} step={amountOff ? ".01" : ".1"} required value={discount}
                onChange={event => (amountOff ? setDiscountAmount : setDiscountPercent)(event.target.value)} />
            </Field>
          </div>
          <Field label={t("Minimum purchase (USD)")} hint={t("Use 0 when this offer has no minimum purchase.")}>
            <input type="number" min="0" max="9999999.99" step=".01" value={minimumBasket} required
              onChange={event => setMinimumBasket(event.target.value)} />
          </Field>
          <Field label={t("Holiday or occasion (optional)")} hint={!validFestival ? t(festivalSelectionHint) : undefined}>
            <Select value={occasion} aria-invalid={!validFestival} onChange={event => {
              setOccasion(event.target.value);
              setSaveError("");
            }}>
              <option value="">{t("No festival")}</option>
              {!validFestival && <option value={occasion} disabled>{occasion}</option>}
              {festivalNames.map(name => <option key={name} value={name}>{name}</option>)}
            </Select>
          </Field>
          {hasOfferPreview && !zeroOfferTotal && <details className={styles.preview}>
            <summary>{t("Offer preview")} <span>{money(economics.price)} · {percent(economics.margin)} {t("margin")}</span></summary>
            <ScenarioResults result={economics} />
          </details>}
          {hasOfferPreview && !zeroOfferTotal && <ul className={styles.offerItems} aria-label={t("Prices for promotion items")}>{selected.map((item, index) => {
            const line = economics.itemPrices[index];
            return <li key={item.id}><Link className="table-link" href={`/menu/#menu-${item.id}`}>{item.name} × {menuQuantities[item.id]}</Link>
              <span><s>{money(line.regularPrice)}</s> <strong>{money(line.price)}</strong></span></li>;
          })}</ul>}
        </fieldset>
      </Panel>
      <aside className={styles.editorSide}>
        <Panel title={t("Promotion image")}>
          <div className={styles.editorFields}>
            <img className={styles.imagePreview} src={promotionImage({ image, menuIds: selected.map(item => item.id) })} alt={t("Promotion banner preview")} width={680} height={452} />
            {!deleted && <>
              <Field label={t("Upload promotion image")} hint={t("Optional. JPG, PNG, or WebP.")}>
                <input type="file" accept={localImageAccept} disabled={uploading} onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void uploadPhoto(file);
                }} />
              </Field>
              {uploading && <p role="status" className="form-hint" data-feedback="loading">{t("Preparing image…")}</p>}
              {imageError && <p role="alert" className="notice warning">{t(imageError)}</p>}
              {image && <button type="button" className="button compact" disabled={uploading} onClick={() => { setImage(undefined); setImageError(""); }}>
                {t("Use menu photo")}
              </button>}
            </>}
          </div>
        </Panel>
        {campaign && <PromotionActions campaign={campaign} unsaved={unsaved} availabilityHint={availabilityHint} />}
      </aside>
      {!deleted && <div className={`form-end ${styles.editorFooter}`}>
        {saveError && <p className={`notice warning ${styles.saveHint}`} role="alert">
          {t("Unable to save to Supabase: {1}", t(saveError))}
        </p>}
        {saveHint && <p id="promotion-save-hint" className={`form-hint ${styles.saveHint}`} role="status">{saveHint}</p>}
        {hoursHint && <button type="button" className="button" disabled={saving} onClick={() => {
          setStartTime("");
          setEndTime("");
        }}>{t("Use all day")}</button>}
        {!saveHint && outsidePricingTargets && <p id="promotion-pricing-warning" className={`form-hint ${styles.saveHint}`} role="status">
          {t("Margin {1} · food cost {2}. Outside pricing targets. You can still save.", percent(economics.margin), percent(economics.foodCost))}
        </p>}
        <button type="submit" className="button primary"
          aria-describedby={saveHint ? "promotion-save-hint" : outsidePricingTargets ? "promotion-pricing-warning" : undefined}
          disabled={saving || !valid}>{t(saving ? "Saving promotion…" : campaign ? "Save changes" : "Create promotion")}</button>
      </div>}
    </form>
    {campaign && <PromotionSales campaign={campaign} />}
  </div>;
}

function PromotionSales({ campaign }: { campaign: Campaign }) {
  const { t } = useLanguage();
  const { state } = useSales();
  const linked = postedSales(state.sales.filter(line => line.promotionId === campaign.id));
  const outside = linked.filter(line => !withinCampaign(line, campaign)).length;
  const units = total(linked.map(line => line.units));
  const sales = round(total(linked.map(line => line.net)));
  const discount = round(total(linked.map(line => line.netDiscount)));
  const meals = state.menu.filter(item => campaign.menuIds.includes(item.id));
  const offer = campaignEconomics(meals, state.ingredients, state.assumptions, campaign.discount, campaign.discountType, campaign.menuQuantities);

  function exportFeatures() {
    downloadFeatures("promotion", ["promotion_id", "start_date", "end_date", "daily_start", "daily_end", "occasion", "menu_ids",
      "status", "discount_type", "discount_value", "offer_price_usd", "offer_margin_percent", "pos_lines", "pos_net_units", "pos_net_sales_usd",
      "pos_net_discount_usd", "lines_outside_current_rules"], [[campaign.id, campaign.start, campaign.end,
      campaign.startTime ?? "", campaign.endTime ?? "", campaign.occasion ?? "", campaign.menuIds.join("|"), campaign.status,
      campaign.discountType ?? "percent", campaign.discount, offer.price, round(offer.margin), linked.length, units, sales, discount, outside]]);
  }

  return <Panel title={t("Promotion sales")} description={t("POS promotion ID {1} · {2}", campaign.id, campaignSchedule(campaign, t("All day")))}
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

function PromotionActions({ campaign, unsaved, availabilityHint }: {
  campaign: Campaign; unsaved: boolean; availabilityHint: string;
}) {
  const { t } = useLanguage();
  const { state, bangkokTime, savePromotion, pending: saving, notify } = useSales();
  const today = bangkokTime.slice(0, 10);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const status = campaignStatus(campaign, today);
  const canShowActivation = status === "Pending" || status === "Inactive";
  const live = status === "Active" || status === "Coming soon";
  const selected = state.menu.filter(item => campaign.menuIds.includes(item.id));
  const report = campaignEconomics(selected, state.ingredients, state.assumptions, campaign.discount, campaign.discountType, campaign.menuQuantities);
  const validOffer = campaign.discount > 0 && (!campaign.menuIds.length || report.price > 0);
  const canActivate = !unsaved && !availabilityHint && validOffer && campaign.end >= today;
  const activationHint = unsaved ? "Save changes before activating." : campaign.end < today ? "Save a new date range before activating." :
    !validOffer ? "Save a valid discount and offer price before activating." : "";

  async function changeStatus(nextStatus: Campaign["status"], message: string) {
    if (saving) return;
    try {
      await savePromotion({ ...campaign, status: nextStatus }, true);
      setConfirmDelete(false);
      notify(message);
    } catch (error) {
      notify(error instanceof Error ? error.message : "The promotion status could not be saved.", "error");
    }
  }

  return <Panel title={t("Status")} actions={<PromotionBadge campaign={campaign} />}>
    <fieldset className={`form-stack ${styles.editorFields}`} disabled={saving}>
      {status === "Deleted" ? <button type="button" className="button" onClick={() => changeStatus("Inactive", "Promotion restored as inactive.")}>{t("Restore as inactive")}</button> :
        <div className={styles.statusActions}>
          {live && <button type="button" className="button" onClick={() => changeStatus("Inactive", "Promotion set to inactive.")}>{t("Set inactive")}</button>}
          {canShowActivation && <button type="button" className="button primary" disabled={!canActivate}
            onClick={() => changeStatus("Approved", "Promotion activated.")}>{t("Activate promotion")}</button>}
          {!confirmDelete && <button type="button" className={`button ${styles.deleteAction}`} onClick={() => setConfirmDelete(true)}>{t("Delete promotion")}</button>}
        </div>}
      {canShowActivation && (activationHint || availabilityHint) &&
        <p className="form-hint">{availabilityHint || t(activationHint)}</p>}
      {confirmDelete && <div className={styles.deleteConfirm} role="group" aria-label={t("Confirm deletion")}>
        <p><strong>{t("Delete this promotion?")}</strong> {t("It will move to Deleted in the promotion list.")}</p>
        <div className={styles.statusActions}>
          <button type="button" className="button" onClick={() => setConfirmDelete(false)}>{t("Cancel")}</button>
          <button type="button" className={`button ${styles.deleteButton}`} onClick={() => changeStatus("Deleted", "Promotion moved to Deleted.")}>{t("Confirm deletion")}</button>
        </div>
      </div>}
    </fieldset>
  </Panel>;
}
