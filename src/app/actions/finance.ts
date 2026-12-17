"use server";

import { revalidatePath } from "next/cache";
import {
  all,
  get,
  run,
  transaction,
  nowIso,
  logActivity,
  setting,
  setSetting,
  demoFlag,
  hashPassword,
} from "@/lib/db";
import { getSession, type SessionUser } from "@/lib/auth";
import { can, MILESTONES, type Permission } from "@/lib/types";
import { notify, notifyIfEnabled } from "@/lib/notify";
import { COLLECTED, goalProgress, rateFor } from "@/lib/analytics";
import { seedDemo, clearDemo } from "@/lib/seed";
import { createRenewalTransaction, intervalMonths, notifyPastDueSubscriptions, runBilling } from "@/lib/billing";
import { companyGoalId, companyGoalKey } from "@/lib/companyGoal";
import { restoreLiveBackup } from "@/lib/backup";
import { monthStart, todayStr, addMonths, periodRange, periodMatches, prettyDate } from "@/lib/dates";
import { fmtMoney } from "@/lib/format";
import type { ActionResult } from "@/components/ui";

// ------------------------------------------------------------------ helpers

async function guard(permission?: Permission): Promise<{ user: SessionUser | null; error: string | null }> {
  const user = await getSession();
  if (!user) return { user: null, error: "Your session expired. Sign in again." };
  if (permission && !can(user.role, permission))
    return { user: null, error: "You do not have permission to do this. Ask the owner for access." };
  return { user, error: null };
}

const s = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const n = (fd: FormData, key: string) => {
  const v = Number(String(fd.get(key) ?? "").replace(/,/g, ""));
  return Number.isFinite(v) ? v : 0;
};
const idOrNull = (fd: FormData, key: string) => {
  const v = s(fd, key);
  return v && v !== "0" ? Number(v) : null;
};

function ok(message?: string): ActionResult {
  revalidatePath("/", "layout");
  return { ok: true, message };
}
function fail(error: string): ActionResult {
  return { ok: false, error };
}

async function syncMilestones() {
  const goals = await all<any>("SELECT * FROM goals WHERE demo = ? AND end_date >= ?", [
    await demoFlag(),
    addMonths(todayStr(), -1),
  ]);
  for (const goal of goals) {
    const p = await goalProgress(goal);
    for (const t of MILESTONES) {
      if (p.percent < t) continue;
      const existing = await get<any>("SELECT id FROM goal_milestones WHERE goal_id = ? AND threshold = ?", [goal.id, t]);
      if (existing) continue;
      await run("INSERT INTO goal_milestones (goal_id, threshold, reached_at) VALUES (?, ?, ?)", [goal.id, t, nowIso()]);
      if (t === 100) {
        await notifyIfEnabled(
          "notify_targets",
          "target_achieved",
          "Target achieved 🎉",
          `${goal.name} reached 100% of its target.`,
          "success"
        );
      } else {
        await notifyIfEnabled(
          "notify_milestones",
          "revenue_milestone",
          `${t}% milestone reached`,
          `${goal.name} passed ${t}% of its target.`,
          t >= 90 ? "success" : "info"
        );
      }
    }
  }
}

async function checkRevenueMilestone(addedBase: number) {
  const row = await get<any>(
    `SELECT COALESCE(SUM(${COLLECTED}),0) AS v FROM transactions t WHERE t.demo = ?`,
    [await demoFlag()]
  );
  const total = Number(row?.v ?? 0);
  const before = total - addedBase;
  const step = 100000;
  if (Math.floor(total / step) > Math.floor(before / step) && total >= step) {
    await notifyIfEnabled(
      "notify_milestones",
      "revenue_milestone",
      "Revenue milestone",
      `Collected revenue passed ${fmtMoney(Math.floor(total / step) * step, "USD", { compact: true })}.`,
      "success"
    );
  }
}

async function recomputeStatus(txId: number) {
  const tx = await get<any>("SELECT base_amount, status, tx_date FROM transactions WHERE id = ?", [txId]);
  if (!tx) return;
  if (tx.status === "Refunded" || tx.status === "Cancelled") return;
  const paid = Number(
    (await get<any>("SELECT COALESCE(SUM(base_amount),0) AS v FROM payments WHERE transaction_id = ?", [txId]))?.v ?? 0
  );
  let status = tx.status;
  if (paid >= tx.base_amount - 0.01) status = "Paid";
  else if (paid > 0) status = "Partially Paid";
  if (status !== tx.status) {
    await run("UPDATE transactions SET status = ?, updated_at = ? WHERE id = ?", [status, nowIso(), txId]);
  }
}

