"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { coverageData, trendData } from "@/data/platform";

const colors = ["#2dd4bf", "#22c55e", "#38bdf8", "#f59e0b", "#ef4444", "#a3e635"];

export type DistributionDatum = { name: string; value: number };

export function ExecutionTrend() {
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={trendData}>
          <defs>
            <linearGradient id="passed" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#2dd4bf" stopOpacity={0.5} />
              <stop offset="95%" stopColor="#2dd4bf" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
          <XAxis dataKey="name" tick={{ fill: "#8aa09d", fontSize: 12 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fill: "#8aa09d", fontSize: 12 }} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={{ background: "#07100f", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 8 }} />
          <Area type="monotone" dataKey="passed" stroke="#2dd4bf" fill="url(#passed)" strokeWidth={2} />
          <Area type="monotone" dataKey="failed" stroke="#f87171" fill="transparent" strokeWidth={2} />
          <Area type="monotone" dataKey="flaky" stroke="#f59e0b" fill="transparent" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CoverageBars() {
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={coverageData}>
          <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
          <XAxis dataKey="name" tick={{ fill: "#8aa09d", fontSize: 12 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fill: "#8aa09d", fontSize: 12 }} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={{ background: "#07100f", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 8 }} />
          <Bar dataKey="value" radius={[6, 6, 0, 0]}>
            {coverageData.map((_, index) => (
              <Cell key={index} fill={colors[index % colors.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BrowserDistribution() {
  const data: DistributionDatum[] = [
    { name: "Chrome", value: 48 },
    { name: "Firefox", value: 22 },
    { name: "Safari", value: 18 },
    { name: "Edge", value: 12 }
  ];

  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} innerRadius={62} outerRadius={96} paddingAngle={4} dataKey="value">
            {data.map((_, index) => (
              <Cell key={index} fill={colors[index % colors.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={{ background: "#07100f", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 8 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
