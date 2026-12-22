ALTER TABLE "NotificationPreference"
  ALTER COLUMN "notificationsEnabled" SET DEFAULT false,
  ALTER COLUMN "pushEnabled" SET DEFAULT false,
  ADD COLUMN "monthlyBudgetReminders" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "savingsGoalReminders" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "spendingLimitAlerts" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "monthlyFinancialSummaries" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "expoPushToken" VARCHAR(255);

UPDATE "NotificationPreference"
SET "notificationsEnabled" = false, "pushEnabled" = false;
