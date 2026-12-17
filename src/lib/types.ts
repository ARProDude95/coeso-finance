export type Role = "OWNER" | "FINANCE_MANAGER" | "SALES_MANAGER" | "SALESPERSON";

export const ROLES: { value: Role; label: string; blurb: string }[] = [
  {
    value: "OWNER",
    label: "Owner / Super Admin",
    blurb: "Complete access. Manages users, settings, all money data and reports.",
  },
  {
    value: "FINANCE_MANAGER",
    label: "Finance Manager",
    blurb: "Revenue, expenses, reports and analytics. Cannot change owner permissions.",
  },
  {
    value: "SALES_MANAGER",
    label: "Sales Manager",
    blurb: "Sales analytics, deals, commissions and sales targets.",
  },
  {
    value: "SALESPERSON",
    label: "Salesperson",
    blurb: "Own performance, own deals and personal targets only.",
  },
];

export type Permission =
  | "view:all-finance"
  | "manage:revenue"
  | "manage:expenses"
  | "manage:goals"
  | "manage:streams"
  | "manage:clients"
  | "manage:deals"
  | "manage:subscriptions"
  | "manage:sales"
  | "manage:commissions"
  | "manage:users"
  | "manage:settings"
  | "view:reports"
  | "export:data";

const MATRIX: Record<Role, Permission[]> = {
  OWNER: [
    "view:all-finance",
    "manage:revenue",
    "manage:expenses",
    "manage:goals",
    "manage:streams",
    "manage:clients",
    "manage:deals",
    "manage:subscriptions",
    "manage:sales",
    "manage:commissions",
    "manage:users",
    "manage:settings",
    "view:reports",
    "export:data",
  ],
  FINANCE_MANAGER: [
    "view:all-finance",
    "manage:revenue",
    "manage:expenses",
    "manage:goals",
    "manage:streams",
    "manage:clients",
    "manage:deals",
    "manage:subscriptions",
    "view:reports",
    "export:data",
    "manage:commissions",
  ],
  SALES_MANAGER: [
    "manage:deals",
    "manage:clients",
    "manage:sales",
    "manage:commissions",
    "manage:goals",
    "view:reports",
  ],
  SALESPERSON: ["manage:deals"],
};

export function roleLabel(role: string): string {
  return ROLES.find((r) => r.value === role)?.label.split(" /")[0] ?? "Salesperson";
}

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role]?.includes(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return MATRIX[role] ?? [];
}

export const TX_STATUSES = [
  "Paid",
  "Pending",
  "Partially Paid",
  "Overdue",
  "Refunded",
  "Cancelled",
] as const;
export const PAYMENT_METHODS = [
  "Bank Transfer",
  "Credit Card",
  "UPI",
  "PayPal",
  "Stripe",
  "Cash",
  "Wire",
  "Other",
] as const;

export const CURRENCIES = ["USD", "INR", "EUR", "GBP", "AED", "SGD"] as const;

export const GOAL_PERIODS = ["Daily", "Weekly", "Monthly", "Quarterly", "Annual"] as const;
export const GOAL_PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;
export const GOAL_STATUSES = ["Not Started", "On Track", "At Risk", "Achieved", "Missed"] as const;
export const MILESTONES = [25, 50, 75, 90, 100, 125, 150] as const;

export const DEAL_STATUSES = [
  "Lead",
  "Contacted",
  "Negotiation",
  "Proposal Sent",
  "Won",
  "Lost",
] as const;

export const EXPENSE_STATUSES = ["Paid", "Pending", "Overdue"] as const;

export const SUB_STATUSES = ["Active", "Cancelled", "Past Due"] as const;

export const CLIENT_CATEGORIES = [
  "Membership",
  "Agency",
  "Enterprise",
  "Small Business",
  "Creator",
  "Partner",
] as const;

export const CLIENT_SOURCES = [
  "Referral",
  "Organic",
  "LinkedIn",
  "Instagram",
  "Event",
  "Outbound",
  "Affiliate",
  "Paid Ads",
] as const;
