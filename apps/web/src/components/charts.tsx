"use client";

import { useMemo } from "react";

export interface SeriesPoint {
  date: string;
  revenue: string;
  newSubscribers: number;
}

/** 30-day revenue line (gradient area) + new subscribers bars. Pure SVG, no chart dependency. */
export function RevenueChart({ data }: { data: SeriesPoint[] }) {
  const W = 720;
  const H = 230;
  const padL = 48;
  const padR = 14;
  const padT = 16;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const geo = useMemo(() => {
    const n = Math.max(data.length, 1);
    const revs = data.map((d) => Number(d.revenue) / 1e6);
    const maxRev = niceMax(Math.max(...revs, 0));
    const maxSubs = Math.max(...data.map((d) => d.newSubscribers), 1);
    const x = (i: number) => padL + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
    const baseY = padT + innerH;
    const y = (v: number) => baseY - (v / maxRev) * innerH;
    const line = revs.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const area = `${line} L${x(n - 1).toFixed(1)},${baseY} L${x(0).toFixed(1)},${baseY} Z`;
    const barW = Math.max(3, Math.min(10, innerW / n - 3));
    const bars = data.map((d, i) => {
      const h = (d.newSubscribers / maxSubs) * (innerH * 0.32);
      return { key: i, x: x(i) - barW / 2, y: baseY - h, w: barW, h };
    });
    const dots = data
      .map((d, i) => ({ i, v: Number(d.revenue), x: x(i), y: y(Number(d.revenue) / 1e6), date: d.date }))
      .filter((p) => p.v > 0);
    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({ y: baseY - f * innerH, label: shortNum(maxRev * f) }));
    const xLabels = [0, Math.floor((n - 1) / 2), n - 1].map((i) => ({ x: x(i), label: data[i]?.date.slice(5) ?? "" }));
    return { line, area, bars, dots, yTicks, xLabels };
  }, [data, innerW, innerH, padL, padT]);

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Revenue and new subscribers over the last 30 days">
        <defs>
          <linearGradient id="rev-line" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#2B9BFF" />
            <stop offset="1" stopColor="#12C98F" />
          </linearGradient>
          <linearGradient id="rev-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2B9BFF" stopOpacity="0.26" />
            <stop offset="1" stopColor="#12C98F" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {geo.yTicks.map((t, i) => (
          <g key={i}>
            <line x1={padL} x2={W - padR} y1={t.y} y2={t.y} stroke="rgba(11,45,90,0.14)" strokeDasharray="3 5" strokeWidth="1" />
            <text x={padL - 8} y={t.y + 4} textAnchor="end" fontSize="10.5" fill="#5b7d9e" fontFamily="var(--font-mono)">
              {t.label}
            </text>
          </g>
        ))}
        {geo.bars.map((b) => (
          <rect key={b.key} x={b.x} y={b.y} width={b.w} height={Math.max(b.h, 0)} rx={2} fill="#2B9BFF" opacity={0.22} />
        ))}
        <path d={geo.area} fill="url(#rev-area)" />
        <path d={geo.line} fill="none" stroke="url(#rev-line)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        {geo.dots.map((d) => (
          <circle key={d.i} cx={d.x} cy={d.y} r={3.2} fill="#ffffff" stroke="#0e9468" strokeWidth="1.8">
            <title>{`${d.date}: ${shortNum(d.v / 1e6)}`}</title>
          </circle>
        ))}
        {geo.xLabels.map((l, i) => (
          <text key={i} x={l.x} y={H - 8} textAnchor={i === 0 ? "start" : i === geo.xLabels.length - 1 ? "end" : "middle"} fontSize="10.5" fill="#5b7d9e" fontFamily="var(--font-mono)">
            {l.label}
          </text>
        ))}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-4 text-[12px] text-faint">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full gradient-bg" /> Revenue (tokens/day)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-[2px] bg-accent/35" /> New subscribers
        </span>
      </div>
    </div>
  );
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

function shortNum(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  if (v === 0) return "0";
  return v < 1 ? v.toFixed(2) : v.toFixed(0);
}
