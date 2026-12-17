import React from "react";
import { Icon } from "./icons";
import { fmtMoney, initials } from "@/lib/format";

export type ActionResult = { ok: boolean; error?: string; message?: string };

export function PageHead({
  eyebrow,
  title,
  sub,
  actions,
}: {
  eyebrow?: string;
  title: string;
  sub?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {actions && <div className="head-actions">{actions}</div>}
    </div>
  );
}

export function Card({
  children,
  className = "",
  id,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <div className={`card ${className}`} id={id}>
      {children}
    </div>
  );
}

export function CardHead({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="card-head">
      <div>
        <h2>{title}</h2>
        {sub && <div className="card-title-sub">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

export function Kpi({
  label,
  value,
  icon,
  delta,
  foot,
  accent,
}: {
  label: string;
  value: string;
  icon?: string;
  delta?: number | null;
  foot?: React.ReactNode;
  accent?: string;
}) {
  return (
    <div className="card kpi">
      <div className="kpi-label">
        {icon && (
          <span className="kpi-icon" style={accent ? { background: `${accent}1f`, color: accent } : undefined}>
            <Icon name={icon} size={14} />
          </span>
        )}
        {label}
      </div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-foot">
        {delta !== undefined && delta !== null && (
          <span className={`trend ${delta > 0 ? "up" : delta < 0 ? "down" : "flat"}`}>
            {delta > 0 ? "▲" : delta < 0 ? "▼" : "•"} {Math.abs(delta).toFixed(1)}%
          </span>
        )}
        {foot}
      </div>
    </div>
  );
}

const BADGE_MAP: Record<string, string> = {
  Paid: "green",
  Active: "green",
  Won: "green",
  Achieved: "green",
  "On Track": "green",
  "In Stock": "green",
  Completed: "green",
  Pending: "amber",
  "Partially Paid": "gold",
  "At Risk": "amber",
  Overdue: "red",
  Cancelled: "grey",
  Refunded: "violet",
  Missed: "red",
  Lost: "red",
  "Past Due": "red",
  "Not Started": "grey",
  Draft: "grey",
  Lead: "grey",
  Contacted: "blue",
  Negotiation: "amber",
  "Proposal Sent": "blue",
  Critical: "red",
  High: "amber",
  Medium: "blue",
  Low: "grey",
  Recurring: "gold",
  "One-time": "grey",
  Owner: "gold",
  "Finance Manager": "green",
  "Sales Manager": "blue",
  Salesperson: "violet",
  Archived: "grey",
};

export function Badge({ children, tone }: { children: React.ReactNode; tone?: string }) {
  const label = typeof children === "string" ? children : "";
  const cls = tone ?? BADGE_MAP[label] ?? "grey";
  return <span className={`badge ${cls}`}>{children}</span>;
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {sub && <div>{sub}</div>}
      {action && <div className="mt-16">{action}</div>}
    </div>
  );
}

export function Progress({ value, gold }: { value: number; gold?: boolean }) {
  return (
    <div className={`progress ${gold ? "gold" : ""}`}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Avatar({ name, size }: { name: string; size?: "lg" }) {
  return <span className={`avatar ${size === "lg" ? "lg" : ""}`}>{initials(name)}</span>;
}

export function Money({ value, currency = "USD", decimals = 0 }: { value: number; currency?: string; decimals?: number }) {
  return <span className="tnum">{fmtMoney(value, currency, { decimals })}</span>;
}

export function SelectField({
  name,
  label,
  options,
  defaultValue,
  value,
  required,
  full,
}: {
  name: string;
  label: string;
  options: { value: string | number; label: string }[];
  defaultValue?: string | number;
  value?: string | number;
  required?: boolean;
  full?: boolean;
}) {
  return (
    <div className={`field ${full ? "full" : ""}`}>
      <label htmlFor={name}>{label}</label>
      <select className="select" id={name} name={name} defaultValue={value ?? defaultValue ?? ""} required={required}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function TextField({
  name,
  label,
  type = "text",
  defaultValue,
  placeholder,
  required,
  full,
  step,
  min,
  max,
  value,
  readOnly,
}: {
  name: string;
  label: string;
  type?: string;
  defaultValue?: string | number | null;
  placeholder?: string;
  required?: boolean;
  full?: boolean;
  step?: string;
  min?: string | number;
  max?: string | number;
  value?: string | number;
  readOnly?: boolean;
}) {
  return (
    <div className={`field ${full ? "full" : ""}`}>
      <label htmlFor={name}>{label}</label>
      <input
        className="input"
        id={name}
        name={name}
        type={type}
        defaultValue={defaultValue ?? undefined}
        value={value}
        readOnly={readOnly}
        placeholder={placeholder}
        required={required}
        step={step}
        min={min}
        max={max}
      />
    </div>
  );
}

export function Note({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "warn" }) {
  return (
    <div
      style={{
        fontSize: 11.5,
        color: tone === "warn" ? "#fcd34d" : "var(--muted)",
        background: tone === "warn" ? "var(--warn-soft)" : "rgba(255,255,255,0.03)",
        border: `1px solid ${tone === "warn" ? "rgba(251,191,36,0.2)" : "var(--line)"}`,
        borderRadius: 9,
        padding: "8px 11px",
        lineHeight: 1.5,
      }}
    >
      {children}
    </div>
  );
}