async function syncCommission(txId: number) {
  if (await setting("commission_enabled", "1") !== "1") return;
  const tx = await get<any>(
    `SELECT t.*, u.commission_rate, u.commission_fixed FROM transactions t
     JOIN users u ON u.id = t.salesperson_id WHERE t.id = ?`,
    [txId]
  );
  if (!tx || !tx.salesperson_id) return;
  if (tx.status === "Refunded" || tx.status === "Cancelled") {
    await run("DELETE FROM commissions WHERE transaction_id = ? AND status = 'Pending'", [txId]);
    return;
  }
  const paidBase = Number(
    (await get<any>("SELECT COALESCE(SUM(base_amount),0) AS v FROM payments WHERE transaction_id = ?", [txId]))?.v ?? 0
  );
  if (paidBase <= 0) return;
  const amount = (paidBase * Number(tx.commission_rate ?? 0)) / 100 + Number(tx.commission_fixed ?? 0);
  const existing = await get<any>("SELECT id, status FROM commissions WHERE transaction_id = ? AND user_id = ?", [
    txId,
    tx.salesperson_id,
  ]);
  if (existing) {
    if (existing.status === "Pending")
      await run("UPDATE commissions SET amount = ?, rate = ? WHERE id = ?", [amount, tx.commission_rate, existing.id]);
  } else {
    await run(
      `INSERT INTO commissions (user_id, transaction_id, amount, rate, fixed, status, earned_on, demo, created_at)
       VALUES (?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
      [
        tx.salesperson_id,
        txId,
        amount,
        Number(tx.commission_rate ?? 0),
        Number(tx.commission_fixed ?? 0),
        tx.tx_date,
        await demoFlag(),
        nowIso(),
      ]
    );
  }
}

async function attachmentFrom(fd: FormData): Promise<{ name: string | null; data: string | null }> {
  const file = fd.get("attachment");
  if (!(file instanceof File) || file.size === 0) return { name: null, data: null };
  if (file.size > 2 * 1024 * 1024) throw new Error("The attachment must be 2 MB or smaller.");
  const buf = Buffer.from(await file.arrayBuffer());
  return {
    name: file.name,
    data: `data:${file.type || "application/octet-stream"};base64,${buf.toString("base64")}`,
  };
}

// ------------------------------------------------------------------ transactions

export async function saveTransaction(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:revenue");
  if (!user) return fail(error!);

  const id = idOrNull(fd, "id");
  const title = s(fd, "title");
  const amount = n(fd, "amount");
  const currency = s(fd, "currency") || "USD";
  const txDate = s(fd, "tx_date") || todayStr();
  const status = s(fd, "status") || "Pending";
  const clientId = idOrNull(fd, "client_id");
  const newClient = s(fd, "new_client_name");

  if (title.length < 2) return fail("Add a transaction title.");
  if (amount <= 0) return fail("The amount must be more than zero.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate)) return fail("Choose a valid transaction date.");

  const rate = currency === "USD" ? 1 : await rateFor(currency);
  const base = amount * rate;

  try {
    const attach = await attachmentFrom(fd);

    let txId = id ?? 0;
    await transaction(async () => {
      let resolvedClient = clientId;
      if (!resolvedClient && newClient) {
        const found = await get<any>("SELECT id FROM clients WHERE name = ? AND demo = ?", [newClient, await demoFlag()]);
        resolvedClient =
          found?.id ??
          Number(
            (await run(
              "INSERT INTO clients (name, company, salesperson_id, demo, created_at) VALUES (?, ?, ?, ?, ?)",
              [newClient, newClient, idOrNull(fd, "salesperson_id"), await demoFlag(), nowIso()]
            )).lastInsertRowid
          );
      }
      const clientName = resolvedClient
        ? (await get<any>("SELECT name FROM clients WHERE id = ?", [resolvedClient]))?.name ?? newClient
        : newClient || null;

      if (!id) {
        const dup = await get<any>(
          `SELECT id FROM transactions WHERE demo = ? AND lower(title) = lower(?) AND amount = ? AND tx_date = ?`,
          [await demoFlag(), title, amount, txDate]
        );
        if (dup) throw new Error("A transaction with the same title, amount and date already exists.");
      }

      const fields = [
        title,
        amount,
        currency,
        rate,
        base,
        idOrNull(fd, "category_id"),
        idOrNull(fd, "stream_id"),
        resolvedClient,
        clientName,
        idOrNull(fd, "salesperson_id"),
        txDate,
        s(fd, "payment_date") || null,
        s(fd, "method") || null,
        status,
        s(fd, "recurrence") || "One-time",
        s(fd, "invoice_no") || null,
        s(fd, "notes") || null,
        attach.name,
        attach.data,
      ];

      if (id) {
        await run(
          `UPDATE transactions SET title=?, amount=?, currency=?, rate_to_usd=?, base_amount=?, category_id=?, stream_id=?,
           client_id=?, client_name=?, salesperson_id=?, tx_date=?, payment_date=?, method=?, status=?, recurrence=?,
           invoice_no=?, notes=?, attachment_name=COALESCE(?, attachment_name), attachment_data=COALESCE(?, attachment_data),
           updated_at=? WHERE id = ?`,
          [...fields, nowIso(), id]
        );
      } else {
        txId = Number(
          (await run(
            `INSERT INTO transactions (title, amount, currency, rate_to_usd, base_amount, category_id, stream_id, client_id,
             client_name, salesperson_id, tx_date, payment_date, method, status, recurrence, invoice_no, notes,
             attachment_name, attachment_data, demo, created_by, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [...fields, await demoFlag(), user.id, nowIso(), nowIso()]
          )).lastInsertRowid
        );
        await run("UPDATE transactions SET code = ? WHERE id = ?", [`CTX-${String(txId).padStart(5, "0")}`, txId]);
      }

      // record the payment history when money has been received
      const paidNow = n(fd, "paid_amount");
      const existingPaid = Number(
        (await get<any>("SELECT COALESCE(SUM(base_amount),0) AS v FROM payments WHERE transaction_id = ?", [txId]))?.v ?? 0
      );
      if ((status === "Paid" || status === "Partially Paid") && paidNow > 0) {
        const paidCurrency = s(fd, "paid_currency") || currency;
        const paidRate = paidCurrency === "USD" ? 1 : await rateFor(paidCurrency);
        await run(
          `INSERT INTO payments (transaction_id, amount, currency, rate_to_usd, base_amount, paid_at, method, reference, notes, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [txId, paidNow, paidCurrency, paidRate, paidNow * paidRate, s(fd, "payment_date") || txDate, s(fd, "method") || null, s(fd, "invoice_no") || null, user.id, nowIso()]
        );
        await run("UPDATE transactions SET payment_date = COALESCE(payment_date, ?) WHERE id = ?", [s(fd, "payment_date") || txDate, txId]);
        await recomputeStatus(txId);
      } else if (status === "Paid" && existingPaid <= 0) {
        await run(
          `INSERT INTO payments (transaction_id, amount, currency, rate_to_usd, base_amount, paid_at, method, reference, notes, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [txId, amount, currency, rate, base, s(fd, "payment_date") || txDate, s(fd, "method") || null, s(fd, "invoice_no") || null, user.id, nowIso()]
        );
        await run("UPDATE transactions SET payment_date = COALESCE(payment_date, ?) WHERE id = ?", [s(fd, "payment_date") || txDate, txId]);
      }
      if (status === "Refunded") {
        await run("DELETE FROM commissions WHERE transaction_id = ? AND status = 'Pending'", [txId]);
      } else {
        await syncCommission(txId);
      }
    });

    await logActivity(user, id ? "Updated" : "Created", "transaction", txId, `${title} — ${fmtMoney(amount, currency, { decimals: 2 })}`);
    if (!id) {
      if (status === "Paid") {
        await notifyIfEnabled("notify_payments", "payment_received", "New payment received", `${fmtMoney(amount, currency)} received for ${title}.`, "success");
      }
      await checkRevenueMilestone(base);
      await syncMilestones();
    }
    return ok(id ? "Transaction updated." : "Transaction created.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the transaction.");
  }
}

