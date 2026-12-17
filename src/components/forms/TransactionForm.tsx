import { PAYMENT_METHODS, CURRENCIES, TX_STATUSES } from "@/lib/types";
import { todayStr } from "@/lib/dates";
import type { Stream, Category, Person, ClientRow } from "@/lib/lookups";
import { SelectField, TextField, Note } from "@/components/ui";

export function TransactionForm({
  tx,
  streams,
  categories,
  clients,
  people,
  defaultClient,
}: {
  tx?: any;
  streams: Stream[];
  categories: Category[];
  clients: ClientRow[];
  people: Person[];
  defaultClient?: number;
}) {
  return (
    <>
      {tx && <input type="hidden" name="id" value={tx.id} />}
      <div className="form-grid">
        <TextField name="title" label="Transaction title" defaultValue={tx?.title} required full placeholder="e.g. Coeso Plus cohort — March" />
        <TextField name="amount" label="Amount" type="number" step="0.01" min="0" defaultValue={tx?.amount} required />
        <SelectField
          name="currency"
          label="Currency"
          defaultValue={tx?.currency ?? "USD"}
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
        />
        <SelectField
          name="stream_id"
          label="Revenue stream"
          defaultValue={tx?.stream_id ?? ""}
          options={[{ value: "", label: "Select a stream" }, ...streams.map((s) => ({ value: s.id, label: s.name }))]}
        />
        <SelectField
          name="category_id"
          label="Revenue category"
          defaultValue={tx?.category_id ?? ""}
          options={[{ value: "", label: "Select a category" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <SelectField
          name="client_id"
          label="Client"
          defaultValue={tx?.client_id ?? defaultClient ?? ""}
          options={[{ value: "", label: "No client / new client" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <TextField name="new_client_name" label="Or add a new client name" defaultValue="" placeholder="Optional" />
        <SelectField
          name="salesperson_id"
          label="Salesperson / owner"
          defaultValue={tx?.salesperson_id ?? ""}
          options={[{ value: "", label: "Unassigned" }, ...people.map((p) => ({ value: p.id, label: `${p.name} (${p.role.replace("_", " ").toLowerCase()})` }))]}
        />
        <TextField name="tx_date" label="Transaction date" type="date" defaultValue={tx?.tx_date ?? todayStr()} required />
        <TextField name="payment_date" label="Payment date" type="date" defaultValue={tx?.payment_date ?? ""} />
        <SelectField
          name="method"
          label="Payment method"
          defaultValue={tx?.method ?? "Bank Transfer"}
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))}
        />
        <SelectField
          name="status"
          label="Payment status"
          defaultValue={tx?.status ?? "Pending"}
          options={TX_STATUSES.map((s) => ({ value: s, label: s }))}
        />
        <SelectField
          name="recurrence"
          label="Type"
          defaultValue={tx?.recurrence ?? "One-time"}
          options={[
            { value: "One-time", label: "One-time" },
            { value: "Recurring", label: "Recurring" },
          ]}
        />
        <TextField name="invoice_no" label="Invoice / reference" defaultValue={tx?.invoice_no ?? ""} placeholder="INV-1042" />
        {!tx && (
          <TextField
            name="paid_amount"
            label="Amount received now (for part payments)"
            type="number"
            step="0.01"
            min="0"
            defaultValue=""
            placeholder="Leave empty to use the full amount"
          />
        )}
        <div className="field full">
          <label htmlFor="notes">Notes</label>
          <textarea className="textarea" id="notes" name="notes" defaultValue={tx?.notes ?? ""} placeholder="Context, terms or follow-up" />
        </div>
        <div className="field full">
          <label htmlFor="attachment">Attachment (optional, up to 2 MB)</label>
          <input className="input" id="attachment" name="attachment" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" />
          {tx?.attachment_name && <span className="muted small">Current file: {tx.attachment_name}</span>}
        </div>
      </div>
      <div className="mt-16">
        <Note>
          Only received payments count as collected revenue. Marking a transaction Paid records a full payment. Pending and
          overdue amounts are reported separately.
        </Note>
      </div>
    </>
  );
}
