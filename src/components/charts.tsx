"use client";

import React, { useMemo, useState } from "react";
import { fmtMoney } from "@/lib/format";

function money(v: number, currency: string) {
  return fmtMoney(v, currency, { compact: Math.abs(v) >= 10000 });
}

function niceMax(v: number) {
  if (v <= 0) return 100;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  const mult = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return mult * pow;
}

export function LineChart({
  labels,
  series,
  currency = "USD",
  height = 260,
  area = true,
  showLegend = true,
}: {
  labels: string[];
  series: { name: string; values: number[]; color: string }[];
  currency?: string;
  height?: number;
  area?: boolean;
  showLegend?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = height;
  const padTop = 12;
  const padBottom = 16;
  const maxVal = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const n = Math.max(1, labels.length - 1);
  const xFor = (i: number) => (i / n) * W;
  const yFor = (v: number) => H - padBottom - (v / maxVal) * (H - padTop - padBottom);

  const paths = useMemo(
    () =>
      series.map((s) => {
        let d = "";
        s.values.forEach((v, i) => {
          d += `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`;
        });
        const areaD = `${d}L${W},${H - padBottom}L0,${H - padBottom}Z`;
        return { d, areaD };
      }),
    [series, maxVal, H]
  );

  const gridLines = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div>
      {showLegend && (
        <div className="legend mb-16">
          {series.map((s) => (
            <span key={s.name}>
              <span className="sw" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            height,
            fontSize: 10,
            color: "var(--muted)",
            width: 52,
            textAlign: "right",
            paddingBottom: padBottom,
            paddingTop: padTop,
          }}
        >
          {gridLines
            .slice()
            .reverse()
            .map((g) => (
              <span key={g}>{money(maxVal * g, currency)}</span>
            ))}
        </div>
        <div
          className="chart-shell"
          style={{ flex: 1, height }}
          onMouseLeave={() => setHover(null)}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            width="100%"
            height={height}
            style={{ display: "block", overflow: "visible" }}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const rel = (e.clientX - rect.left) / rect.width;
              const idx = Math.round(rel * n);
              setHover(Math.max(0, Math.min(labels.length - 1, idx)));
            }}
          >
            <defs>
              {series.map((s, i) => (
                <linearGradient key={s.name} id={`grad-${i}-${s.color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={s.color} stopOpacity="0" />
                </linearGradient>
              ))}
            </defs>
            {gridLines.map((g) => (
              <line
                key={g}
                x1="0"
                x2={W}
                y1={H - padBottom - g * (H - padTop - padBottom)}
                y2={H - padBottom - g * (H - padTop - padBottom)}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {area &&
              series.map((s, i) => (
                <path
                  key={`a-${s.name}`}
                  d={paths[i].areaD}
                  fill={`url(#grad-${i}-${s.color.replace("#", "")})`}
                />
              ))}
            {series.map((s, i) => (
              <path
                key={`l-${s.name}`}
                d={paths[i].d}
                fill="none"
                stroke={s.color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {hover !== null && (
              <line
                x1={xFor(hover)}
                x2={xFor(hover)}
                y1={0}
                y2={H - padBottom}
                stroke="rgba(255,255,255,0.25)"
                strokeWidth="1"
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {hover !== null && (
            <div
              className="chart-tip"
              style={{
                left: `${(hover / Math.max(1, labels.length - 1)) * 100}%`,
                top: `${Math.min(...series.map((s) => (s.values[hover] ?? 0) / maxVal)) >= 0 ? 24 : 24}px`,
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 3 }}>{labels[hover]}</div>
              {series.map((s) => (
                <div key={s.name} style={{ color: s.color }}>
                  {s.name}: {fmtMoney(s.values[hover] ?? 0, currency)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 10,
          color: "var(--muted)",
          marginTop: 6,
          paddingLeft: 60,
        }}
      >
        {labels.map((l, i) =>
          labels.length <= 12 || i % Math.ceil(labels.length / 8) === 0 ? <span key={i}>{l}</span> : null
        )}
      </div>
    </div>
  );
}

export function BarChart({
  data,
  currency = "USD",
  height = 200,
  color = "#22C55E",
  showValues = false,
}: {
  data: { label: string; value: number; color?: string }[];
  currency?: string;
  height?: number;
  color?: string;
  showValues?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(1, ...data.map((d) => d.value)));
  const longLabels = data.some((d) => d.label.length > 3);
  const labelStep = data.length > 10 && longLabels ? 2 : 1;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height, paddingTop: 16 }}>
        {data.map((d, i) => (
          <div
            key={`${d.label}-${i}`}
            style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%", position: "relative" }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            {hover === i && (
              <div className="chart-tip" style={{ left: "50%", top: `${100 - (d.value / max) * 88}%` }}>
                {d.label}: {fmtMoney(d.value, currency)}
              </div>
            )}
            {showValues && i % labelStep === 0 && (
              <div className="bar-val" style={{ fontSize: 9.5, color: "var(--muted)", textAlign: "center", marginBottom: 4, whiteSpace: "nowrap" }}>
                {money(d.value, currency)}
              </div>
            )}
            <div
              style={{
                height: `${Math.max(d.value > 0 ? 2 : 0, (d.value / max) * 100)}%`,
                background: hover === i ? "#4ade80" : d.color ?? color,
                borderRadius: "5px 5px 2px 2px",
                transition: "height .45s ease, background .15s",
                opacity: d.value === 0 ? 0.25 : 1,
              }}
            />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        {data.map((d, i) => (
          <span key={i} style={{ flex: 1, minWidth: 0, textAlign: "center", fontSize: 9.5, color: "var(--muted)", whiteSpace: "nowrap" }}>
            {i % labelStep === 0 ? d.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

export function DonutChart({
  data,
  currency = "USD",
  size = 190,
  thickness = 22,
  centerLabel,
  centerValue,
}: {
  data: { label: string; value: number; color: string }[];
  currency?: string;
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const [hover, setHover] = useState<number | null>(null);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div style={{ display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={thickness} />
          {total > 0 &&
            data.map((d, i) => {
              const frac = Math.max(0, d.value) / total;
              const len = frac * c;
              const el = (
                <circle
                  key={d.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={d.color}
                  strokeWidth={hover === i ? thickness + 5 : thickness}
                  strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                  strokeDashoffset={-offset}
                  strokeLinecap="round"
                  style={{ transition: "stroke-width .15s", cursor: "default" }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              );
              offset += len;
              return el;
            })}
        </svg>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            pointerEvents: "none",
          }}
        >
          <div>
            <div style={{ fontSize: 16, fontWeight: 650, letterSpacing: "-0.02em" }}>
              {hover !== null ? fmtMoney(data[hover].value, currency, { compact: true }) : centerValue ?? fmtMoney(total, currency, { compact: true })}
            </div>
            <div style={{ fontSize: 10, color: "var(--muted)", maxWidth: size - thickness * 3, margin: "2px auto 0" }}>
              {hover !== null ? data[hover].label : centerLabel ?? "Total"}
            </div>
          </div>
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 150, display: "flex", flexDirection: "column", gap: 7 }}>
        {data.slice(0, 8).map((d, i) => (
          <div
            key={d.label}
            style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, cursor: "default", opacity: hover === null || hover === i ? 1 : 0.6 }}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span style={{ width: 8, height: 8, borderRadius: 3, background: d.color, flexShrink: 0 }} />
            <span className="truncate" style={{ flex: 1, color: "var(--text-2)" }}>
              {d.label}
            </span>
            <span style={{ color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
              {total > 0 ? `${((d.value / total) * 100).toFixed(0)}%` : "0%"}
            </span>
          </div>
        ))}
        {data.length === 0 && <div className="muted small">No data in this range.</div>}
      </div>
    </div>
  );
}

export function Sparkline({ values, color = "#22C55E", width = 100, height = 30 }: { values: number[]; color?: string; width?: number; height?: number }) {
  const max = Math.max(1, ...values);
  const min = Math.min(...values, 0);
  const n = Math.max(1, values.length - 1);
  const pts = values.map((v, i) => `${(i / n) * width},${height - ((v - min) / (max - min || 1)) * height}`);
  return (
    <svg width={width} height={height} style={{ display: "block", overflow: "visible" }}>
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Ring({ percent, size = 54, thickness = 5, color = "#22C55E", label }: { percent: number; size?: number; thickness?: number; color?: string; label?: string }) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent));
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={thickness} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={thickness}
          strokeDasharray={`${(p / 100) * c} ${c}`}
          strokeLinecap="round"
        />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: 10.5, fontWeight: 600 }}>
        {label ?? `${p.toFixed(0)}%`}
      </div>
    </div>
  );
}