export async function deleteTransaction(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:revenue");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const tx = await get<any>("SELECT title, demo FROM transactions WHERE id = ?", [id]);
  if (!tx) return fail("This transaction no longer exists.");
  if (tx.demo !== await demoFlag()) return fail("This transaction is in another workspace.");
  await transaction(async () => {
    await run("DELETE FROM commissions WHERE transaction_id = ?", [id]);
    await run("DELETE FROM payments WHERE transaction_id = ?", [id]);
    await run("DELETE FROM transactions WHERE id = ?", [id]);
  });
  await logActivity(user, "Deleted", "transaction", id, tx.title);
  return ok("Transaction deleted.");
}

export async function addPayment(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:revenue");
  if (!user) return fail(error!);
  const txId = Number(fd.get("transaction_id"));
  const amount = n(fd, "amount");
  const currency = s(fd, "currency") || "USD";
  const paidAt = s(fd, "paid_at") || todayStr();
  if (!txId) return fail("Choose a transaction.");
  if (amount <= 0) return fail("Enter a payment amount above zero.");
  const tx = await get<any>("SELECT * FROM transactions WHERE id = ?", [txId]);
  if (!tx) return fail("This transaction no longer exists.");
  if (tx.status === "Cancelled") return fail("Cancelled transactions cannot receive payments.");
  const rate = currency === "USD" ? 1 : await rateFor(currency);
  try {
    await transaction(async () => {
      await run(
        `INSERT INTO payments (transaction_id, amount, currency, rate_to_usd, base_amount, paid_at, method, reference, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [txId, amount, currency, rate, amount * rate, paidAt, s(fd, "method") || null, s(fd, "reference") || null, s(fd, "notes") || null, user.id, nowIso()]
      );
      await run("UPDATE transactions SET payment_date = ?, updated_at = ? WHERE id = ?", [paidAt, nowIso(), txId]);
      await recomputeStatus(txId);
      await syncCommission(txId);
    });
    await logActivity(user, "Payment recorded", "transaction", txId, `${fmtMoney(amount, currency)} on ${tx.title}`);
    await notifyIfEnabled("notify_payments", "payment_received", "New payment received", `${fmtMoney(amount, currency)} recorded for ${tx.title}.`, "success");
    await checkRevenueMilestone(amount * rate);
    await syncMilestones();
    return ok("Payment recorded.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not record the payment.");
  }
}

export async function deletePayment(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:revenue");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const p = await get<any>("SELECT transaction_id, amount FROM payments WHERE id = ?", [id]);
  if (!p) return fail("This payment no longer exists.");
  await run("DELETE FROM payments WHERE id = ?", [id]);
  await recomputeStatus(p.transaction_id);
  await logActivity(user, "Deleted payment", "transaction", p.transaction_id, `Removed a payment of ${fmtMoney(p.amount)}`);
  return ok("Payment removed.");
}

// ------------------------------------------------------------------ streams

export async function saveStream(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:streams");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const name = s(fd, "name");
  if (name.length < 2) return fail("Give the revenue stream a name.");
  const target = n(fd, "target_amount");
  const color = s(fd, "color") || "#22C55E";
  const desc = s(fd, "description");
  try {
    if (id) {
      await run("UPDATE revenue_streams SET name=?, description=?, target_amount=?, color=? WHERE id=?", [name, desc, target, color, id]);
    } else {
      if (await get<any>("SELECT id FROM revenue_streams WHERE lower(name) = lower(?)", [name]))
        return fail("A revenue stream with this name already exists.");
      await run(
        "INSERT INTO revenue_streams (name, description, target_amount, color, demo, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [name, desc, target, color, await demoFlag(), nowIso()]
      );
    }
    await logActivity(user, id ? "Updated" : "Created", "stream", id ?? name, `Revenue stream: ${name}`);
    return ok("Revenue stream saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the stream.");
  }
}

export async function toggleStreamArchive(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:streams");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const st = await get<any>("SELECT name, archived FROM revenue_streams WHERE id = ?", [id]);
  if (!st) return fail("Stream not found.");
  await run("UPDATE revenue_streams SET archived = ? WHERE id = ?", [st.archived ? 0 : 1, id]);
  await logActivity(user, st.archived ? "Restored" : "Archived", "stream", id, st.name);
  return ok(st.archived ? "Stream restored." : "Stream archived.");
}

export async function deleteStream(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:streams");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const used = await get<any>("SELECT COUNT(*) AS c FROM transactions WHERE stream_id = ?", [id]);
  if (Number(used?.c ?? 0) > 0)
    return fail("This stream has transactions. Archive it instead to keep the financial history.");
  await run("DELETE FROM revenue_streams WHERE id = ?", [id]);
  await logActivity(user, "Deleted", "stream", id, "Removed an unused revenue stream");
  return ok("Stream deleted.");
}

// ------------------------------------------------------------------ goals

export async function saveGoal(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:goals");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const name = s(fd, "name");
  const target = n(fd, "target_amount");
  const start = s(fd, "start_date");
  const end = s(fd, "end_date");
  if (name.length < 2) return fail("Give the goal a name.");
  if (target <= 0) return fail("The target amount must be more than zero.");
  if (!start || !end) return fail("Choose a start and end date.");
  if (start > end) return fail("The end date must be after the start date.");
  const period = s(fd, "period") || "Monthly";
  if (!periodMatches(period, start, end)) {
    const expected = periodRange(period, start);
    return fail(
      `The dates ${prettyDate(start)} → ${prettyDate(end)} do not match the ${period} period. A ${period.toLowerCase()} goal should run from ${prettyDate(expected.start)} to ${prettyDate(expected.end)}. Change the dates or the period, then save again.`
    );
  }
  const metric = s(fd, "metric") || "Total revenue";
  const values = [
    name,
    metric,
    period,
    idOrNull(fd, "stream_id"),
    idOrNull(fd, "user_id"),
    idOrNull(fd, "team_id"),
    target,
    s(fd, "currency") || await setting("base_currency", "USD"),
    start,
    end,
    s(fd, "priority") || "Medium",
    s(fd, "status") || "Not Started",
    s(fd, "description") || null,
  ];
  try {
    if (id) {
      await run(
        `UPDATE goals SET name=?, metric=?, period=?, stream_id=?, user_id=?, team_id=?, target_amount=?, currency=?,
         start_date=?, end_date=?, priority=?, status=?, description=? WHERE id=?`,
        [...values, id]
      );
    } else {
      await run(
        `INSERT INTO goals (name, metric, period, stream_id, user_id, team_id, target_amount, currency, start_date, end_date,
         priority, status, description, demo, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [...values, await demoFlag(), nowIso()]
      );
    }
    await logActivity(user, id ? "Updated" : "Created", "goal", id ?? name, `Goal: ${name}`);
    await syncMilestones();
    return ok("Goal saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the goal.");
  }
}

export async function deleteGoal(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:goals");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const g = await get<any>("SELECT name FROM goals WHERE id = ?", [id]);
  await run("DELETE FROM goal_milestones WHERE goal_id = ?", [id]);
  await run("DELETE FROM goals WHERE id = ?", [id]);
  if (await companyGoalId(await demoFlag() === 1) === id) await setSetting(companyGoalKey(await demoFlag() === 1), "");
  await logActivity(user, "Deleted", "goal", id, g?.name ?? "");
  return ok("Goal deleted.");
}

export async function setCompanyGoal(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error ?? "Only the owner can choose the company goal.");
  const key = companyGoalKey(await demoFlag() === 1);
  const raw = s(fd, "id");
  if (!raw || raw === "0") {
    await setSetting(key, "");
    await logActivity(user, "Cleared", "company-goal", "", "Cleared the pinned company goal");
    return ok("The company goal now follows the company-wide goal automatically.");
  }
  const id = Number(raw);
  const g = await get<any>("SELECT id, name, demo FROM goals WHERE id = ?", [id]);
  if (!g || Number(g.demo) !== await demoFlag()) return fail("That goal was not found.");
  await setSetting(key, String(id));
  await logActivity(user, "Pinned", "company-goal", id, `${g.name} is now the company goal`);
  return ok("Company goal updated.");
}

// ------------------------------------------------------------------ expenses

export async function saveExpense(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:expenses");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const description = s(fd, "description");
  const amount = n(fd, "amount");
  const currency = s(fd, "currency") || "USD";
  if (description.length < 2) return fail("Add a description.");
  if (amount <= 0) return fail("The amount must be more than zero.");
  const rate = currency === "USD" ? 1 : await rateFor(currency);
  const date = s(fd, "date") || todayStr();
  const status = s(fd, "status") || "Paid";
  try {
    if (id) {
      await run(
        `UPDATE expenses SET description=?, amount=?, currency=?, rate_to_usd=?, base_amount=?, category_id=?, date=?, status=?,
         method=?, recurrence=?, vendor=?, invoice_ref=?, notes=? WHERE id=?`,
        [
          description,
          amount,
          currency,
          rate,
          amount * rate,
          idOrNull(fd, "category_id"),
          date,
          status,
          s(fd, "method") || null,
          s(fd, "recurrence") || "One-time",
          s(fd, "vendor") || null,
          s(fd, "invoice_ref") || null,
          s(fd, "notes") || null,
          id,
        ]
      );
    } else {
      await run(
        `INSERT INTO expenses (description, amount, currency, rate_to_usd, base_amount, category_id, date, status, method,
         recurrence, vendor, invoice_ref, notes, demo, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          description,
          amount,
          currency,
          rate,
          amount * rate,
          idOrNull(fd, "category_id"),
          date,
          status,
          s(fd, "method") || null,
          s(fd, "recurrence") || "One-time",
          s(fd, "vendor") || null,
          s(fd, "invoice_ref") || null,
          s(fd, "notes") || null,
          await demoFlag(),
          user.id,
          nowIso(),
        ]
      );
    }
    const limit = Number(await setting("expense_limit", "5000") || 5000);
    if (amount * rate > limit) {
      await notifyIfEnabled("notify_expenses", "expense_limit", "Expense above the alert limit", `${description} is ${fmtMoney(amount, currency)}, above the ${fmtMoney(limit)} limit.`, "warn");
    }
    await logActivity(user, id ? "Updated" : "Created", "expense", id ?? description, `${description} — ${fmtMoney(amount, currency)}`);
    return ok("Expense saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the expense.");
  }
}

export async function deleteExpense(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:expenses");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  await run("DELETE FROM expenses WHERE id = ?", [id]);
  await logActivity(user, "Deleted", "expense", id, "Removed an expense record");
  return ok("Expense deleted.");
}

export async function setExpenseStatus(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:expenses");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const status = s(fd, "status");
  await run("UPDATE expenses SET status = ? WHERE id = ?", [status, id]);
  await logActivity(user, "Updated status", "expense", id, `Expense marked ${status}`);
  return ok("Expense updated.");
}

// ------------------------------------------------------------------ clients

export async function saveClient(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:clients");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const name = s(fd, "name");
  if (name.length < 2) return fail("Add a client name.");
  try {
    if (id) {
      await run(
        `UPDATE clients SET name=?, company=?, email=?, phone=?, category=?, source=?, salesperson_id=?, notes=? WHERE id=?`,
        [name, s(fd, "company") || null, s(fd, "email") || null, s(fd, "phone") || null, s(fd, "category") || null, s(fd, "source") || null, idOrNull(fd, "salesperson_id"), s(fd, "notes") || null, id]
      );
    } else {
      if (await get<any>("SELECT id FROM clients WHERE lower(name) = lower(?) AND demo = ?", [name, await demoFlag()]))
        return fail("A client with this name already exists.");
      await run(
        `INSERT INTO clients (name, company, email, phone, category, source, salesperson_id, notes, demo, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [name, s(fd, "company") || null, s(fd, "email") || null, s(fd, "phone") || null, s(fd, "category") || null, s(fd, "source") || null, idOrNull(fd, "salesperson_id"), s(fd, "notes") || null, await demoFlag(), nowIso()]
      );
    }
    await logActivity(user, id ? "Updated" : "Created", "client", id ?? name, `Client: ${name}`);
    return ok("Client saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the client.");
  }
}

export async function deleteClient(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:clients");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const used = await get<any>("SELECT COUNT(*) AS c FROM transactions WHERE client_id = ?", [id]);
  if (Number(used?.c ?? 0) > 0)
    return fail("This client has revenue history. Keep the record so financial reports stay correct.");
  await run("DELETE FROM clients WHERE id = ?", [id]);
  await logActivity(user, "Deleted", "client", id, "Removed a client without revenue history");
  return ok("Client deleted.");
}

// ------------------------------------------------------------------ deals

export async function saveDeal(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:deals");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const name = s(fd, "name");
  const value = n(fd, "value");
  const currency = s(fd, "currency") || "USD";
  if (name.length < 2) return fail("Add a deal name.");
  if (value <= 0) return fail("The deal value must be more than zero.");
  const rate = currency === "USD" ? 1 : await rateFor(currency);
  const status = s(fd, "status") || "Lead";
  try {
    if (id) {
      await run(
        `UPDATE deals SET name=?, client_id=?, value=?, currency=?, rate_to_usd=?, base_amount=?, stream_id=?, expected_close=?,
         salesperson_id=?, status=?, notes=? WHERE id=?`,
        [name, idOrNull(fd, "client_id"), value, currency, rate, value * rate, idOrNull(fd, "stream_id"), s(fd, "expected_close") || null, idOrNull(fd, "salesperson_id"), status, s(fd, "notes") || null, id]
      );
    } else {
      await run(
        `INSERT INTO deals (name, client_id, value, currency, rate_to_usd, base_amount, stream_id, expected_close, salesperson_id,
         status, notes, demo, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [name, idOrNull(fd, "client_id"), value, currency, rate, value * rate, idOrNull(fd, "stream_id"), s(fd, "expected_close") || null, idOrNull(fd, "salesperson_id"), status, s(fd, "notes") || null, await demoFlag(), nowIso()]
      );
      if (status === "Won") {
        await notifyIfEnabled("notify_deals", "deal_won", "New deal won", `${name} closed at ${fmtMoney(value, currency)}.`, "success");
      }
    }
    await logActivity(user, id ? "Updated" : "Created", "deal", id ?? name, `Deal: ${name} (${status})`);
    return ok("Deal saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the deal.");
  }
}

export async function deleteDeal(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:deals");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  await run("DELETE FROM deals WHERE id = ?", [id]);
  await logActivity(user, "Deleted", "deal", id, "Removed a deal");
  return ok("Deal deleted.");
}

export async function convertDeal(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:revenue");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const deal = await get<any>("SELECT * FROM deals WHERE id = ?", [id]);
  if (!deal) return fail("Deal not found.");
  const client = deal.client_id ? await get<any>("SELECT name FROM clients WHERE id = ?", [deal.client_id]) : null;
  let txId = 0;
  await transaction(async () => {
    txId = Number(
      (await run(
        `INSERT INTO transactions (title, amount, currency, rate_to_usd, base_amount, category_id, stream_id, client_id, client_name,
         salesperson_id, tx_date, payment_date, method, status, recurrence, invoice_no, notes, demo, created_by, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,'Pending','One-time',?,?,?,?,?,?)`,
        [
          deal.name,
          deal.value,
          deal.currency,
          deal.rate_to_usd,
          deal.base_amount,
          null,
          deal.stream_id,
          deal.client_id,
          client?.name ?? null,
          deal.salesperson_id,
          todayStr(),
          `DEAL-${deal.id}`,
          "Created from a won deal. Record the payment when it is received.",
          await demoFlag(),
          user.id,
          nowIso(),
          nowIso(),
        ]
      )).lastInsertRowid
    );
    await run("UPDATE transactions SET code = ? WHERE id = ?", [`CTX-${String(txId).padStart(5, "0")}`, txId]);
    await run("UPDATE deals SET status = 'Won' WHERE id = ?", [id]);
  });
  await logActivity(user, "Converted", "deal", id, `Deal ${deal.name} converted to a pending transaction`);
  return ok("A pending revenue transaction was created from the deal. Record the payment when it arrives.");
}

// ------------------------------------------------------------------ subscriptions

export async function saveSubscription(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:subscriptions");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const customer = s(fd, "customer_name");
  const amount = n(fd, "amount");
  const currency = s(fd, "currency") || "USD";
  const planId = idOrNull(fd, "plan_id");
  if (customer.length < 2) return fail("Add the subscriber name.");
  if (amount <= 0) return fail("The subscription value must be above zero.");
  const interval = s(fd, "interval") || "monthly";
  const rate = currency === "USD" ? 1 : await rateFor(currency);
  const start = s(fd, "start_date") || todayStr();
  const renewal = s(fd, "renewal_date") || addMonths(start, interval === "annual" ? 12 : 1);
  const status = s(fd, "status") || "Active";
  try {
    if (id) {
      await run(
        `UPDATE subscriptions SET customer_name=?, email=?, plan_id=?, amount=?, currency=?, rate_to_usd=?, base_amount=?,
         interval=?, start_date=?, renewal_date=?, status=?, payment_status=?, notes=? WHERE id=?`,
        [customer, s(fd, "email") || null, planId, amount, currency, rate, amount * rate, interval, start, renewal, status, s(fd, "payment_status") || "Paid", s(fd, "notes") || null, id]
      );
    } else {
      await run(
        `INSERT INTO subscriptions (customer_name, email, plan_id, amount, currency, rate_to_usd, base_amount, interval,
         start_date, renewal_date, status, payment_status, notes, demo, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [customer, s(fd, "email") || null, planId, amount, currency, rate, amount * rate, interval, start, renewal, status, s(fd, "payment_status") || "Paid", s(fd, "notes") || null, await demoFlag(), nowIso()]
      );
      if (status === "Active") {
        await notifyIfEnabled("notify_subscriptions", "new_subscription", "New subscriber", `${customer} joined on the ${(await get<any>("SELECT name FROM subscription_plans WHERE id = ?", [planId]))?.name ?? "Coeso Plus"} plan.`, "success");
      }
    }
    await logActivity(user, id ? "Updated" : "Created", "subscription", id ?? customer, `Subscription: ${customer}`);
    return ok("Subscription saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the subscription.");
  }
}

export async function setSubscriptionStatus(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:subscriptions");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const status = s(fd, "status");
  const sub = await get<any>("SELECT customer_name FROM subscriptions WHERE id = ?", [id]);
  if (!sub) return fail("Subscription not found.");
  if (status === "Cancelled") {
    await run("UPDATE subscriptions SET status = 'Cancelled', cancelled_at = ?, past_due_notified_at = NULL WHERE id = ?", [todayStr(), id]);
    await notifyIfEnabled("notify_subscriptions", "subscription_cancelled", "Subscription cancelled", `${sub.customer_name} cancelled their subscription.`, "warn");
  } else if (status === "Active") {
    await run("UPDATE subscriptions SET status = 'Active', payment_status = 'Paid', cancelled_at = NULL, past_due_notified_at = NULL WHERE id = ?", [id]);
  } else {
    await run("UPDATE subscriptions SET status = ?, cancelled_at = NULL WHERE id = ?", [status, id]);
  }
  await logActivity(user, "Updated status", "subscription", id, `${sub.customer_name} → ${status}`);
  return ok("Subscription updated.");
}

export async function renewSubscription(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:subscriptions");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const sub = await get<any>(
    `SELECT s.*, p.name AS plan_name FROM subscriptions s LEFT JOIN subscription_plans p ON p.id = s.plan_id WHERE s.id = ?`,
    [id]
  );
  if (!sub) return fail("Subscription not found.");
  const due = sub.renewal_date || todayStr();
  const next = addMonths(due, intervalMonths(sub.interval));
  let txId: number | null = null;
  await transaction(async () => {
    txId = await createRenewalTransaction(sub, due);
    await run(
      "UPDATE subscriptions SET renewal_date = ?, status = 'Active', payment_status = 'Pending', cancelled_at = NULL, past_due_notified_at = NULL, last_billed_at = ? WHERE id = ?",
      [next, nowIso(), id]
    );
    await logActivity(
      user,
      "Renewed",
      "subscription",
      id,
      `${sub.customer_name} renewed to ${next}${txId ? ` — pending transaction #${txId}` : ""}`
    );
  });
  return ok(
    txId
      ? "Subscription renewed. A pending revenue transaction was created for the new period."
      : "Subscription renewed. This period already has a renewal transaction."
  );
}

export async function runSubscriptionBilling(): Promise<ActionResult> {
  const { user, error } = await guard("manage:subscriptions");
  if (!user) return fail(error!);
  const res = await runBilling();
  await logActivity(
    user,
    "Ran billing",
    "subscription",
    "billing",
    `${res.billed} pending renewal transaction(s) for ${res.subscriptions} subscription(s), ${res.alerts} past-due alert(s)`
  );
  return ok(
    `Billing finished: ${res.billed} pending renewal transaction${res.billed === 1 ? "" : "s"} created and ${res.alerts} past-due alert${res.alerts === 1 ? "" : "s"} sent.`
  );
}

export async function deleteSubscription(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:subscriptions");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  await run("DELETE FROM subscriptions WHERE id = ?", [id]);
  await logActivity(user, "Deleted", "subscription", id, "Removed a subscription record");
  return ok("Subscription deleted.");
}

export async function savePlan(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:subscriptions");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const name = s(fd, "name");
  const amount = n(fd, "amount");
  if (name.length < 2) return fail("Add a plan name.");
  if (amount <= 0) return fail("The plan price must be above zero.");
  if (id) {
    await run("UPDATE subscription_plans SET name=?, amount=?, currency=?, interval=?, description=? WHERE id=?", [
      name,
      amount,
      s(fd, "currency") || "USD",
      s(fd, "interval") || "monthly",
      s(fd, "description") || null,
      id,
    ]);
  } else {
    await run("INSERT INTO subscription_plans (name, amount, currency, interval, description, demo) VALUES (?,?,?,?,?,?)", [
      name,
      amount,
      s(fd, "currency") || "USD",
      s(fd, "interval") || "monthly",
      s(fd, "description") || null,
      await demoFlag(),
    ]);
  }
  await logActivity(user, id ? "Updated" : "Created", "plan", id ?? name, `Subscription plan: ${name}`);
  return ok("Plan saved.");
}

// ------------------------------------------------------------------ team

export async function saveTeamMember(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:users");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const name = s(fd, "name");
  const email = s(fd, "email").toLowerCase();
  const role = s(fd, "role") || "SALESPERSON";
  const password = s(fd, "password");
  if (name.length < 2) return fail("Add the team member name.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Enter a valid email address.");
  if (role === "OWNER" && id) {
    const row = await get<any>("SELECT role FROM users WHERE id = ?", [id]);
    if (row?.role === "OWNER" && user.id !== id) return fail("Only an owner can change another owner's account.");
  }
  try {
    if (id) {
      await run(
        `UPDATE users SET name=?, email=?, role=?, team_id=?, commission_rate=?, commission_fixed=?, target_amount=?, status=? WHERE id=?`,
        [name, email, role, idOrNull(fd, "team_id"), n(fd, "commission_rate"), n(fd, "commission_fixed"), n(fd, "target_amount"), s(fd, "status") || "Active", id]
      );
      if (password) {
        if (password.length < 8) return fail("A new password needs at least 8 characters.");
        await run("UPDATE users SET password_hash = ? WHERE id = ?", [hashPassword(password), id]);
      }
    } else {
      if (password.length < 8) return fail("Set a temporary password with at least 8 characters.");
      if (await get<any>("SELECT id FROM users WHERE email = ?", [email])) return fail("A user with this email already exists.");
      await run(
        `INSERT INTO users (name, email, password_hash, role, team_id, commission_rate, commission_fixed, target_amount, join_date, status, demo, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,'Active',?,?)`,
        [name, email, hashPassword(password), role, idOrNull(fd, "team_id"), n(fd, "commission_rate"), n(fd, "commission_fixed"), n(fd, "target_amount"), s(fd, "join_date") || todayStr(), await demoFlag(), nowIso()]
      );
    }
    await logActivity(user, id ? "Updated" : "Invited", "user", id ?? email, `${name} — ${role}`);
    return ok("Team member saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the team member.");
  }
}

export async function deleteMember(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:users");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  if (id === user.id) return fail("You cannot delete your own account.");
  const target = await get<any>("SELECT name, role FROM users WHERE id = ?", [id]);
  if (!target) return fail("User not found.");
  if (target.role === "OWNER") {
    const owners = await get<any>("SELECT COUNT(*) AS c FROM users WHERE role = 'OWNER'");
    if (Number(owners?.c ?? 0) <= 1) return fail("You cannot delete the last owner account.");
  }
  await run("UPDATE users SET status = 'Inactive' WHERE id = ?", [id]);
  await logActivity(user, "Deactivated", "user", id, target.name);
  return ok("Team member deactivated. Their history stays in reports.");
}

export async function saveTeam(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:users");
  if (!user) return fail(error!);
  const id = idOrNull(fd, "id");
  const name = s(fd, "name");
  if (name.length < 2) return fail("Add a team name.");
  try {
    if (id) {
      await run("UPDATE sales_teams SET name=?, description=?, target_amount=? WHERE id=?", [name, s(fd, "description") || null, n(fd, "target_amount"), id]);
    } else {
      await run("INSERT INTO sales_teams (name, description, target_amount, demo, created_at) VALUES (?,?,?,?,?)", [
        name,
        s(fd, "description") || null,
        n(fd, "target_amount"),
        await demoFlag(),
        nowIso(),
      ]);
    }
    await logActivity(user, id ? "Updated" : "Created", "team", id ?? name, `Team: ${name}`);
    return ok("Team saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the team.");
  }
}

export async function deleteTeam(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:users");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  await run("UPDATE users SET team_id = NULL WHERE team_id = ?", [id]);
  await run("DELETE FROM sales_teams WHERE id = ?", [id]);
  await logActivity(user, "Deleted", "team", id, "Removed a sales team");
  return ok("Team deleted.");
}

export async function setCommissionStatus(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:commissions");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  await run("UPDATE commissions SET status = ? WHERE id = ?", [s(fd, "status") || "Paid", id]);
  await logActivity(user, "Updated", "commission", id, `Commission marked ${s(fd, "status")}`);
  return ok("Commission updated.");
}

// ------------------------------------------------------------------ settings

export async function saveSettings(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  const keys = String(fd.get("__keys") || "").split(",").filter(Boolean);
  try {
    for (const key of keys) {
      if (!fd.has(key)) continue;
      await setSetting(key, s(fd, key));
    }
    if (fd.has("expense_limit")) {
      const v = Number(s(fd, "expense_limit"));
      if (v > 0) await setSetting("expense_limit", String(v));
    }
    if (fd.has("commission_rate")) {
      const v = Number(s(fd, "commission_rate"));
      if (v >= 0 && v <= 100) await setSetting("commission_rate", String(v));
      await run("UPDATE users SET commission_rate = ? WHERE role IN ('SALESPERSON','SALES_MANAGER')", [Number(s(fd, "commission_rate")) || 0]);
    }
    await logActivity(user, "Updated", "settings", "settings", keys.join(", "));
    return ok("Settings saved.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not save settings.");
  }
}

export async function saveCategory(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  const name = s(fd, "name");
  const kind = s(fd, "kind") || "revenue";
  if (name.length < 2) return fail("Add a category name.");
  if (await get<any>("SELECT id FROM financial_categories WHERE lower(name)=lower(?) AND kind=?", [name, kind]))
    return fail("This category already exists.");
  await run("INSERT INTO financial_categories (name, kind, color, demo) VALUES (?,?,?,?)", [
    name,
    kind,
    s(fd, "color") || "#22C55E",
    await demoFlag(),
  ]);
  await logActivity(user, "Created", "category", name, `${kind} category`);
  return ok("Category added.");
}

export async function deleteCategory(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  const id = Number(fd.get("id"));
  const usedTx = await get<any>("SELECT COUNT(*) AS c FROM transactions WHERE category_id = ?", [id]);
  const usedEx = await get<any>("SELECT COUNT(*) AS c FROM expenses WHERE category_id = ?", [id]);
  if (Number(usedTx?.c ?? 0) + Number(usedEx?.c ?? 0) > 0)
    return fail("This category is in use. Keep it so historic reports stay complete.");
  await run("DELETE FROM financial_categories WHERE id = ?", [id]);
  return ok("Category removed.");
}

export async function addExchangeRate(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  const currency = s(fd, "currency").toUpperCase();
  const rate = n(fd, "rate_to_usd");
  const date = s(fd, "effective_date") || todayStr();
  if (!/^[A-Z]{3}$/.test(currency)) return fail("Use a three letter currency code.");
  if (rate <= 0) return fail("Enter a rate above zero.");
  try {
    await run(
      "INSERT INTO exchange_rates (currency, rate_to_usd, effective_date, created_at) VALUES (?,?,?,?) ON CONFLICT(currency, effective_date) DO UPDATE SET rate_to_usd = excluded.rate_to_usd",
      [currency, rate, date, nowIso()]
    );
  } catch (err: any) {
    return fail(err?.message ?? "Could not save the rate.");
  }
  await logActivity(user, "Updated", "exchange-rate", currency, `1 ${currency} = ${rate} USD from ${date}`);
  return ok("Exchange rate saved.");
}

export async function setDemoMode(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  const mode = s(fd, "mode");
  if (mode === "on") {
    await seedDemo();
    await setSetting("demo_mode", "1");
    await logActivity(user, "Switched", "workspace", "demo", "Switched to the demo workspace");
  } else {
    await setSetting("demo_mode", "0");
    await logActivity(user, "Switched", "workspace", "live", "Switched back to live company data");
  }
  return ok(mode === "on" ? "Demo workspace is on. All figures are fictional." : "Live workspace is on.");
}

export async function clearDemoData(): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  await clearDemo();
  await setSetting("demo_mode", "0");
  await logActivity(user, "Deleted", "workspace", "demo", "Removed all demo records");
  return ok("Demo data removed. Live records were not touched.");
}

export async function restoreBackup(fd: FormData): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a backup JSON file to restore.");
  if (file.size > 20 * 1024 * 1024) return fail("The backup file must be 20 MB or smaller.");
  let payload: any;
  try {
    payload = JSON.parse(await file.text());
  } catch {
    return fail("This file is not valid JSON. Choose a backup file downloaded from Settings → Data export.");
  }
  try {
    const result = await restoreLiveBackup(payload);
    const total = Object.values(result.restored).reduce((a, b) => a + b, 0);
    await logActivity(user, "Restored", "backup", "", `Restored ${total} live record(s) from ${file.name}`);
    return ok("Live records restored from the backup.");
  } catch (err: any) {
    return fail(err?.message ?? "Could not restore the backup.");
  }
}

