"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useDemo } from "@/components/demo-provider";
import { Badge, Empty, PageHeading, Panel } from "@/components/ui";
import { addDays, campaignSchedule, campaignStatus, demo } from "@/lib/demo";
import styles from "./promotions.module.css";
import { useLanguage } from "@/lib/language";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function PromotionCalendar() {
  const { formatDate, locale, t } = useLanguage();
  const { state } = useDemo();
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState(demo.asOf);
  const campaigns = state.campaigns.filter(item => item.status !== "Deleted");
  const asOf = new Date(demo.asOf);
  const first = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + offset, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const gap = (first.getUTCDay() + 6) % 7;
  const month = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  const firstDate = first.toISOString().slice(0, 10);
  const weeks = Math.ceil((lastDay + gap) / 7);
  const selected = picked.startsWith(firstDate.slice(0, 7)) ? picked : firstDate;
  const dayCampaigns = campaigns.filter(item => item.start <= selected && item.end >= selected);

  return <div className={styles.workspace}>
    <PageHeading title={t("Promotion calendar")} description={t("Pick a date to see what’s scheduled.")}
      actions={<Link href="/promotions/" className="button"><ArrowLeft size={16} aria-hidden="true" />{t("Back to promotions")}</Link>} />
    <Panel title={month} className={styles.calendarPanel} actions={
      <div className="row-buttons">
        <button type="button" className="icon-button outline" aria-label={t("Previous month")} onClick={() => setOffset(value => value - 1)}><ChevronLeft size={19} aria-hidden="true" /></button>
        <button type="button" className="button compact" onClick={() => { setOffset(0); setPicked(demo.asOf); }} disabled={offset === 0 && selected === demo.asOf}>{t("Demo date")}</button>
        <button type="button" className="icon-button outline" aria-label={t("Next month")} onClick={() => setOffset(value => value + 1)}><ChevronRight size={19} aria-hidden="true" /></button>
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
              const onDate = campaigns.filter(item => item.start <= date && item.end >= date);
              return <td key={weekday} data-selected={date === selected}>
                <button type="button" className="calendar-day" data-campaigns={onDate.length > 0} aria-current={date === demo.asOf ? "date" : undefined}
                  aria-pressed={date === selected} aria-label={`${formatDate(date, true)}, ${onDate.length} ${t(onDate.length === 1 ? "promotion" : "promotions")}`}
                  onClick={() => setPicked(date)}><time dateTime={date}>{day}</time></button>
                <div className="calendar-events">{onDate.map(item => {
                  const status = campaignStatus(item);
                  return <Link key={item.id} title={`${item.name} · ${campaignSchedule(item, t("All day"))}`} href={`/promotions/#campaign-${item.id}`}
                    className={`calendar-campaign ${status === "Coming soon" ? "scheduled" : status.toLowerCase()}`}>{item.name}</Link>;
                })}</div>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <section className="calendar-agenda" aria-labelledby="calendar-agenda-heading">
        <h3 id="calendar-agenda-heading" aria-live="polite">{formatDate(selected, true)}</h3>
        {dayCampaigns.length ? <ul>{dayCampaigns.map(item => <li key={item.id}>
          <Link href={`/promotions/#campaign-${item.id}`}><span className="stacked-data"><strong>{item.name}</strong><small className="flow-added">{campaignSchedule(item, t("All day"))}</small></span><Badge>{t(campaignStatus(item))}</Badge></Link>
        </li>)}</ul> : <Empty message={t("No promotions scheduled for this date.")} />}
      </section>
    </Panel>
  </div>;
}
