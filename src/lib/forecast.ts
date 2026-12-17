import { setting } from "./db";
import { collectedRevenue, expensesTotal, monthlySeries, subscriptionStats } from "./analytics";
import { addMonths, monthStart, todayStr } from "./dates";

export type Scenario = "Conservative" | "Expected" | "Optimistic";

export async function assumptions() {
  return {
    conservative: Number((await setting("forecast_growth_conservative", "3")) || 3),
    expected: Number((await setting("forecast_growth_expected", "8")) || 8),
    optimistic: Number((await setting("forecast_growth_optimistic", "18")) || 18),
    expenseGrowth: Number((await setting("forecast_expense_growth", "2")) || 2),
  };
}

function growthFor(scenario: Scenario, a: Awaited<ReturnType<typeof assumptions>>) {
  if (scenario === "Conservative") return a.conservative;
  if (scenario === "Optimistic") return a.optimistic;
  return a.expected;
}

export async function projection(scenario: Scenario) {
  const a = await assumptions();
  const growth = growthFor(scenario, a) / 100;
  const today = todayStr();
  const thisMonth = monthStart(today);
  const months = await monthlySeries(6);
  const last3 = months.slice(-3);
  const avgRevenue = last3.length ? last3.reduce((s, m) => s + m.revenue, 0) / last3.length : 0;
  const avgExpenses = last3.length ? last3.reduce((s, m) => s + m.expenses, 0) / last3.length : 0;
  const mrr = (await subscriptionStats()).mrr;
  const baseline = Math.max(avgRevenue, mrr);

  // month to date
  const mtdRevenue = (await collectedRevenue(thisMonth, today)).amount;
  const mtdExpenses = (await expensesTotal(thisMonth, today)).paid;
  const totalDays = new Date(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)), 0).getDate();
  const elapsed = Math.min(totalDays, Math.max(1, new Date().getDate()));
  const runRateRevenue = (mtdRevenue / elapsed) * totalDays;
  const runRateExpenses = (mtdExpenses / elapsed) * totalDays;

  const commit = Math.round(baseline * 0.75);
  const currentMonthRevenue = Math.max(mtdRevenue, commit + (runRateRevenue - commit) * 0.5);
  const currentMonthExpenses = Math.max(mtdExpenses, runRateExpenses);

  const monthsAhead: { key: string; label: string; revenue: number; expenses: number; profit: number }[] = [];
  for (let i = 1; i <= 12; i++) {
    const key = addMonths(thisMonth, i).slice(0, 7);
    const factor = Math.pow(1 + growth, i);
    const revenue = Math.round((baseline * factor + mrr * 0.15 * i) * 100) / 100;
    const expenses = Math.round(avgExpenses * Math.pow(1 + a.expenseGrowth / 100, i) * 100) / 100;
    monthsAhead.push({
      key,
      label: new Date(`${key}-02`).toLocaleDateString("en-US", { month: "short", year: "2-digit" }),
      revenue,
      expenses,
      profit: revenue - expenses,
    });
  }

  const next3 = monthsAhead.slice(0, 3).reduce((s, m) => s + m.revenue, 0);
  const next6 = monthsAhead.slice(0, 6).reduce((s, m) => s + m.revenue, 0);
  const next3Exp = monthsAhead.slice(0, 3).reduce((s, m) => s + m.expenses, 0);
  const next6Exp = monthsAhead.slice(0, 6).reduce((s, m) => s + m.expenses, 0);

  const year = new Date().getFullYear();
  const yearActual = (await collectedRevenue(`${year}-01-01`, today)).amount;
  const yearExpenseActual = (await expensesTotal(`${year}-01-01`, today)).paid;
  const yearProjection = monthsAhead.reduce((s, m) => s + m.revenue, 0);
  const yearExpenseProjection = monthsAhead.reduce((s, m) => s + m.expenses, 0);

  return {
    scenario,
    growth: growthFor(scenario, a),
    baseline,
    mrr,
    currentMonthRevenue,
    currentMonthExpenses,
    mtdRevenue,
    mtdExpenses,
    runRateRevenue,
    monthsAhead,
    next3,
    next6,
    next3Exp,
    next6Exp,
    next3Profit: next3 - next3Exp,
    next6Profit: next6 - next6Exp,
    yearProjection,
    yearExpenseProjection,
    yearProfit: yearProjection - yearExpenseProjection,
    yearActual,
    yearExpenseActual,
  };
}

export async function allScenarios() {
  const out = [];
  for (const s of ["Conservative", "Expected", "Optimistic"] as Scenario[]) {
    out.push(await projection(s));
  }
  return out;
}
