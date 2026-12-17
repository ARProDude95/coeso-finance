import { setting } from "./db";

export type CompanyGoalLike = {
  id: number;
  metric?: string;
  stream_id?: number | null;
  user_id?: number | null;
  team_id?: number | null;
  end_date?: string;
  progress?: { targetBase?: number };
};

export function companyGoalKey(demo: boolean): string {
  return demo ? "company_goal_id_demo" : "company_goal_id_live";
}

export async function companyGoalId(demo: boolean): Promise<number | null> {
  const id = Number((await setting(companyGoalKey(demo), "")) || 0);
  return Number.isFinite(id) && id > 0 ? id : null;
}

/**
 * Picks the goal for the "Company goal" card.
 * 1. A goal pinned by the owner (when it is in the given list).
 * 2. Otherwise the company-wide Total revenue goal (no stream, person or team)
 *    with the largest target. Progress percent is never used to choose it.
 */
export function pickCompanyGoal<T extends CompanyGoalLike>(
  goals: T[],
  pinnedId: number | null
): { goal: T | undefined; pinned: boolean } {
  if (pinnedId) {
    const pinnedGoal = goals.find((g) => g.id === pinnedId);
    if (pinnedGoal) return { goal: pinnedGoal, pinned: true };
  }
  const companyWide = goals
    .filter((g) => g.metric === "Total revenue" && !g.stream_id && !g.user_id && !g.team_id)
    .sort(
      (a, b) =>
        (b.progress?.targetBase ?? 0) - (a.progress?.targetBase ?? 0) ||
        String(b.end_date ?? "").localeCompare(String(a.end_date ?? "")) ||
        b.id - a.id
    );
  return { goal: companyWide[0], pinned: false };
}
