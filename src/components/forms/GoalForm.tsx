import { GOAL_PRIORITIES, GOAL_STATUSES, CURRENCIES } from "@/lib/types";
import { periodRange } from "@/lib/dates";
import { SelectField, TextField } from "@/components/ui";
import { GoalPeriodFields } from "./GoalPeriodFields";
import type { Stream, Person } from "@/lib/lookups";

export function GoalForm({
  goal,
  streams,
  people,
  teams,
  defaultCurrency = "USD",
}: {
  goal?: any;
  streams: Stream[];
  people: Person[];
  teams: { id: number; name: string }[];
  defaultCurrency?: string;
}) {
  const period = goal?.period ?? "Monthly";
  const range = periodRange(period);

  return (
    <div className="form-grid">
      {goal && <input type="hidden" name="id" value={goal.id} />}
      <TextField name="name" label="Goal name" defaultValue={goal?.name} required full placeholder="e.g. Q3 revenue target" />
      <SelectField
        name="metric"
        label="Goal applies to"
        defaultValue={goal?.metric ?? "Total revenue"}
        options={[
          { value: "Total revenue", label: "Total revenue" },
          { value: "Revenue stream", label: "A revenue stream" },
          { value: "Salesperson", label: "A salesperson" },
          { value: "Sales team", label: "A sales team" },
        ]}
      />
      <GoalPeriodFields
        defaultPeriod={period}
        defaultStart={goal?.start_date ?? range.start}
        defaultEnd={goal?.end_date ?? range.end}
      />
      <SelectField
        name="stream_id"
        label="Revenue stream (if applicable)"
        defaultValue={goal?.stream_id ?? ""}
        options={[{ value: "", label: "None" }, ...streams.map((s) => ({ value: s.id, label: s.name }))]}
      />
      <SelectField
        name="user_id"
        label="Salesperson (if applicable)"
        defaultValue={goal?.user_id ?? ""}
        options={[{ value: "", label: "None" }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
      />
      <SelectField
        name="team_id"
        label="Sales team (if applicable)"
        defaultValue={goal?.team_id ?? ""}
        options={[{ value: "", label: "None" }, ...teams.map((t) => ({ value: t.id, label: t.name }))]}
      />
      <TextField name="target_amount" label="Target amount" type="number" step="0.01" min="0" defaultValue={goal?.target_amount} required />
      <SelectField
        name="currency"
        label="Currency"
        defaultValue={goal?.currency ?? defaultCurrency}
        options={CURRENCIES.map((c) => ({ value: c, label: c }))}
      />
      <SelectField name="priority" label="Priority" defaultValue={goal?.priority ?? "Medium"} options={GOAL_PRIORITIES.map((p) => ({ value: p, label: p }))} />
      <SelectField name="status" label="Status" defaultValue={goal?.status ?? "Not Started"} options={GOAL_STATUSES.map((p) => ({ value: p, label: p }))} />
      <div className="field full">
        <label htmlFor="goal-desc">Description</label>
        <textarea className="textarea" id="goal-desc" name="description" defaultValue={goal?.description ?? ""} placeholder="What this goal covers and why it matters" />
      </div>
    </div>
  );
}
