import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { chromium, type Browser, type Page } from "playwright";
import { periodRange } from "../../src/lib/dates";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freePort(): Promise<number> {
  const srv = net.createServer();
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
  const address = srv.address();
  const port = typeof address === "object" && address ? address.port : 3199;
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return port;
}

let server: ReturnType<typeof spawn> | null = null;
let browser: Browser | null = null;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "coeso-flow-"));
const distDir = ".next-test";
const tsconfigPath = path.join(root, "tsconfig.json");
const tsconfigBefore = fs.readFileSync(tsconfigPath, "utf8");
let serverLog = "";

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
  } else {
    server.kill("SIGTERM");
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        server?.kill("SIGKILL");
      } catch {}
      resolve();
    }, 5000);
    server?.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

after(async () => {
  await browser?.close();
  await stopServer();
  await sleep(500);
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {}
  try {
    fs.rmSync(path.join(root, distDir), { recursive: true, force: true });
  } catch {}
  // `next dev` with a custom distDir adds it to tsconfig include; restore the file.
  if (fs.readFileSync(tsconfigPath, "utf8") !== tsconfigBefore) {
    fs.writeFileSync(tsconfigPath, tsconfigBefore);
  }
});

async function startServer(): Promise<string> {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  try {
    fs.rmSync(path.join(root, distDir), { recursive: true, force: true });
  } catch {}
  server = spawn(process.execPath, [nextBin, "dev", "-p", String(port)], {
    cwd: root,
    env: {
      ...process.env,
      COESO_DATA_DIR: dataDir,
      COESO_NEXT_DIST_DIR: distDir,
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (d) => (serverLog += String(d)));
  server.stderr?.on("data", (d) => (serverLog += String(d)));

  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Test server exited early:\n${serverLog.slice(-3000)}`);
    try {
      const res = await fetch(`${base}/setup`);
      if (res.ok) return base;
    } catch {}
    await sleep(500);
  }
  throw new Error(`Test server did not start:\n${serverLog.slice(-3000)}`);
}

async function go(page: Page, base: string, route: string) {
  await page.goto(base + route, { waitUntil: "load", timeout: 90_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(400);
}

async function settle(page: Page) {
  await page.waitForLoadState("load").catch(() => {});
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(500);
}

async function poll(check: () => Promise<boolean>, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await check()) return true;
    } catch {}
    await sleep(400);
  }
  return false;
}

test("main user flows", async (t) => {
  const base = await startServer();
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);

  await t.test("onboarding creates the owner workspace and default goal", async () => {
    await go(page, base, "/");
    assert.ok(page.url().includes("/setup"), `expected /setup, got ${page.url()}`);

    await page.getByRole("button", { name: /Continue/ }).click();
    await page.getByText("Enter your full name.").waitFor();

    await page.fill("#s-name", "Flow Owner");
    await page.fill("#s-email", "flow@coeso.test");
    await page.fill("#s-password", "TestPass123!");
    await page.getByRole("button", { name: /Continue/ }).click();
    await page.getByText("Company profile").waitFor();
    await page.fill("#s-company", "Flow Co");
    await page.fill("#s-target", "50000");
    await page.getByRole("button", { name: /Continue/ }).click();
    await page.getByText("Start with data").waitFor();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(base + "/", { timeout: 90_000 });
    await page.locator(".app-shell").waitFor();
    const body = await page.locator("body").innerText();
    assert.match(body, /EXECUTIVE DASHBOARD/i);
    assert.match(body, /Demo workspace/);
    assert.equal((await page.locator(".sidebar .brand-name").innerText()).trim(), "Flow Co");

    await go(page, base, "/settings");
    assert.equal(await page.locator('input[name="company_name"]').inputValue(), "Flow Co");
    assert.match(await page.locator("body").innerText(), /Flow Owner/);

    await go(page, base, "/goals");
    await page.getByText("Monthly revenue target").first().waitFor();
  });

  await t.test("transaction with a part payment becomes Paid after the balance", async () => {
    await go(page, base, "/transactions");
    await page.locator("main").getByRole("button", { name: "New transaction" }).click();
    const dlg = page.locator("dialog[open]");
    await dlg.waitFor();
    await dlg.locator('[name="title"]').fill("Flow Part Payment Deal");
    await dlg.locator('[name="amount"]').fill("1000");
    await dlg.locator('[name="currency"]').selectOption("USD");
    await dlg.locator('[name="stream_id"]').selectOption({ index: 1 });
    await dlg.locator('[name="category_id"]').selectOption({ index: 1 });
    await dlg.locator('[name="new_client_name"]').fill("Flow Client");
    await dlg.locator('[name="status"]').selectOption("Partially Paid");
    await dlg.locator('[name="paid_amount"]').fill("400");
    await dlg.locator('[name="invoice_no"]').fill("FLOW-1");
    const nav = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await dlg.getByRole("button", { name: "Create transaction" }).click();
    await nav;
    await settle(page);

    const row = page.locator("table.data tbody tr").filter({ hasText: "Flow Part Payment Deal" }).first();
    await row.waitFor();
    assert.match(await row.innerText(), /Partially Paid/);

    await row.getByRole("button").first().click();
    const payDlg = page.locator("dialog[open]");
    await payDlg.waitFor();
    const payText = await payDlg.innerText();
    assert.match(payText, /\$400/);
    assert.match(payText, /Total received/);
    await payDlg.locator('[name="amount"]').fill("600");
    await payDlg.locator('[name="reference"]').fill("FLOW-2");
    const nav2 = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await payDlg.getByRole("button", { name: "Record payment" }).click();
    await nav2;
    await settle(page);

    const freshRow = page.locator("table.data tbody tr").filter({ hasText: "Flow Part Payment Deal" }).first();
    await freshRow.waitFor();
    const text = await freshRow.innerText();
    assert.match(text, /\bPaid\b/);
    assert.doesNotMatch(text, /Partially Paid/);
  });

  await t.test("quarterly goal gets quarter dates and the revenue page uses the company target", async () => {
    await go(page, base, "/goals");
    await page.locator("main").getByRole("button", { name: "New goal" }).click();
    const dlg = page.locator("dialog[open]");
    await dlg.waitFor();
    await dlg.locator('[name="period"]').selectOption("Annual");
    const annual = periodRange("Annual");
    assert.equal(await dlg.locator('[name="start_date"]').inputValue(), annual.start);
    assert.equal(await dlg.locator('[name="end_date"]').inputValue(), annual.end);
    await dlg.locator('[name="period"]').selectOption("Quarterly");
    const expected = periodRange("Quarterly");
    assert.equal(await dlg.locator('[name="start_date"]').inputValue(), expected.start);
    assert.equal(await dlg.locator('[name="end_date"]').inputValue(), expected.end);
    await dlg.locator('[name="name"]').fill("Flow Quarterly Goal");
    await dlg.locator('[name="target_amount"]').fill("10000");
    const nav = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await dlg.getByRole("button", { name: "Create goal" }).click();
    await nav;
    await settle(page);
    await page.getByText("Flow Quarterly Goal").first().waitFor();

    const newGoalCard = page
      .locator(".card")
      .filter({ hasText: "Flow Quarterly Goal" })
      .filter({ has: page.getByRole("button", { name: "Set as company goal" }) })
      .first();
    const pinNav = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await newGoalCard.getByRole("button", { name: "Set as company goal" }).click();
    await pinNav;
    await settle(page);
    const companyCard = page.locator(".card").filter({ has: page.getByText("Company goal", { exact: true }) }).first();
    await companyCard.waitFor();
    const companyText = await companyCard.innerText();
    assert.match(companyText, /Flow Quarterly Goal/);
    assert.match(companyText, /pinned by the owner/);

    const db = new DatabaseSync(path.join(dataDir, "coeso.db"));
    const saved = db
      .prepare("SELECT period, start_date, end_date FROM goals WHERE name = ? ORDER BY id DESC LIMIT 1")
      .get("Flow Quarterly Goal") as any;
    db.close();
    assert.equal(saved.period, "Quarterly");
    assert.equal(saved.start_date, expected.start);
    assert.equal(saved.end_date, expected.end);

    await go(page, base, "/revenue");
    const card = page.locator(".card").filter({ has: page.getByText("Revenue against target") }).first();
    await card.waitFor();
    const cardText = await card.innerText();
    assert.match(cardText, /Monthly revenue target/);
    assert.doesNotMatch(cardText, /quota/i);
  });

  await t.test("goal form warns and blocks saving when dates do not match the period", async () => {
    await go(page, base, "/goals");
    await page.locator("main").getByRole("button", { name: "New goal" }).click();
    const dlg = page.locator("dialog[open]");
    await dlg.waitFor();
    await dlg.locator('[name="name"]').fill("Mismatch Goal");
    await dlg.locator('[name="target_amount"]').fill("5000");
    await dlg.locator('[name="period"]').selectOption("Monthly");
    await dlg.locator('[name="start_date"]').fill("2026-01-01");
    await dlg.locator('[name="end_date"]').fill("2026-02-15");
    const warning = dlg.getByRole("alert");
    await warning.waitFor({ timeout: 5000 });
    assert.match(await warning.innerText(), /do not match the Monthly period/);

    await dlg.getByRole("button", { name: "Create goal" }).click();
    await page.waitForTimeout(2000);
    assert.ok(await dlg.isVisible(), "dialog should stay open when dates do not match");
    assert.match((await dlg.innerText()).replace(/\s+/g, " "), /do not match the Monthly period/);
    const db = new DatabaseSync(path.join(dataDir, "coeso.db"));
    const saved = db.prepare("SELECT id FROM goals WHERE name = ?").get("Mismatch Goal") as any;
    db.close();
    assert.equal(saved, undefined, "a goal with mismatched dates must not be saved");
    await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
  });

  await t.test("cancelling a subscription asks for confirmation first", async () => {
    await go(page, base, "/subscriptions");
    const parseHead = (text: string) => {
      const m = text.match(/(\d+)\s+active subscribers\s*·\s*MRR\s*([^\n·]+)/);
      assert.ok(m, "active subscribers and MRR line not found");
      return { count: Number(m[1]), mrr: m[2].trim() };
    };
    const before = parseHead(await page.locator("body").innerText());
    const row = page
      .locator("table.data tbody tr")
      .filter({ has: page.getByRole("button", { name: "Cancel", exact: true }) })
      .first();
    const customer = (await row.locator("td").first().innerText()).split("\n")[0].trim();
    await row.getByRole("button", { name: "Cancel", exact: true }).click();
    const dlg = page.locator("dialog[open]");
    await dlg.waitFor();
    assert.match((await dlg.innerText()).replace(/\s+/g, " "), /Cancel .+subscription\?/);
    assert.match(await page.locator("table.data tbody tr").filter({ hasText: customer }).first().innerText(), /Active/);

    await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.waitForTimeout(400);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.match(await page.locator("table.data tbody tr").filter({ hasText: customer }).first().innerText(), /Active/);

    await row.getByRole("button", { name: "Cancel", exact: true }).click();
    await dlg.waitFor();
    const nav = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await dlg.getByRole("button", { name: "Cancel subscription" }).click();
    await nav;
    await settle(page);
    const cancelled = await poll(async () => {
      const tr = page.locator("table.data tbody tr").filter({ hasText: customer }).first();
      return /Cancelled/.test(await tr.innerText());
    });
    assert.ok(cancelled, `${customer}'s row did not change to Cancelled`);
    const after = parseHead(await page.locator("body").innerText());
    assert.equal(after.count, before.count - 1);
    assert.notEqual(after.mrr, before.mrr);
  });

  await t.test("demo mode can be switched off and on", async () => {
    await go(page, base, "/settings");
    assert.match(await page.locator("body").innerText(), /Demo workspace active/);
    await page.getByRole("button", { name: "Switch to live" }).click();
    await page.waitForTimeout(1500);
    await settle(page);
    assert.ok(
      await poll(async () => /Live workspace/.test(await page.locator("body").innerText())),
      "settings did not show Live workspace"
    );

    await go(page, base, "/transactions");
    const liveText = await page.locator("body").innerText();
    assert.doesNotMatch(liveText, /Flow Part Payment Deal/);
    assert.match(liveText, /No transactions match these filters|0 transactions/);

    await go(page, base, "/settings");
    await page.getByRole("button", { name: "Switch to demo" }).click();
    await page.waitForTimeout(1500);
    await settle(page);
    assert.ok(
      await poll(async () => /Demo workspace active/.test(await page.locator("body").innerText())),
      "settings did not show Demo workspace active again"
    );

    await go(page, base, "/transactions");
    await page.getByText("Flow Part Payment Deal").first().waitFor({ timeout: 30_000 });
  });

  await t.test("renewing a subscription creates a pending transaction and billing raises past-due alerts", async () => {
    await go(page, base, "/subscriptions");
    const subRow = page
      .locator("table.data tbody tr")
      .filter({ has: page.getByRole("button", { name: "Renew", exact: true }) })
      .first();
    const customer = (await subRow.locator("td").first().innerText()).split("\n")[0].trim();
    const nav = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await subRow.getByRole("button", { name: "Renew", exact: true }).click();
    await nav;
    await settle(page);
    const db = new DatabaseSync(path.join(dataDir, "coeso.db"));
    const tx = db
      .prepare("SELECT * FROM transactions WHERE title LIKE ? AND status = 'Pending' ORDER BY id DESC LIMIT 1")
      .get(`${customer} — %`) as any;
    assert.ok(tx, "renewing should create a pending revenue transaction");
    assert.match(tx.invoice_no, /^SUB-\d+-\d{4}-\d{2}-\d{2}$/);
    assert.equal(tx.recurrence, "Recurring");
    db.close();

    await go(page, base, "/notifications");
    const nav2 = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await page.getByRole("button", { name: "Refresh alerts" }).click();
    await nav2;
    await settle(page);
    assert.ok(
      await poll(async () => /Subscription payment past due/.test(await page.locator("body").innerText())),
      "past-due subscription alert should appear"
    );
  });

  await t.test("deleting all demo data clears demo records and keeps live records", async () => {
    await go(page, base, "/settings");
    const backupRes = await page.request.get(`${base}/api/backup`);
    assert.equal(backupRes.status(), 200);
    const backup = await backupRes.json();
    assert.ok(Array.isArray(backup.tables?.settings) && backup.tables.goals.length > 0, "backup should include live goals");
    assert.equal(backup.tables.settings.find((r: any) => r.key === "auth_secret"), undefined, "backup must not include auth_secret");

    await page.getByRole("button", { name: "Delete all demo data" }).click();
    const dlg = page.locator("dialog[open]");
    await dlg.waitFor();
    const nav = page.waitForEvent("load", { timeout: 60_000 }).catch(() => null);
    await dlg.getByRole("button", { name: "Delete demo data" }).click();
    await nav;
    await settle(page);
    assert.ok(
      await poll(async () => /Live workspace/.test(await page.locator("body").innerText())),
      "settings did not show Live workspace after deleting demo data"
    );
    const db = new DatabaseSync(path.join(dataDir, "coeso.db"));
    const demoTransactions = db.prepare("SELECT COUNT(*) AS c FROM transactions WHERE demo = 1").get() as any;
    const demoPayments = db
      .prepare("SELECT COUNT(*) AS c FROM payments p JOIN transactions t ON t.id = p.transaction_id WHERE t.demo = 1")
      .get() as any;
    const demoClients = db.prepare("SELECT COUNT(*) AS c FROM clients WHERE demo = 1").get() as any;
    const liveGoals = db.prepare("SELECT COUNT(*) AS c FROM goals WHERE demo = 0").get() as any;
    db.close();
    assert.equal(Number(demoTransactions.c), 0, "demo transactions should be removed");
    assert.equal(Number(demoPayments.c), 0, "payments of demo transactions should be removed");
    assert.equal(Number(demoClients.c), 0, "demo clients should be removed");
    assert.ok(Number(liveGoals.c) > 0, "live goals must stay");
  });

  await t.test("settings restore loads live records back from a backup JSON", async () => {
    const backupRes = await page.request.get(`${base}/api/backup`);
    assert.equal(backupRes.status(), 200);
    const backup = await backupRes.json();
    assert.ok(backup.tables.goals.length > 0, "backup should include live goals");
    backup.tables.goals[0].name = "Restored Goal Marker";
    const backupFile = path.join(dataDir, "restore-test.json");
    fs.writeFileSync(backupFile, JSON.stringify(backup));

    const db = new DatabaseSync(path.join(dataDir, "coeso.db"));
    db.exec("DELETE FROM goal_milestones");
    db.exec("DELETE FROM goals WHERE demo = 0");
    db.close();

    await go(page, base, "/settings");
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    const dlg = page.locator("dialog[open]");
    await dlg.waitFor();
    await dlg.locator('input[type="file"]').setInputFiles(backupFile);
    await dlg.getByRole("button", { name: "Restore live data" }).click();
    await page.waitForTimeout(800);
    await settle(page);

    await go(page, base, "/goals");
    assert.ok(
      await poll(async () => /Restored Goal Marker/.test(await page.locator("body").innerText())),
      "restored goal should show on the goals page"
    );
  });

  await context.close();
});
