export interface DashboardPeriod {
  start: string;
  endExclusive: string;
}

export interface DashboardBudgetItem {
  id: string;
  name: string;
  category: string;
  limitMinor: string;
  spentMinor: string;
  progressPercent: number;
}

export interface DashboardSavingsGoal {
  id: string;
  name: string;
  targetAmountMinor: string;
  savedAmountMinor: string;
  progressPercent: number;
  targetDate: string | null;
}

export interface DashboardSummary {
  userName: string | null;
  currency: string;
  period: DashboardPeriod;
  dataBasis: 'RECORDED_TRANSACTIONS';
  incomeMinor: string;
  expensesMinor: string;
  balanceMinor: string;
  savingsAmountMinor: string | null;
  savingsSource: 'SELF_REPORTED' | 'NOT_REPORTED';
  monthlyBudget: {
    limitMinor: string;
    spentMinor: string;
    budgets: DashboardBudgetItem[];
  };
  savingsGoals: DashboardSavingsGoal[];
}

export interface DashboardExpenseCategory {
  category: string;
  amountMinor: string;
  sharePercent: number;
}

export interface DashboardRecentTransaction {
  id: string;
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  source: 'INCOME_RECORD' | 'TRANSACTION';
  title: string;
  subtitle: string | null;
  amountMinor: string;
  currency: string;
  occurredAt: string;
}

export interface DashboardInsight {
  id: string;
  title: string;
  description: string;
  tone: 'NEUTRAL' | 'POSITIVE' | 'ATTENTION';
  dataBasis:
    | 'RECORDED_TRANSACTIONS'
    | 'RECORDED_BUDGETS'
    | 'RECORDED_SAVINGS_GOALS';
}
