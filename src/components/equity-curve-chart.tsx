"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { EquityPoint } from "@/lib/stats";
import { T } from "./prefs";

const money = (v: number) =>
  v.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function EquityCurveChart({ points }: { points: EquityPoint[] }) {
  if (points.length === 0) {
    return <p className="text-sm text-zinc-500"><T>{"Close a trade to start your equity curve."}</T></p>;
  }
  // Start the line at zero so the first trade shows as a move.
  const data = [{ n: 0, equity: 0, date: "", pnl: 0 }, ...points.map((p, i) => ({ ...p, n: i + 1 }))];
  const up = points[points.length - 1].equity >= 0;
  const color = up ? "#16a34a" : "#dc2626";

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 16, left: 8 }}>
          <CartesianGrid stroke="currentColor" strokeOpacity={0.08} vertical={false} />
          <XAxis
            dataKey="n"
            tickLine={false}
            axisLine={false}
            fontSize={12}
            stroke="currentColor"
            strokeOpacity={0.5}
          />
          <YAxis
            tickFormatter={money}
            tickLine={false}
            axisLine={false}
            fontSize={12}
            width={72}
            stroke="currentColor"
            strokeOpacity={0.5}
          />
          <ReferenceLine y={0} stroke="currentColor" strokeOpacity={0.3} />
          <Tooltip
            formatter={(v) => [money(Number(v)), "Equity"]}
            labelFormatter={(_, payload) => {
              const p = payload?.[0]?.payload as { n: number; date: string } | undefined;
              if (!p || p.n === 0) return "Start";
              return `Trade ${p.n} · ${new Date(p.date).toLocaleDateString()}`;
            }}
          />
          <Area
            type="linear"
            dataKey="equity"
            stroke={color}
            strokeWidth={2}
            fill={color}
            fillOpacity={0.12}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
