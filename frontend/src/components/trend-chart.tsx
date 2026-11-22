"use client";

import { useId } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, number } from "@/lib/demo";
import { useLanguage } from "@/lib/language";

export type TrendPoint = {
  date: string;
  main?: number;
  secondary?: number;
};

export function TrendChart({ points, label, primary, secondary, currency = false, forecastFrom, accent = "var(--chart-series)" }: {
  points: TrendPoint[]; label: string; primary: string; secondary?: string; currency?: boolean; forecastFrom?: string; accent?: string;
}) {
  const { formatDate } = useLanguage();
  const gradient = useId().replace(/[^\w-]/g, "");
  const format = currency ? money : number;
  const tick = (value: number) => {
    const label = value >= 1000 ? `${number(value / 1000, 1)}k` : number(value);
    return currency ? `$${label}` : label;
  };

  return <div className="chart-shell" role="group" aria-label={label}>
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 680, height: 260 }}>
      <ComposedChart data={points} margin={{ top: 12, right: 13, bottom: 0, left: -9 }} accessibilityLayer>
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity={0.23} />
          <stop offset="100%" stopColor={accent} stopOpacity={0.015} />
        </linearGradient></defs>
        <CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="3 5" />
        {forecastFrom && <ReferenceArea x1={forecastFrom} x2={points.at(-1)?.date} fill="var(--green-tint)" fillOpacity={.85} stroke="none" />}
        {forecastFrom && <ReferenceLine x={forecastFrom} stroke="var(--chart-forecast)" strokeDasharray="3 5" />}
        <XAxis dataKey="date" tickFormatter={value => formatDate(String(value))} tick={{ fill: "var(--subtle)", fontSize: 12 }}
          minTickGap={26} tickLine={false} axisLine={false} tickMargin={12} padding={{ left: 4, right: 3 }} />
        <YAxis tickFormatter={tick} tick={{ fill: "var(--subtle)", fontSize: 12 }} tickLine={false} axisLine={false} tickMargin={8} width={52} allowDecimals={false} />
        <Tooltip
          labelFormatter={value => formatDate(String(value), true)}
          formatter={value => typeof value === "number" ? format(value) : value}
          isAnimationActive={false}
          contentStyle={{ background: "var(--surface)", border: "1px solid var(--line-strong)", borderRadius: 10, color: "var(--text)", padding: "9px 12px" }}
          labelStyle={{ color: "var(--muted)", marginBottom: 4 }}
          cursor={{ stroke: "var(--chart-comparison)", strokeDasharray: "4 4" }}
        />
        {secondary && !forecastFrom && <Line name={secondary} type="monotone" dataKey="secondary" stroke="var(--chart-comparison)" strokeWidth={1.5} strokeDasharray="5 6" dot={false} isAnimationActive={false} />}
        <Area name={primary} type={forecastFrom ? "linear" : "monotone"} dataKey="main" stroke={accent} strokeWidth={2.3}
          fill={`url(#${gradient})`} dot={false} activeDot={{ r: 5, fill: accent, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
        {secondary && forecastFrom && <Line name={secondary} type="linear" dataKey="secondary" stroke="var(--chart-forecast)" strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3, fill: "var(--surface)" }} isAnimationActive={false} />}
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}

export function ChartLegend({ primary, secondary, forecast = false }: { primary: string; secondary?: string; forecast?: boolean }) {
  return <div className="chart-legend">
    <span><i />{primary}</span>{secondary && <span><i className={forecast ? "dashed forecast" : "dashed"} />{secondary}</span>}
  </div>;
}
