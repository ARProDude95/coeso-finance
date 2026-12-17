import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { all, demoFlag, setting } from "@/lib/db";
import { COLLECTED } from "@/lib/analytics";

function csv(rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

export async function GET(request: Request) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Sign in to export data." }, { status: 401 });
  if (user.role === "SALESPERSON")
    return NextResponse.json(
      { error: "Your role cannot export company financial data. Ask the owner for access." },
      { status: 403 }
    );

  const url = new URL(request.url);
  const type = url.searchParams.get("type") ?? "transactions";
  const demo = await demoFlag();
  const company = await setting("company_name", "Coeso");
  let body: string;
  let name: string;

  switch (type) {
    case "expenses": {
      const rows = await all<any>(
        `SELECT e.*, c.name AS category_name FROM expenses e LEFT JOIN financial_categories c ON c.id = e.category_id
         WHERE e.demo = ? ORDER BY e.date DESC`,
        [demo]
      );
      body = csv([
        ["Description", "Amount", "Currency", "USD value", "Category", "Date", "Status", "Method", "Recurrence", "Vendor", "Invoice ref", "Notes"],
        ...rows.map((e) => [
          e.description,
          e.amount,
          e.currency,
          e.base_amount.toFixed(2),
          e.category_name,
          e.date,
          e.status,
          e.method,
          e.recurrence,
          e.vendor,
          e.invoice_ref,
          e.notes,
        ]),
      ]);
      name = "coeso-expenses";
      break;
    }
    case "clients": {
      const rows = await all<any>(
        `SELECT c.*, u.name AS owner, COALESCE((SELECT SUM(${COLLECTED}) FROM transactions t WHERE t.client_id = c.id),0) AS revenue
         FROM clients c LEFT JOIN users u ON u.id = c.salesperson_id WHERE c.demo = ? ORDER BY c.name`,
        [demo]
      );
      body = csv([
        ["Client", "Company", "Email", "Phone", "Category", "Source", "Owner", "Revenue (USD)", "Added"],
        ...rows.map((c) => [c.name, c.company, c.email, c.phone, c.category, c.source, c.owner, Number(c.revenue).toFixed(2), c.created_at?.slice(0, 10)]),
      ]);
      name = "coeso-clients";
      break;
    }
    case "deals": {
      const rows = await all<any>(
        `SELECT d.*, c.name AS client_name, u.name AS owner FROM deals d
         LEFT JOIN clients c ON c.id = d.client_id LEFT JOIN users u ON u.id = d.salesperson_id
         WHERE d.demo = ? ORDER BY d.created_at DESC`,
        [demo]
      );
      body = csv([
        ["Deal", "Client", "Owner", "Value", "Currency", "USD value", "Stage", "Expected close"],
        ...rows.map((d) => [d.name, d.client_name, d.owner, d.value, d.currency, d.base_amount.toFixed(2), d.status, d.expected_close]),
      ]);
      name = "coeso-deals";
      break;
    }
    case "subscriptions": {
      const rows = await all<any>(
        `SELECT s.*, p.name AS plan_name FROM subscriptions s LEFT JOIN subscription_plans p ON p.id = s.plan_id WHERE s.demo = ? ORDER BY s.start_date DESC`,
        [demo]
      );
      body = csv([
        ["Customer", "Email", "Plan", "Amount", "Currency", "Interval", "Start", "Renewal", "Status", "Payment status", "Cancelled"],
        ...rows.map((s) => [s.customer_name, s.email, s.plan_name, s.amount, s.currency, s.interval, s.start_date, s.renewal_date, s.status, s.payment_status, s.cancelled_at]),
      ]);
      name = "coeso-subscriptions";
      break;
    }
    case "goals": {
      const rows = await all<any>("SELECT * FROM goals WHERE demo = ? ORDER BY start_date DESC", [demo]);
      body = csv([
        ["Goal", "Metric", "Period", "Target", "Currency", "Start", "End", "Priority", "Status", "Description"],
        ...rows.map((g) => [g.name, g.metric, g.period, g.target_amount, g.currency, g.start_date, g.end_date, g.priority, g.status, g.description]),
      ]);
      name = "coeso-goals";
      break;
    }
    default: {
      let sql = `SELECT t.*, s.name AS stream_name, c.name AS category_name, u.name AS salesperson_name
        FROM transactions t LEFT JOIN revenue_streams s ON s.id = t.stream_id
        LEFT JOIN financial_categories c ON c.id = t.category_id LEFT JOIN users u ON u.id = t.salesperson_id
        WHERE t.demo = ?`;
      const params: any[] = [demo];
      const q = url.searchParams.get("q");
      const stream = url.searchParams.get("stream");
      const status = url.searchParams.get("status");
      const client = url.searchParams.get("client");
      const from = url.searchParams.get("from");
      const to = url.searchParams.get("to");
      if (q) {
        sql += " AND (lower(t.title) LIKE ? OR lower(t.code) LIKE ? OR lower(COALESCE(t.client_name,'')) LIKE ?)";
        const like = `%${q.toLowerCase()}%`;
        params.push(like, like, like);
      }
      if (stream) {
        sql += " AND t.stream_id = ?";
        params.push(Number(stream));
      }
      if (status) {
        sql += " AND t.status = ?";
        params.push(status);
      }
      if (client) {
        sql += " AND t.client_id = ?";
        params.push(Number(client));
      }
      if (from) {
        sql += " AND t.tx_date >= ?";
        params.push(from);
      }
      if (to) {
        sql += " AND t.tx_date <= ?";
        params.push(to);
      }
      sql += " ORDER BY t.tx_date DESC, t.id DESC";
      const rows = await all<any>(sql, params);
      body = csv([
        ["Code", "Title", "Client", "Stream", "Category", "Salesperson", "Date", "Payment date", "Status", "Type", "Method", "Invoice", "Amount", "Currency", "Rate to USD", "USD value", "Notes"],
        ...rows.map((t) => [
          t.code,
          t.title,
          t.client_name,
          t.stream_name,
          t.category_name,
          t.salesperson_name,
          t.tx_date,
          t.payment_date,
          t.status,
          t.recurrence,
          t.method,
          t.invoice_no,
          t.amount,
          t.currency,
          t.rate_to_usd,
          t.base_amount.toFixed(2),
          t.notes,
        ]),
      ]);
      name = "coeso-transactions";
    }
  }

  const header = `# ${company} Finance export · ${new Date().toISOString().slice(0, 10)}${demo ? " · DEMO DATA (fictional)" : ""}\r\n`;
  return new NextResponse(header + body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