// ------------------------------------------------------------------ notifications

export async function markNotificationRead(fd: FormData): Promise<ActionResult> {
  const user = await getSession();
  if (!user) return fail("Sign in again to continue.");
  const id = Number(fd.get("id"));
  await run("UPDATE notifications SET read_at = ? WHERE id = ? AND demo = ?", [nowIso(), id, await demoFlag()]);
  return ok();
}

export async function markAllNotificationsRead(): Promise<ActionResult> {
  const user = await getSession();
  if (!user) return fail("Sign in again to continue.");
  await run("UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND demo = ?", [nowIso(), await demoFlag()]);
  return ok("All notifications marked as read.");
}

export async function deleteNotification(fd: FormData): Promise<ActionResult> {
  const user = await getSession();
  if (!user) return fail("Sign in again to continue.");
  await run("DELETE FROM notifications WHERE id = ? AND demo = ?", [Number(fd.get("id")), await demoFlag()]);
  return ok("Notification removed.");
}

export async function generateAlerts(): Promise<ActionResult> {
  const { user, error } = await guard("manage:settings");
  if (!user) return fail(error!);
  await notifyPastDueSubscriptions();
  const overdue = await all<any>(
    "SELECT title, amount, currency FROM transactions WHERE demo = ? AND status = 'Overdue'",
    [await demoFlag()]
  );
  if (overdue.length > 0) {
    await notify("payment_overdue", "Invoices overdue", `${overdue.length} invoice(s) are overdue and need a follow-up.`, "danger");
  }
  const goals = await all<any>("SELECT * FROM goals WHERE demo = ? AND end_date >= ?", [await demoFlag(), monthStart(todayStr())]);
  for (const g of goals) {
    const p = await goalProgress(g);
    if (p.status === "At Risk") {
      await notifyIfEnabled("notify_targets", "target_at_risk", "Target at risk", `${g.name} is behind expected progress (${p.percent.toFixed(0)}% vs ${p.expectedPercent.toFixed(0)}% expected).`, "warn");
    }
  }
  return ok("Alerts refreshed from the current data.");
}
