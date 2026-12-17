import { run, get, all, nowIso, hashPassword } from "./db";
import { rateFor } from "./analytics";
import { addMonths, dayStr, monthStart, todayStr } from "./dates";

/**
 * Demo workspace seeding. Every record is written with demo = 1.
 * Real records use demo = 0, so the two data sets are never mixed.
 */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const FIRST = [
  "Aarav", "Sana", "Dhruv", "Nisha", "Arjun", "Priya", "Vikram", "Anaya", "Rahul", "Tara",
  "Karan", "Sneha", "Aditya", "Riya", "Manav", "Diya", "Yash", "Isha",
];
const LAST = ["Sharma", "Mehta", "Rao", "Kapoor", "Nair", "Bose", "Patel", "Singh", "Iyer", "Joshi"];
const COMPANIES = [
  "Northwind Studio", "Lumen Media", "Atlas Commerce", "Bloom Agency", "Vertex Labs",
  "Summit Digital", "Orchid Retail", "Harbor & Co", "Nimbus Cloud", "Foundry Nine",
  "Saltwater Group", "Meridian Health", "Cobalt Studio", "Eastline Ventures", "Pine & Peak",
  "Quartz Media", "Verdant Foods", "Solace Travel",
];

export async function seedDemo() {
  const count = await get<any>("SELECT COUNT(*) AS c FROM transactions WHERE demo = 1");
  if (Number(count?.c ?? 0) > 0) return;

  const rand = rng(20260214);
  const now = nowIso();
  const today = todayStr();
  const inrRate = await rateFor("INR");

  // ---- teams
  const teamExists = await get<any>("SELECT id FROM sales_teams WHERE name = ?", ["Growth Pod"]);
  const teamId =
    teamExists?.id ??
    Number(
      (
        await run("INSERT INTO sales_teams (name, description, target_amount, demo, created_at) VALUES (?, ?, ?, 1, ?)", [
          "Growth Pod",
          "Outbound and partnership revenue team.",
          120000,
          now,
        ])
      ).lastInsertRowid
    );

  const team2Exists = await get<any>("SELECT id FROM sales_teams WHERE name = ?", ["Community Pod"]);
  const team2Id =
    team2Exists?.id ??
    Number(
      (
        await run("INSERT INTO sales_teams (name, description, target_amount, demo, created_at) VALUES (?, ?, ?, 1, ?)", [
          "Community Pod",
          "Membership sales and creator partnerships.",
          90000,
          now,
        ])
      ).lastInsertRowid
    );

  // ---- salespeople
  const people = [
    { name: "Kabir Shah", email: "kabir@coeso.demo", role: "SALES_MANAGER", team: teamId, rate: 8, target: 45000 },
    { name: "Meera Iyer", email: "meera@coeso.demo", role: "SALESPERSON", team: team2Id, rate: 10, target: 30000 },
    { name: "Aditya Rao", email: "aditya@coeso.demo", role: "SALESPERSON", team: teamId, rate: 10, target: 30000 },
    { name: "Sana Qureshi", email: "sana@coeso.demo", role: "SALESPERSON", team: team2Id, rate: 12, target: 26000 },
  ];
  const peopleIds: number[] = [];
  for (const p of people) {
    const existing = await get<any>("SELECT id FROM users WHERE email = ?", [p.email]);
    if (existing) {
      peopleIds.push(existing.id);
      continue;
    }
    const id = Number(
      (
        await run(
          `INSERT INTO users (name, email, password_hash, role, team_id, commission_rate, commission_fixed, target_amount, join_date, status, demo, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'Active', 1, ?)`,
          [p.name, p.email, hashPassword("Demo1234!"), p.role, p.team, p.rate, p.target, addMonths(today, -14), now]
        )
      ).lastInsertRowid
    );
    peopleIds.push(id);
  }
  const ownerRow = await get<any>("SELECT id FROM users WHERE demo = 0 AND role = 'OWNER' ORDER BY id LIMIT 1");
  const ownerId = ownerRow?.id ?? null;

  // ---- clients
  const clientIds: number[] = [];
  for (let i = 0; i < COMPANIES.length; i++) {
    const existing = await get<any>("SELECT id FROM clients WHERE name = ? AND demo = 1", [COMPANIES[i]]);
    if (existing) {
      clientIds.push(existing.id);
      continue;
    }
    const person = `${FIRST[Math.floor(rand() * FIRST.length)]} ${LAST[Math.floor(rand() * LAST.length)]}`;
    const id = Number(
      (
        await run(
          `INSERT INTO clients (name, company, email, phone, category, source, salesperson_id, notes, demo, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [
            COMPANIES[i],
            COMPANIES[i],
            `hello@${COMPANIES[i].toLowerCase().replace(/[^a-z]+/g, "")}.com`,
            `+1 415 55${String(100 + i)}`,
            ["Membership", "Agency", "Enterprise", "Small Business", "Creator", "Partner"][i % 6],
            ["Referral", "Organic", "LinkedIn", "Instagram", "Event", "Outbound", "Affiliate", "Paid Ads"][i % 8],
            peopleIds[i % peopleIds.length],
            `Primary contact: ${person}`,
            addMonths(today, -12 + (i % 10)),
          ]
        )
      ).lastInsertRowid
    );
    clientIds.push(id);
  }

  const streams = await all<any>("SELECT id, name FROM revenue_streams WHERE archived = 0");
  const categories = await all<any>("SELECT id, name FROM financial_categories WHERE kind = 'revenue'");

  const streamWeight: Record<string, number> = {
    "Coeso Plus Memberships": 30,
    "Advertising & Promotions": 14,
    "Business Partnerships": 16,
    "Sales Commissions": 8,
    "Affiliate Marketing": 6,
    "Events & Sponsorships": 9,
    "Offers & Other Business Revenue": 12,
    "Other Income": 5,
  };
  const weighted: any[] = [];
  for (const s of streams) {
    const w = streamWeight[s.name] ?? 5;
    for (let i = 0; i < w; i++) weighted.push(s);
  }

  const titlesByStream: Record<string, string[]> = {
    "Coeso Plus Memberships": ["Coeso Plus monthly cohort", "Coeso Plus annual upgrade", "Founding member renewal", "Community membership"],
    "Advertising & Promotions": ["Sponsored newsletter slot", "Instagram promotion package", "Community ad placement", "Podcast sponsorship"],
    "Business Partnerships": ["Quarterly partnership retainer", "Co-branded launch programme", "Partnership expansion", "Strategy retainer"],
    "Sales Commissions": ["Affiliate commission share", "Partner sales commission", "Referral commission"],
    "Affiliate Marketing": ["Affiliate programme payout", "Creator referral batch", "Affiliate tier bonus"],
    "Events & Sponsorships": ["Coeso Live sponsorship", "Founders dinner sponsor", "Workshop tickets", "Summit stage partner"],
    "Offers & Other Business Revenue": ["Growth audit package", "Brand sprint offer", "Consulting day rate", "Launch bundle"],
    "Other Income": ["Miscellaneous income", "Interest and other income", "Equipment resale"],
  };

  const methods = ["Bank Transfer", "Credit Card", "UPI", "Stripe", "Wire", "PayPal"];
  const monthsBack = 14;
  const insertTxSql = `INSERT INTO transactions (code, title, amount, currency, rate_to_usd, base_amount, category_id, stream_id, client_id, client_name,
      salesperson_id, tx_date, payment_date, method, status, recurrence, invoice_no, notes, demo, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`;
  const insertPaymentSql = `INSERT INTO payments (transaction_id, amount, currency, rate_to_usd, base_amount, paid_at, method, reference, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const insertCommissionSql = `INSERT INTO commissions (user_id, transaction_id, amount, rate, fixed, status, earned_on, demo, created_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?)`;

  let invoiceSeq = 1040;
  for (let m = monthsBack - 1; m >= 0; m--) {
    const base = monthStart(addMonths(today, -m));
    const growth = 1 + (monthsBack - m) * 0.035;
    const txCount = Math.round((12 + rand() * 7) * Math.min(1.5, growth));
    for (let i = 0; i < txCount; i++) {
      const stream = weighted[Math.floor(rand() * weighted.length)];
      const titles = titlesByStream[stream.name] ?? ["Client revenue"];
      const title = titles[Math.floor(rand() * titles.length)];
      const dayOffset = Math.floor(rand() * 27);
      const txDate = dayStr(new Date(new Date(base + "T00:00:00").getTime() + dayOffset * 86400000));
      if (txDate > today) continue;
      const isINR = rand() < 0.16;
      const currency = isINR ? "INR" : "USD";
      const rate = isINR ? inrRate : 1;
      const amountUsd = 90 + Math.pow(rand(), 1.7) * 4200 * growth;
      const amount = Math.round(isINR ? (amountUsd / rate) / 100 * 100 : amountUsd);
      const baseAmount = amount * rate;
      const roll = rand();
      const status =
        roll < 0.76 ? "Paid" : roll < 0.86 ? "Pending" : roll < 0.92 ? "Partially Paid" : roll < 0.96 ? "Overdue" : roll < 0.98 ? "Refunded" : "Cancelled";
      const clientId = clientIds[Math.floor(rand() * clientIds.length)];
      const clientName = COMPANIES[clientIds.indexOf(clientId)];
      const salespersonId = peopleIds[Math.floor(rand() * peopleIds.length)];
      const category = categories[Math.floor(rand() * categories.length)];
      invoiceSeq += 1;
      const res = await run(insertTxSql, [
        "TMP",
        title,
        amount,
        currency,
        rate,
        baseAmount,
        category?.id ?? null,
        stream.id,
        clientId,
        clientName,
        salespersonId,
        txDate,
        status === "Paid" ? txDate : null,
        methods[Math.floor(rand() * methods.length)],
        status,
        stream.name === "Coeso Plus Memberships" ? "Recurring" : "One-time",
        `INV-${invoiceSeq}`,
        rand() < 0.2 ? "Recorded from the demo workspace." : null,
        ownerId,
        now,
        now,
      ]);
      const txId = Number(res.lastInsertRowid);
      await run("UPDATE transactions SET code = ? WHERE id = ?", [`CTX-${String(txId).padStart(5, "0")}`, txId]);

      if (status === "Paid") {
        await run(insertPaymentSql, [txId, amount, currency, rate, baseAmount, txDate, "Bank Transfer", `PAY-${txId}`, null, now]);
      } else if (status === "Partially Paid") {
        const partial = Math.round(amount * (0.35 + rand() * 0.35));
        await run(insertPaymentSql, [txId, partial, currency, rate, partial * rate, txDate, "Bank Transfer", `PAY-${txId}`, "Part payment", now]);
      }
      if ((status === "Paid" || status === "Partially Paid") && salespersonId) {
        const person = people[peopleIds.indexOf(salespersonId)];
        const commission = (baseAmount * (person?.rate ?? 10)) / 100;
        await run(insertCommissionSql, [
          salespersonId,
          txId,
          commission,
          person?.rate ?? 10,
          rand() < 0.62 ? "Paid" : "Pending",
          txDate,
          now,
        ]);
      }
    }
  }

  // ---- expenses
  const expCats = await all<any>("SELECT id FROM financial_categories WHERE kind = 'expense'");
  const vendors = ["Notion", "Figma", "Google Ads", "Meta Ads", "AWS", "Stripe", "Slack", "Vercel", "Contractor pool", "Luma Events"];
  const insertExpSql = `INSERT INTO expenses (description, amount, currency, rate_to_usd, base_amount, category_id, date, status, method, recurrence, vendor, invoice_ref, notes, demo, created_by, created_at)
     VALUES (?, ?, 'USD', 1, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)`;
  for (let m = monthsBack - 1; m >= 0; m--) {
    const base = monthStart(addMonths(today, -m));
    const count = 7 + Math.floor(rand() * 5);
    for (let i = 0; i < count; i++) {
      const dayOffset = Math.floor(rand() * 27);
      const date = dayStr(new Date(new Date(base + "T00:00:00").getTime() + dayOffset * 86400000));
      if (date > today) continue;
      const amount = 120 + Math.round(rand() * 2400);
      const status = rand() < 0.9 ? "Paid" : rand() < 0.7 ? "Pending" : "Overdue";
      await run(insertExpSql, [
        `${vendors[i % vendors.length]} — ${["monthly plan", "campaign spend", "contractor invoice", "infrastructure", "team tooling"][i % 5]}`,
        amount,
        amount,
        expCats[Math.floor(rand() * expCats.length)]?.id ?? null,
        date,
        status,
        ["Credit Card", "Bank Transfer", "UPI"][i % 3],
        i % 4 === 0 ? "Recurring" : "One-time",
        vendors[i % vendors.length],
        `EXP-${m}${i}-${1000 + i}`,
        ownerId,
        now,
      ]);
    }
  }

  // ---- subscriptions
  const plans = await all<any>("SELECT id, name, amount, interval FROM subscription_plans WHERE demo = 0");
  const insertSubSql = `INSERT INTO subscriptions (customer_name, email, plan_id, amount, currency, rate_to_usd, base_amount, interval, start_date, renewal_date, status, cancelled_at, payment_status, notes, demo, created_at)
     VALUES (?, ?, ?, ?, 'USD', 1, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?)`;
  for (let i = 0; i < 148; i++) {
    const plan = plans[i % plans.length];
    if (!plan) break;
    const startOffset = Math.floor(rand() * 500);
    const start = dayStr(new Date(Date.now() - startOffset * 86400000));
    const renewal = addMonths(start, Math.max(1, Math.ceil(startOffset / 30) + 1));
    const roll = rand();
    const status = roll < 0.79 ? "Active" : roll < 0.92 ? "Cancelled" : "Past Due";
    const person = `${FIRST[Math.floor(rand() * FIRST.length)]} ${LAST[Math.floor(rand() * LAST.length)]}`;
    await run(insertSubSql, [
      person,
      `${person.toLowerCase().replace(/\s+/g, ".")}@example.com`,
      plan.id,
      plan.amount,
      plan.amount,
      plan.interval,
      start,
      renewal,
      status,
      status === "Cancelled" ? addMonths(start, 2 + Math.floor(rand() * 6)) : null,
      status === "Past Due" ? "Failed" : "Paid",
      now,
    ]);
  }

  // ---- deals
  const dealStatuses = ["Lead", "Contacted", "Negotiation", "Proposal Sent", "Won", "Lost"];
  const insertDealSql = `INSERT INTO deals (name, client_id, value, currency, rate_to_usd, base_amount, stream_id, expected_close, salesperson_id, status, notes, demo, created_at)
     VALUES (?, ?, ?, 'USD', 1, ?, ?, ?, ?, ?, NULL, 1, ?)`;
  for (let i = 0; i < 34; i++) {
    const clientId = clientIds[i % clientIds.length];
    const value = Math.round(800 + rand() * 22000);
    const status = dealStatuses[Math.floor(rand() * dealStatuses.length)];
    const close = addMonths(today, Math.floor(rand() * 3) - 1);
    await run(insertDealSql, [
      `${COMPANIES[i % COMPANIES.length]} — ${["retainer", "campaign", "sponsorship", "partnership", "membership bundle"][i % 5]}`,
      clientId,
      value,
      value,
      streams[i % streams.length]?.id ?? null,
      close,
      peopleIds[i % peopleIds.length],
      status,
      now,
    ]);
  }

  // ---- goals
  const insertGoalSql = `INSERT INTO goals (name, metric, period, stream_id, user_id, team_id, target_amount, currency, start_date, end_date, priority, status, description, demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, 'Not Started', ?, 1, ?)`;
  for (let m = 2; m >= 0; m--) {
    const start = monthStart(addMonths(today, -m));
    const end = dayStr(new Date(new Date(monthStart(addMonths(today, -m + 1)) + "T00:00:00").getTime() - 86400000));
    await run(insertGoalSql, [
      `Monthly revenue target — ${start.slice(0, 7)}`,
      "Total revenue",
      "Monthly",
      null,
      null,
      null,
      Math.round(62000 + (2 - m) * 4000),
      start,
      end,
      "High",
      `Company-wide monthly revenue target for ${start.slice(0, 7)}.`,
      now,
    ]);
    await run(insertGoalSql, [
      `Coeso Plus target — ${start.slice(0, 7)}`,
      "Revenue stream",
      "Monthly",
      streams.find((s) => s.name === "Coeso Plus Memberships")?.id ?? null,
      null,
      null,
      16000,
      start,
      end,
      "Critical",
      "Membership growth target for the month.",
      now,
    ]);
  }
  await run(insertGoalSql, [
    "Annual revenue plan",
    "Total revenue",
    "Annual",
    null,
    null,
    null,
    900000,
    `${new Date().getFullYear()}-01-01`,
    `${new Date().getFullYear()}-12-31`,
    "High",
    "Company-wide annual revenue plan.",
    now,
  ]);
  for (const [idx, uid] of peopleIds.entries()) {
    await run(insertGoalSql, [
      `${people[idx].name} — monthly quota`,
      "Salesperson",
      "Monthly",
      null,
      uid,
      null,
      people[idx].target,
      monthStart(today),
      dayStr(new Date(new Date(monthStart(addMonths(today, 1)) + "T00:00:00").getTime() - 86400000)),
      "Medium",
      `Individual revenue quota for ${people[idx].name}.`,
      now,
    ]);
  }

  // ---- notifications
  const notes: [string, string, string, string][] = [
    ["payment_received", "Payment received", "A partnership retainer payment landed in the account.", "success"],
    ["target_at_risk", "Monthly target at risk", "The company monthly target is behind expected progress.", "warn"],
    ["new_subscription", "New Coeso Plus subscriber", "A new founding member joined the community.", "success"],
    ["payment_overdue", "Payment overdue", "One invoice is past its due date and needs a follow-up.", "danger"],
    ["deal_won", "Deal won", "A corporate partnership deal moved to Won.", "success"],
  ];
  for (const [type, title, msg, level] of notes) {
    await run("INSERT INTO notifications (type, title, message, level, demo, created_at) VALUES (?, ?, ?, ?, 1, ?)", [
      type,
      title,
      msg,
      level,
      now,
    ]);
  }
  await run(
    "INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, detail, demo, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
    [ownerId, "Demo Workspace", "Seeded", "demo", "", "Created the fictional demo workspace with 14 months of sample data.", now]
  );
}

export async function clearDemo() {
  // payments has no demo column: remove payments that belong to demo transactions.
  await run("DELETE FROM payments WHERE transaction_id IN (SELECT id FROM transactions WHERE demo = 1)");
  const tables = [
    "commissions",
    "transactions",
    "expenses",
    "subscriptions",
    "deals",
    "goals",
    "clients",
    "notifications",
    "activity_logs",
    "users",
    "sales_teams",
  ];
  for (const t of tables) {
    await run(`DELETE FROM ${t} WHERE demo = 1`);
  }
}
