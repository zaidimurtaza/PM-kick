"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { ChartSpec } from "@/lib/agent/types";

/** Palette drawn from the app's label colors so charts match the rest of Pulse. */
const COLORS = [
  "hsl(38 92% 50%)", "hsl(217 91% 60%)", "hsl(160 84% 39%)", "hsl(0 84% 60%)",
  "hsl(262 83% 58%)", "hsl(189 94% 43%)", "hsl(330 81% 60%)", "hsl(25 95% 53%)",
  "hsl(173 80% 40%)", "hsl(215 16% 47%)",
];

const AXIS = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

const tooltipStyle = {
  background: "hsl(var(--card-solid))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 8,
  fontSize: 12,
  color: "hsl(var(--foreground))",
};

/**
 * Renders a chart the agent requested via the `render_chart` tool. The data is
 * whatever the model passed, which it is instructed to source from tool results
 * — so this is a presentation layer only, never a source of truth.
 */
export function AgentChart({ spec }: { spec: ChartSpec }) {
  const { type, title, valueLabel, data } = spec;
  const name = valueLabel || "value";

  return (
    <div className="mt-3 rounded-xl border border-border bg-[hsl(var(--card-solid))] p-4">
      <h4 className="mb-3 text-sm font-semibold text-foreground">{title}</h4>
      <div className="h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          {type === "pie" ? (
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={88} label={{ fontSize: 11 }}>
                {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          ) : type === "line" ? (
            <LineChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tick={AXIS} stroke="hsl(var(--border))" />
              <YAxis tick={AXIS} stroke="hsl(var(--border))" />
              <Tooltip contentStyle={tooltipStyle} />
              <Line type="monotone" dataKey="value" name={name} stroke={COLORS[0]} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          ) : type === "area" ? (
            <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tick={AXIS} stroke="hsl(var(--border))" />
              <YAxis tick={AXIS} stroke="hsl(var(--border))" />
              <Tooltip contentStyle={tooltipStyle} />
              <Area type="monotone" dataKey="value" name={name} stroke={COLORS[0]} fill={COLORS[0]} fillOpacity={0.2} />
            </AreaChart>
          ) : (
            <BarChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="label" tick={AXIS} stroke="hsl(var(--border))" />
              <YAxis tick={AXIS} stroke="hsl(var(--border))" />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
              <Bar dataKey="value" name={name} radius={[4, 4, 0, 0]}>
                {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Bar>
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
