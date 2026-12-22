export interface BudgetRecord {
  id: string;
  name: string;
  category: string;
  amountLimitMinor: string;
  spentMinor: string;
  remainingMinor: string;
  overspentMinor: string;
  progressPercent: number;
  warning: 'ON_TRACK' | 'NEAR_LIMIT' | 'EXCEEDED';
  currency: string;
  period: 'MONTHLY';
  startDate: string;
  endDate: string | null;
}

export interface BudgetOverview {
  currency: string;
  period: {
    start: string;
    endExclusive: string;
  };
  totalLimitMinor: string;
  totalSpentMinor: string;
  totalRemainingMinor: string;
  totalOverspentMinor: string;
  spendingPercent: number;
  budgets: BudgetRecord[];
}
