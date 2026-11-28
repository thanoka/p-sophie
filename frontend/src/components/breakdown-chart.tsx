"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money, number } from "@/lib/demo";

export function BreakdownChart({
  data,
  label,
  series,
  currency = false,
  accent = "var(--chart-series)",
}: {
  data: { name: string; value: number }[];
  label: string;
  series: string;
  currency?: boolean;
  accent?: string;
}) {
  const format = currency ? money : number;
  return (
    <div
      className="chart-shell breakdown-chart"
      role="group"
      aria-label={label}
      style={{ height: Math.max(176, 38 + data.length * 32) }}
    >
      <ResponsiveContainer
        width="100%"
        height="100%"
        initialDimension={{ width: 400, height: 220 }}
      >
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 6, right: 20, bottom: 7, left: 5 }}
          accessibilityLayer
        >
          <CartesianGrid
            stroke="var(--line)"
            horizontal={false}
            strokeDasharray="3 5"
          />
          <XAxis
            type="number"
            allowDecimals={currency}
            tickFormatter={(value) =>
              currency ? money(Number(value), 0) : number(Number(value))
            }
            tick={{ fill: "var(--subtle)", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            dataKey="name"
            type="category"
            width={88}
            tick={{ fill: "var(--text)", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            formatter={(value) =>
              typeof value === "number" ? format(value) : value
            }
            cursor={{ fill: "var(--accent-tint)" }}
            contentStyle={{
              background: "var(--surface)",
              border: "1px solid var(--line-strong)",
              borderRadius: 9,
              color: "var(--text)",
            }}
            itemStyle={{ color: "var(--accent-ink)" }}
            labelStyle={{ color: "var(--text)" }}
          />
          <Bar
            dataKey="value"
            name={series}
            fill={accent}
            maxBarSize={16}
            radius={[0, 4, 4, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
