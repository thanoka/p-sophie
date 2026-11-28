"use client";
import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Field, Modal, Select } from "./ui";
import { useLanguage } from "@/lib/language";
import styles from "./calendar-date-picker.module.css";
export function validCalendarDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + "T00:00:00Z");
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}
export function displayCalendarDay(value: string) {
  return validCalendarDay(value) ? value.split("-").reverse().join("/") : "—";
}
export function calendarDays(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: count }, (_, i) =>
      [
        year,
        String(month + 1).padStart(2, "0"),
        String(i + 1).padStart(2, "0"),
      ].join("-"),
    ),
  ];
}
export function CalendarDatePicker({
  value,
  max,
  label,
  onChange,
  initialOpen = false,
}: {
  value: string;
  max: string;
  label: string;
  onChange: (value: string) => void;
  initialOpen?: boolean;
}) {
  const { t, locale } = useLanguage(),
    [open, setOpen] = useState(initialOpen);
  const [cursor, setCursor] = useState(() => value.slice(0, 7));
  useEffect(() => {
    if (validCalendarDay(value)) setCursor(value.slice(0, 7));
  }, [value]);
  const [year, month] = cursor.split("-").map(Number),
    maxYear = Number(max.slice(0, 4)),
    minYear = Math.min(1900, year);
  const pick = (day: string) => {
    if (validCalendarDay(day) && day <= max) {
      onChange(day);
      setOpen(false);
    }
  };
  const move = (step: number) => {
    const date = new Date(Date.UTC(year, month - 1 + step, 1));
    setCursor(date.toISOString().slice(0, 7));
  };
  return (
    <>
      <Field label={label}>
        <button
          type="button"
          className="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={t(label)}
          onClick={() => setOpen(true)}
        >
          <CalendarDays size={17} aria-hidden="true" />
          <span>{displayCalendarDay(value)}</span>
        </button>
      </Field>
      {open && (
        <Modal
          title={t(label)}
          description="DD/MM/YYYY"
          onClose={() => setOpen(false)}
        >
          <div className={styles.calendar}>
            <div className={styles.heading}>
              <button
                type="button"
                className="icon-button"
                aria-label={t("Previous month")}
                disabled={year === minYear && month === 1}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={17} />
              </button>
              <Select
                aria-label={t("Month")}
                value={month}
                onChange={(e) =>
                  setCursor(year + "-" + e.target.value.padStart(2, "0"))
                }
              >
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {new Intl.DateTimeFormat(locale, {
                      month: "long",
                      timeZone: "UTC",
                    }).format(new Date(Date.UTC(2024, i, 1)))}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t("Year (AD)")}
                value={year}
                onChange={(e) =>
                  setCursor(
                    e.target.value + "-" + String(month).padStart(2, "0"),
                  )
                }
              >
                {Array.from(
                  { length: maxYear - minYear + 1 },
                  (_, i) => maxYear - i,
                ).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                className="icon-button"
                aria-label={t("Next month")}
                disabled={cursor >= max.slice(0, 7)}
                onClick={() => move(1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
            <div className={styles.grid}>
              {Array.from({ length: 7 }, (_, i) => (
                <span key={"h" + i} className={styles.weekday}>
                  {new Intl.DateTimeFormat(locale, {
                    weekday: "short",
                    timeZone: "UTC",
                  }).format(new Date(Date.UTC(2024, 0, 7 + i)))}
                </span>
              ))}
              {calendarDays(year, month - 1).map((day, i) =>
                day ? (
                  <button
                    key={day}
                    type="button"
                    className={styles.day}
                    disabled={day > max}
                    aria-label={displayCalendarDay(day)}
                    aria-pressed={day === value}
                    onClick={() => pick(day)}
                  >
                    {Number(day.slice(8))}
                  </button>
                ) : (
                  <span key={"p" + i} />
                ),
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
