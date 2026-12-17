"use client";

import { Icon } from "./icons";

export function PrintButton({ label = "Download PDF" }: { label?: string }) {
  return (
    <button type="button" className="btn btn-gold no-print" onClick={() => window.print()}>
      <Icon name="print" size={15} /> {label}
    </button>
  );
}
