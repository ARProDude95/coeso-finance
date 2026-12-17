"use client";

import React, { useRef, useState, useTransition } from "react";
import { Icon } from "./icons";
import type { ActionResult } from "./ui";

export function ConfirmAction({
  action,
  id,
  idName = "id",
  label = "Delete",
  icon = "trash",
  title = "Delete this record?",
  message = "This action cannot be undone.",
  confirmLabel = "Delete",
  compact = true,
  triggerClassName,
  extra,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  id: number | string;
  idName?: string;
  label?: string;
  icon?: string | null;
  title?: string;
  message?: string;
  confirmLabel?: string;
  compact?: boolean;
  triggerClassName?: string;
  extra?: Record<string, string | number>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <button
        type="button"
        className={triggerClassName ?? (compact ? "icon-btn" : "btn btn-danger")}
        title={label}
        aria-label={label}
        onClick={() => {
          setError(null);
          ref.current?.showModal();
        }}
      >
        {icon ? <Icon name={icon} size={compact ? 14 : 15} /> : null}
        {!compact && label}
      </button>
      <dialog ref={ref} className="confirm">
        <h3 style={{ fontSize: 15 }}>{title}</h3>
        <p className="muted small" style={{ marginTop: 8, lineHeight: 1.6 }}>
          {message}
        </p>
        {error && <p style={{ color: "#fca5a5", fontSize: 12, marginTop: 10 }}>{error}</p>}
        <div className="btn-row mt-16" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-ghost" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={pending}
            onClick={() => {
              const fd = new FormData();
              fd.set(idName, String(id));
              if (extra) for (const [k, v] of Object.entries(extra)) fd.set(k, String(v));
              startTransition(async () => {
                try {
                  const res = await action(fd);
                  if (res?.ok) {
                    ref.current?.close();
                    window.location.reload();
                  } else setError(res?.error ?? "Could not complete the action.");
                } catch (err: any) {
                  setError(err?.message ?? "Something went wrong.");
                }
              });
            }}
          >
            {pending ? "Working…" : confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}

export function InlineButton({
  action,
  payload,
  label,
  icon,
  variant = "default",
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  payload: Record<string, string | number>;
  label: string;
  icon?: string;
  variant?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={`btn btn-${variant} btn-sm`}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const fd = new FormData();
          for (const [k, v] of Object.entries(payload)) fd.set(k, String(v));
          await action(fd);
          window.location.reload();
        })
      }
    >
      {icon && <Icon name={icon} size={13} />}
      {pending ? "…" : label}
    </button>
  );
}
