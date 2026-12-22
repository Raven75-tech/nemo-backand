export interface SavingsGoalRecord {
  id: string;
  name: string;
  targetAmountMinor: string;
  savedAmountMinor: string;
  remainingAmountMinor: string;
  progressPercent: number;
  currency: string;
  targetDate: string | null;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
  createdAt: string;
}

export interface SavingsContributionResponse {
  goal: SavingsGoalRecord;
  contributedAmountMinor: string;
  milestoneReached: 25 | 50 | 75 | 100 | null;
}
