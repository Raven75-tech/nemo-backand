export interface FinancialProfileResponse {
  name: string | null;
  ageRange: string | null;
  employmentStatus: string | null;
  occupation: string | null;
  incomeAmount: string | null;
  incomePeriod: string | null;
  primaryIncomeSource: string | null;
  additionalIncomeSources: string[];
  payFrequency: string | null;
  housingExpense: string | null;
  groceriesExpense: string | null;
  transportationExpense: string | null;
  utilitiesExpense: string | null;
  shoppingExpense: string | null;
  entertainmentExpense: string | null;
  subscriptionsExpense: string | null;
  healthcareExpense: string | null;
  otherExpenses: string | null;
  currentSavings: string | null;
  existingDebt: string | null;
  monthlyDebtRepayments: string | null;
  otherCommitments: string | null;
  financialGoals: string[];
  financialChallenges: string[];
  onboardingStep: number;
  onboardingCompleted: boolean;
}
