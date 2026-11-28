"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Truck } from "lucide-react";
import { readCalendarDeliveries, type CalendarDelivery } from "@/features/sales/calendar-deliveries";
import { useSales } from "@/features/sales/sales-provider";
import { Badge, Empty, PageHeading, Panel } from "@/components/ui";
import { addDays, campaignSchedule, isDate, type Campaign } from "@/lib/demo";
import { campaignStatusAt, onCampaignDate } from "@/lib/pos";
import styles from "./promotions.module.css";
import { useLanguage } from "@/lib/language";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
type DeliverySchedule = {
  month: string;
  data: Map<string, CalendarDelivery[]> | "unavailable" | "failed";
};

function appearsOnCalendar(campaign: Campaign, date: string) {
  return date === campaign.start || date === campaign.end || onCampaignDate(campaign, date);
}

export function PromotionCalendar() {
  const { formatDate, locale, t } = useLanguage();
  const { state, bangkokTime } = useSales();
  const today = bangkokTime.slice(0, 10);
  const [picked, setPicked] = useState<string>();
  const [deliveries, setDeliveries] = useState<DeliverySchedule>();
  const [deliveryRetry, setDeliveryRetry] = useState(0);
  const selected = picked ?? today;
  const campaigns = state.campaigns.filter(item => item.status === "Approved");
  const firstDate = `${selected.slice(0, 7)}-01`;
  const first = new Date(firstDate);
  const nextDate = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);

  useEffect(() => {
    const date = new URLSearchParams(window.location.search).get("date");
    if (date && isDate(date)) setPicked(date);
  }, []);

  useEffect(() => {
    let request: AbortController | undefined;
    async function loadDeliveries() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      try {
        const schedule = await readCalendarDeliveries(firstDate, nextDate, signal);
        if (!signal.aborted) setDeliveries({ month: firstDate, data: schedule ?? "unavailable" });
      } catch {
        if (!signal.aborted) setDeliveries({ month: firstDate, data: "failed" });
      }
    }

    void loadDeliveries();
    window.addEventListener("focus", loadDeliveries);
    return () => {
      request?.abort();
      window.removeEventListener("focus", loadDeliveries);
    };
  }, [firstDate, nextDate, deliveryRetry]);

  function moveMonth(offset: number) {
    setPicked(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1)).toISOString().slice(0, 10));
  }

  function dates(item: Campaign) {
    return {
      start: t("Starts {1} at {2}", formatDate(item.start, true), item.startTime || "00:00"),
      end: t("Ends {1} at {2}", formatDate(item.end, true), item.endTime || "24:00"),
    };
  }
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const gap = (first.getUTCDay() + 6) % 7;
  const month = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  const weeks = Math.ceil((lastDay + gap) / 7);
  const dayFestivals = state.festivals.filter(item => item.start <= selected && selected <= item.end);
  const dayCampaigns = campaigns.filter(item => appearsOnCalendar(item, selected));
  const deliveryData = deliveries?.month === firstDate ? deliveries.data : undefined;
  const deliveryDates = deliveryData instanceof Map ? deliveryData : undefined;
  const dayDeliveries = deliveryDates?.get(selected) ?? [];
  const quantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });

  return <div className={styles.workspace}>
    <PageHeading title={t("Promotion calendar")} description={t("Promotion dates, times, and delivery dates use Thailand time (UTC+7).")}
      actions={<>
        <Link href="/promotions/" className="button"><ArrowLeft size={16} aria-hidden="true" />{t("Back to promotions")}</Link>
        <Link href={`/promotions/?calendarDate=${selected}#new-promotion`} className="button primary">
          <Plus size={17} aria-hidden="true" />{t("Add Promotion")}
        </Link>
      </>} />
    <Panel title={month} className={styles.calendarPanel} actions={
      <div className="row-buttons">
        <button type="button" className="icon-button outline" aria-label={t("Previous month")} onClick={() => moveMonth(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
        <button type="button" className="button compact" onClick={() => setPicked(today)} disabled={selected === today}>{t("Today")}</button>
        <button type="button" className="icon-button outline" aria-label={t("Next month")} onClick={() => moveMonth(1)}><ChevronRight size={19} aria-hidden="true" /></button>
      </div>
    }>
      <div className="calendar">
        <table className="calendar-grid" aria-label={t("Promotion calendar, {1}", month)}>
          <thead><tr>{weekdays.map(day => <th key={day} scope="col">{t(day)}</th>)}</tr></thead>
          <tbody>{Array.from({ length: weeks }, (_, week) => <tr key={week}>
            {weekdays.map((weekday, column) => {
              const day = week * 7 + column - gap + 1;
              const date = day > 0 && day <= lastDay ? addDays(firstDate, day - 1) : null;
              if (!date) return <td key={weekday} className="outside-month" />;
              const onDate = campaigns.filter(item => appearsOnCalendar(item, date));
              const festivals = state.festivals.filter(item => item.start <= date && date <= item.end);
              const onDateDeliveries = deliveryDates?.get(date) ?? [];
              const scheduled = onDateDeliveries.filter(order => order.kind === "scheduled");
              const receivedCount = onDateDeliveries.length - scheduled.length;
              const receivedLabel = t(receivedCount === 1 ? "Received · {1} item" : "Received · {1} items", receivedCount);
              const dateLabel = [formatDate(date, true), `${onDate.length} ${t(onDate.length === 1 ? "promotion" : "promotions")}`];
              if (scheduled.length) dateLabel.push(t(scheduled.length === 1 ? "{1} scheduled delivery" : "{1} scheduled deliveries", scheduled.length));
              if (receivedCount) dateLabel.push(receivedLabel);
              return <td key={weekday} data-selected={date === selected}>
                <button type="button" className="calendar-day" data-campaigns={onDate.length > 0 || festivals.length > 0 || onDateDeliveries.length > 0} aria-current={date === today ? "date" : undefined}
                  aria-pressed={date === selected} aria-label={dateLabel.join(", ")}
                  onClick={() => setPicked(date)}><time dateTime={date}>{day}</time></button>
                <div className="calendar-events">{festivals.map(item => <span className="calendar-campaign scheduled" key={item.name + item.start}>{item.name}</span>)}{onDate.map(item => {
                  const status = campaignStatusAt(item, bangkokTime);
                  const { start, end } = dates(item);
                  const starts = date === item.start;
                  const ends = date === item.end;
                  const boundary = starts && ends ? "Starts and ends" : starts ? "Starts" : ends ? "Ends" : "";
                  return <Link key={item.id} title={`${item.name} · ${start} · ${end}`} href={`/promotions/#campaign-${item.id}`}
                    className={`calendar-campaign ${status === "Inactive" ? "inactive" : "scheduled"}`}>
                    {boundary && <strong>{t(boundary)} · </strong>}{item.name}
                  </Link>;
                })}{scheduled.map(order => {
                  const label = order.ingredient === order.sku ? order.sku : `${order.sku} · ${order.ingredient}`;
                  const status = t(order.partiallyReceived ? "Partially received" : "Awaiting delivery");
                  return <button key={order.id} type="button"
                    className={`calendar-campaign ${styles.deliveryEvent}`} onClick={() => setPicked(date)}
                    title={`${t("Delivery · {1}", label)} · ${status} · ${order.supplier}`}>
                    <Truck size={12} aria-hidden="true" /> {label}
                  </button>;
                })}{receivedCount > 0 && <button type="button"
                  className={`calendar-campaign ${styles.deliveryEvent}`} onClick={() => setPicked(date)} title={receivedLabel}>
                  <Truck size={12} aria-hidden="true" /> {receivedLabel}
                </button>}</div>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <section className="calendar-agenda" aria-labelledby="calendar-agenda-heading">
        <h3 id="calendar-agenda-heading" aria-live="polite">{formatDate(selected, true)}</h3>
        {dayFestivals.length > 0 && <ul>{dayFestivals.map(item => <li key={item.name + item.start}><span>{item.name}</span><Badge>{t(item.type || "Festival")}</Badge></li>)}</ul>}
        {dayCampaigns.length ? <ul>{dayCampaigns.map(item => {
          const status = campaignStatusAt(item, bangkokTime);
          const { start, end } = dates(item);
          return <li key={item.id}>
            <Link href={`/promotions/#campaign-${item.id}`}>
              <span className="stacked-data">
                <strong>{item.name}</strong>
                <small>{start}</small>
                <small>{end}</small>
                <small>{onCampaignDate(item, selected) ? campaignSchedule(item, t("All day")) : t("Not offered on this date")}</small>
              </span>
              <Badge>{t(status)}</Badge>
            </Link>
          </li>;
        })}</ul> : <Empty message={t("No promotions scheduled for this date.")} />}
        <section className={styles.deliveryAgenda} aria-labelledby="calendar-deliveries-heading">
          <div className={styles.deliveryHeading}>
            <h4 id="calendar-deliveries-heading"><Truck size={16} aria-hidden="true" />{t("Deliveries and receipts")}</h4>
            <Link href="/operations/#purchasing">{t("View live purchase orders")}</Link>
          </div>
          {deliveryData === "failed" ? <div className="row-buttons">
            <Empty message={t("Could not load delivery records.")} />
            <button type="button" className="button compact" onClick={() => {
              setDeliveries(undefined);
              setDeliveryRetry(attempt => attempt + 1);
            }}>{t("Retry")}</button>
          </div> : deliveryData === "unavailable" ? <Empty message={t("Your account cannot view delivery records.")} />
            : !deliveryDates ? <Empty message={t("Loading delivery records…")} />
            : dayDeliveries.length ? <ul>{dayDeliveries.map(order => <li key={order.id} className={styles.deliveryDetail}>
              <span className="stacked-data">
                <strong>{order.ingredient}</strong>
                {order.kind === "scheduled" && order.ingredient !== order.sku && <small>{order.sku}</small>}
                {order.supplier && <small>{order.supplier}</small>}
                {order.kind === "received" && <small>{t("Lot")} {order.lot}</small>}
                {order.quantity !== null && <small>
                  {t(order.kind === "received" ? "Received quantity" : "Outstanding quantity")} {quantity.format(order.quantity)}{order.unit && ` ${order.unit}`}
                </small>}
              </span>
              <Badge>{t(order.kind === "received" ? "Received" : order.partiallyReceived ? "Partially received" : "Awaiting delivery")}</Badge>
            </li>)}</ul> : <Empty message={t("No deliveries or receipts for this date.")} />}
        </section>
      </section>
    </Panel>
  </div>;
}
