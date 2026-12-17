import { all, demoFlag } from "./db";

export type Stream = { id: number; name: string; color: string; target_amount: number; archived: number; description?: string };
export type Category = { id: number; name: string; kind: string; color: string };
export type Person = {
  id: number;
  name: string;
  email: string;
  role: string;
  team_id: number | null;
  commission_rate: number;
  commission_fixed: number;
  target_amount: number;
  status: string;
  join_date: string;
};
export type ClientRow = { id: number; name: string; company: string | null; email: string | null };

export function streams(includeArchived = false): Stream[] {
  return all<Stream>(
    `SELECT id, name, color, target_amount, archived, description FROM revenue_streams
     WHERE ${includeArchived ? "1=1" : "archived = 0"} ORDER BY name`
  );
}

export function categories(kind: "revenue" | "expense"): Category[] {
  return all<Category>(
    "SELECT id, name, kind, color FROM financial_categories WHERE kind = ? AND archived = 0 ORDER BY name",
    [kind]
  );
}

export function people(activeOnly = false): Person[] {
  return all<Person>(
    `SELECT id, name, email, role, team_id, commission_rate, commission_fixed, target_amount, status, join_date
     FROM users ${activeOnly ? "WHERE status = 'Active'" : ""} ORDER BY name`
  );
}

export function clients(): ClientRow[] {
  return all<ClientRow>("SELECT id, name, company, email FROM clients WHERE demo = ? ORDER BY name", [demoFlag()]);
}

export function plans() {
  return all<any>(
    "SELECT id, name, amount, currency, interval, description, archived FROM subscription_plans WHERE archived = 0 ORDER BY amount"
  );
}

export function teams() {
  return all<any>("SELECT id, name, description, target_amount FROM sales_teams WHERE demo = ? ORDER BY name", [
    demoFlag(),
  ]);
}
