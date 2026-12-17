"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RANGE_OPTIONS, type RangeKey } from "@/lib/dates";
import { Icon } from "./icons";

type Item = {
  name: string;
  label: string;
  type?: "select" | "text" | "date";
  options?: { value: string; label: string }[];
  placeholder?: string;
  width?: number;
};

export function Filters({ items }: { items: Item[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [text, setText] = useState<Record<string, string>>({});
  const timer = useRef<any>(null);
  const searchName = items.find((i) => i.type === "text")?.name;

  useEffect(() => {
    if (!searchName) return;
    setText((t) => ({ ...t, [searchName]: params.get(searchName) ?? "" }));
  }, [params, searchName]);

  const push = (mutate: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(params.toString());
    mutate(p);
    router.push(`${pathname}?${p.toString()}`);
  };

  const setParam = (name: string, value: string) => {
    push((p) => {
      if (value) p.set(name, value);
      else p.delete(name);
    });
  };

  const active = items.filter((i) => params.get(i.name)).length;

  return (
    <div className="inline-form" style={{ gap: 10 }}>
      {items.map((item) => {
        if (item.type === "text") {
          return (
            <div className="field" key={item.name} style={{ minWidth: item.width ?? 220 }}>
              <label htmlFor={`f-${item.name}`}>{item.label}</label>
              <div style={{ position: "relative" }}>
                <input
                  id={`f-${item.name}`}
                  className="input"
                  style={{ paddingLeft: 30 }}
                  placeholder={item.placeholder ?? "Search…"}
                  value={text[item.name] ?? params.get(item.name) ?? ""}
                  onChange={(e) => {
                    const value = e.target.value;
                    setText((t) => ({ ...t, [item.name]: value }));
                    clearTimeout(timer.current);
                    timer.current = setTimeout(() => setParam(item.name, value), 320);
                  }}
                />
                <span style={{ position: "absolute", left: 10, top: 10, pointerEvents: "none" }}>
                  <Icon name="search" size={13} className="muted" />
                </span>
              </div>
            </div>
          );
        }
        if (item.type === "date") {
          return (
            <div className="field" key={item.name}>
              <label htmlFor={`f-${item.name}`}>{item.label}</label>
              <input
                id={`f-${item.name}`}
                className="input"
                type="date"
                value={params.get(item.name) ?? ""}
                onChange={(e) => setParam(item.name, e.target.value)}
              />
            </div>
          );
        }
        return (
          <div className="field" key={item.name}>
            <label htmlFor={`f-${item.name}`}>{item.label}</label>
            <select
              id={`f-${item.name}`}
              className="select"
              value={params.get(item.name) ?? ""}
              onChange={(e) => setParam(item.name, e.target.value)}
            >
              {(item.options ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      {active > 0 && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            router.push(pathname);
            setText({});
          }}
        >
          <Icon name="x" size={13} />
          Clear filters
        </button>
      )}
    </div>
  );
}

export function RangeBar({
  basePath,
  active,
  from,
  to,
  keep,
}: {
  basePath: string;
  active: RangeKey;
  from?: string;
  to?: string;
  keep?: Record<string, string>;
}) {
  const router = useRouter();
  const params = useSearchParams();

  const go = (patch: Record<string, string>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    router.push(`${basePath}?${p.toString()}`);
  };

  return (
    <div className="btn-row">
      <div className="field">
        <label htmlFor="range-select">Period</label>
        <select
          id="range-select"
          className="select"
          value={active}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "custom") {
              const today = new Date().toISOString().slice(0, 10);
              go({ range: v, from: from ?? today.slice(0, 8) + "01", to: to ?? today });
            } else go({ range: v, from: "", to: "" });
          }}
          style={{ minWidth: 170 }}
        >
          {RANGE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {active === "custom" && (
        <>
          <div className="field">
            <label htmlFor="range-from">From</label>
            <input
              id="range-from"
              className="input"
              type="date"
              value={from ?? ""}
              onChange={(e) => go({ from: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="range-to">To</label>
            <input
              id="range-to"
              className="input"
              type="date"
              value={to ?? ""}
              onChange={(e) => go({ to: e.target.value })}
            />
          </div>
        </>
      )}
      {keep &&
        Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" value={v} readOnly />)}
    </div>
  );
}
