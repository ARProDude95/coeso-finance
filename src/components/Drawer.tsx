"use client";

import React, { useRef, useState, useTransition } from "react";
import { Icon } from "./icons";
import type { ActionResult } from "./ui";

export function Drawer({
  label,
  icon = "plus",
  title,
  subtitle,
  action,
  children,
  submitLabel = "Save",
  variant = "primary",
  triggerClassName,
  wide,
  hideTriggerLabel,
}: {
  label: string;
  icon?: string;
  title: string;
  subtitle?: string;
  action: (formData: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  submitLabel?: string;
  variant?: "primary" | "ghost" | "gold" | "default";
  triggerClassName?: string;
  wide?: boolean;
  hideTriggerLabel?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      try {
        const res = await action(fd);
        if (res?.ok) {
          ref.current?.close();
          window.location.reload();
        } else {
          setError(res?.error || "Could not save. Check the values and try again.");
        }
      } catch (err: any) {
        setError(err?.message || "Something went wrong.");
      }
    });
  };

  return (
    <>
      <button
        type="button"
        className={triggerClassName ?? `btn btn-${variant}`}
        onClick={() => {
          setError(null);
          ref.current?.showModal();
        }}
      >
        <Icon name={icon} size={15} />
        {!hideTriggerLabel && <span className="btn-label">{label}</span>}
      </button>
      <dialog
        ref={ref}
        className="drawer"
        style={wide ? { width: "min(720px, 100vw)" } : undefined}
        onClick={(e) => {
          if (e.target === ref.current) ref.current?.close();
        }}
      >
        <div className="drawer-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <div className="card-title-sub">{subtitle}</div>}
          </div>
          <button type="button" className="icon-btn" onClick={() => ref.current?.close()} aria-label="Close">
            <Icon name="x" size={15} />
          </button>
        </div>
        <form onSubmit={submit} className="drawer-body">
          {children}
          {error && (
            <div
              className="mt-16"
              style={{
                fontSize: 12,
                color: "#fca5a5",
                background: "var(--danger-soft)",
                border: "1px solid rgba(248,113,113,0.3)",
                padding: "9px 12px",
                borderRadius: 9,
              }}
            >
              {error}
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => ref.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Saving…" : submitLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function ActionForm({
  action,
  children,
  submitLabel = "Save changes",
  className = "",
  small,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  submitLabel?: string;
  className?: string;
  small?: boolean;
}) {
  const [state, setState] = useState<{ error?: string; ok?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setState(null);
        startTransition(async () => {
          try {
            const res = await action(fd);
            setState(res?.ok ? { ok: true } : { error: res?.error ?? "Could not save." });
            if (res?.ok) window.location.reload();
          } catch (err: any) {
            setState({ error: err?.message ?? "Something went wrong." });
          }
        });
      }}
    >
      {children}
      <div className="btn-row mt-16" style={{ justifyContent: "flex-end" }}>
        {state?.error && <span style={{ fontSize: 12, color: "#fca5a5", marginRight: "auto" }}>{state.error}</span>}
        <button type="submit" className={`btn btn-primary ${small ? "btn-sm" : ""}`} disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
