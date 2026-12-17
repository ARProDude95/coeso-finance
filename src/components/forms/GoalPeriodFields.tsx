"use client";

import { useState } from "react";
import { GOAL_PERIODS } from "@/lib/types";
import { periodRange, periodMatches, prettyDate } from "@/lib/dates";

export function GoalPeriodFields({
  defaultPeriod,
  defaultStart,
  defaultEnd,
}: {
  defaultPeriod: string;
  defaultStart: string;
  defaultEnd: string;
}) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);

  const mismatch = startDate && endDate && !periodMatches(period, startDate, endDate);
  const expected = periodRange(period, startDate || defaultStart);

  return (
    <>
      <div className="field">
        <label htmlFor="period">Period</label>
        <select
          className="select"
          id="period"
          name="period"
          value={period}
          onChange={(e) => {
            const next = e.target.value;
            setPeriod(next);
            // Default to the current period (this month, this quarter, this year).
            const r = periodRange(next);
            setStartDate(r.start);
            setEndDate(r.end);
          }}
        >
          {GOAL_PERIODS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="start_date">Start date</label>
        <input
          className="input"
          id="start_date"
          name="start_date"
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          required
        />
      </div>
      <div className="field">
        <label htmlFor="end_date">End date</label>
        <input
          className="input"
          id="end_date"
          name="end_date"
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          required
        />
      </div>
      {mismatch && (
        <div
          className="field full"
          role="alert"
          style={{
            fontSize: 12,
            color: "#fcd34d",
            background: "var(--warn-soft)",
            border: "1px solid rgba(251,191,36,0.25)",
            borderRadius: 9,
            padding: "9px 12px",
          }}
        >
          These dates do not match the {period} period. A {period.toLowerCase()} goal should run from{" "}
          {prettyDate(expected.start)} to {prettyDate(expected.end)}. Adjust the dates or choose another period before saving.
        </div>
      )}
    </>
  );
}
