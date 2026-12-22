export interface NotificationPreferencesResponse {
  notificationsEnabled: boolean;
  monthlyBudgetReminders: boolean;
  savingsGoalReminders: boolean;
  spendingLimitAlerts: boolean;
  monthlyFinancialSummaries: boolean;
  pushEnabled: boolean;
  pushRegistered: boolean;
  pushDeliveryConfigured: boolean;
}

export type NemoNotificationType =
  | 'MONTHLY_BUDGET_REMINDER'
  | 'SAVINGS_GOAL_REMINDER'
  | 'SPENDING_LIMIT_ALERT'
  | 'MONTHLY_FINANCIAL_SUMMARY';

export interface NemoNotification {
  id: string;
  type: NemoNotificationType;
  title: string;
  body: string;
  route: string;
  scheduledFor: string | null;
}

export type SpendingWarning = 'ON_TRACK' | 'NEAR_LIMIT' | 'EXCEEDED';

export interface SpendingLimitSnapshot {
  periodStart: string;
  warnings: Map<string, SpendingWarning>;
}
