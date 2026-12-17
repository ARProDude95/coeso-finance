import { get, run, transaction, nowIso } from "./db";
import { subscriptionStats } from "./analytics";
import { notifyIfEnabled } from "./notify";
import { addMonths, prettyDate, todayStr } from "./dates";
import { fmtMoney } from "./format";

export function intervalMonths(interval: string): number {
  if (interval === "annual" || interval === "yearly") return 12;
  if (interval === "quarterly") return 3;
  return 1;
}

export async function renewalLookups(): Promise<{ streamId: number | null; categoryId: number | null }> {
  const stream =
    (await get<any>(
      "SELECT id FROM revenue_streams WHERE archived = 0 AND lower(name) LIKE '%membership%' ORDER BY id LIMIT 1"
    )) ?? (await get<any>("SELECT id FROM revenue_streams WHERE archived = 0 ORDER BY id LIMIT 1"));
  const category =
    (await get<any>(
      "SELECT id FROM financial_categories WHERE kind = 'revenue' AND archived = 0 AND lower(name) LIKE '%membership%' ORDER BY id LIMIT 1"
    )) ?? (await get<any>("SELECT id FROM financial_categories WHERE kind = 'revenue' AND archived = 0 ORDER BY id LIMIT 1"));
  return { streamId: stream?.id ?? null, categoryId: category?.id ?? null };
}

/**
 * Creates one pending revenue transaction for a subscription renewal period.
 * The invoice number (SUB-<subscription id>-<due date>) stops double billing.
 */
export async function createRenewalTransaction(
  sub: any,
  dueDate: string,
  lookups?: { streamId: number | null; categoryId: number | null }
): Promise<number | null> {
  const demo = Number(sub.demo ?? 0);
  const invoiceNo = `SUB-${sub.id}-${dueDate}`;
  const existing = await get<any>("SELECT id FROM transactions WHERE invoice_no = ? AND demo = ?", [invoiceNo, demo]);
  if (existing) return null;

  const look = lookups ?? (await renewalLookups());
  const rate = Number(sub.rate_to_usd) || 1;
  const amount = Number(sub.amount);
  const now = nowIso();
  const planName = sub.plan_name ? `${sub.plan_name} renewal` : "Subscription renewal";

  const info = await run(
    `INSERT INTO transactions (code, title, amount, currency, rate_to_usd, base_amount, category_id, stream_id, client_name,
      salesperson_id, tx_date, payment_date, method, status, recurrence, invoice_no, notes, demo, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      "TMP",
      `${sub.customer_name} — ${planName}`,
      amount,
      sub.currency || "USD",
      rate,
      amount * rate,
      look.categoryId,
      look.streamId,
      sub.customer_name,
      null,
      dueDate,
      null,
      "Subscription",
      "Pending",
      "Recurring",
      invoiceNo,
      `Renewal charge for the ${sub.interval} subscription. Record the payment when it is received.`,
      demo,
      null,
      now,
      now,
    ]
  );
  const txId = Number(info.lastInsertRowid);
  await run("UPDATE transactions SET code = ? WHERE id = ?", [`CTX-${String(txId).padStart(5, "0")}`, txId]);
  return txId;
}

/**
 * Bills every active subscription whose renewal date has arrived.
 * Each due period creates a pending revenue transaction, then the renewal date moves forward.
 */
export async function processDueRenewals(today = todayStr()) {
  const lookups = await renewalLookups();
  let billed = 0;
  let subscriptions = 0;

  await transaction(async () => {
    const stats = await subscriptionStats();
    for (const sub of stats.rows) {
      if (sub.status !== "Active" || !sub.renewal_date) continue;
      let due: string = sub.renewal_date;
      if (due > today) continue;
      let cycles = 0;
      while (due <= today && cycles < 12) {
        const txId = await createRenewalTransaction(sub, due, lookups);
        if (txId) billed += 1;
        due = addMonths(due, intervalMonths(sub.interval));
        cycles += 1;
      }
      if (cycles === 0) continue;
      await run(
        "UPDATE subscriptions SET renewal_date = ?, payment_status = 'Pending', cancelled_at = NULL, last_billed_at = ? WHERE id = ?",
        [due, nowIso(), sub.id]
      );
      subscriptions += 1;
    }
  });

  return { billed, subscriptions };
}

/**
 * Sends one past-due alert per subscription per day for failed or past-due payments.
 */
export async function notifyPastDueSubscriptions(today = todayStr()) {
  const stats = await subscriptionStats();
  let sent = 0;
  for (const sub of stats.pastDue) {
    if (sub.past_due_notified_at === today) continue;
    const since = sub.renewal_date ? ` due on ${prettyDate(sub.renewal_date)}` : "";
    const added = await notifyIfEnabled(
      "notify_payments",
      "payment_overdue",
      "Subscription payment past due",
      `${sub.customer_name} has not paid ${fmtMoney(sub.amount, sub.currency)} for a subscription${since}. Follow up to collect it.`,
      "danger"
    );
    if (!added) continue;
    await run("UPDATE subscriptions SET past_due_notified_at = ? WHERE id = ?", [today, sub.id]);
    sent += 1;
  }
  return sent;
}

export async function runBilling(today = todayStr()) {
  const renewals = await processDueRenewals(today);
  const alerts = await notifyPastDueSubscriptions(today);
  return { ...renewals, alerts };
}
