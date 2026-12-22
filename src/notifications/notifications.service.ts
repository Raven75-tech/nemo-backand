import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { formatMinorAmount } from '../common/finance/money.js';
import { DashboardService } from '../dashboard/dashboard.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { BudgetsService } from '../budgets/budgets.service.js';
import { SavingsGoalsService } from '../savings-goals/savings-goals.service.js';
import { ExpoPushGateway } from './expo-push.gateway.js';
import type { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto.js';
import type {
  NemoNotification,
  NotificationPreferencesResponse,
  SpendingLimitSnapshot,
  SpendingWarning,
} from './notifications.types.js';

const PREFERENCE_SELECT = {
  notificationsEnabled: true,
  monthlyBudgetReminders: true,
  savingsGoalReminders: true,
  spendingLimitAlerts: true,
  monthlyFinancialSummaries: true,
  pushEnabled: true,
  expoPushToken: true,
} as const;

const EARLY_MONTH_DAYS = 3;
const GOAL_REMINDER_LEAD_DAYS = 7;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dashboardService: DashboardService,
    private readonly budgetsService: BudgetsService,
    private readonly savingsGoalsService: SavingsGoalsService,
    private readonly expoPushGateway: ExpoPushGateway,
  ) {}

  async getPreferences(userId: string): Promise<NotificationPreferencesResponse> {
    const preference = await this.getOrCreatePreference(userId);
    return this.serializePreferences(preference);
  }

  async updatePreferences(
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesResponse> {
    const current = await this.getOrCreatePreference(userId);
    const nextToken =
      dto.expoPushToken === undefined
        ? current.expoPushToken
        : dto.expoPushToken;
    const nextPushEnabled = dto.pushEnabled ?? current.pushEnabled;

    if (nextPushEnabled && !this.expoPushGateway.isConfigured) {
      throw new BadRequestException(
        'Push delivery is not configured for this service.',
      );
    }
    if (nextPushEnabled && !nextToken) {
      throw new BadRequestException(
        'Register a device before enabling push notifications.',
      );
    }

    const preference = await this.prisma.notificationPreference.update({
      where: { userId },
      data: {
        notificationsEnabled: dto.notificationsEnabled,
        monthlyBudgetReminders: dto.monthlyBudgetReminders,
        savingsGoalReminders: dto.savingsGoalReminders,
        spendingLimitAlerts: dto.spendingLimitAlerts,
        monthlyFinancialSummaries: dto.monthlyFinancialSummaries,
        pushEnabled: nextPushEnabled,
        expoPushToken:
          dto.pushEnabled === false
            ? null
            : dto.expoPushToken === undefined
              ? undefined
              : dto.expoPushToken,
      },
      select: PREFERENCE_SELECT,
    });
    return this.serializePreferences(preference);
  }

  async getNotifications(userId: string): Promise<NemoNotification[]> {
    const preferences = await this.getOrCreatePreference(userId);
    if (!preferences.notificationsEnabled) {
      return [];
    }

    const now = new Date();
    const notifications: NemoNotification[] = [];
    const isEarlyMonth = now.getUTCDate() <= EARLY_MONTH_DAYS;
    const needsBudgets =
      preferences.monthlyBudgetReminders || preferences.spendingLimitAlerts;
    const [budgetOverview, goals, previousMonthSummary] = await Promise.all([
      needsBudgets ? this.budgetsService.listBudgets(userId) : null,
      preferences.savingsGoalReminders
        ? this.savingsGoalsService.listGoals(userId)
        : [],
      preferences.monthlyFinancialSummaries && isEarlyMonth
        ? this.dashboardService.getSummary(
            userId,
            new Date(
              Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 12),
            ),
          )
        : null,
    ]);

    if (
      preferences.monthlyBudgetReminders &&
      isEarlyMonth &&
      budgetOverview &&
      budgetOverview.budgets.length > 0
    ) {
      notifications.push({
        id: `monthly-budget-${budgetOverview.period.start.slice(0, 7)}`,
        type: 'MONTHLY_BUDGET_REMINDER',
        title: 'A new month is a good time to review your budgets',
        body: 'Check your monthly budget limits and make a plan that feels manageable.',
        route: '/(tabs)/budgets',
        scheduledFor: null,
      });
    }

    if (preferences.spendingLimitAlerts && budgetOverview) {
      const alertedCategories = new Set<string>();
      const sortedBudgets = [...budgetOverview.budgets].sort(
        (left, right) =>
          warningSeverity(right.warning) - warningSeverity(left.warning),
      );
      for (const budget of sortedBudgets) {
        if (
          budget.warning === 'ON_TRACK' ||
          alertedCategories.has(budget.category)
        ) {
          continue;
        }
        alertedCategories.add(budget.category);
        notifications.push({
          id: `spending-limit-${budget.id}-${budgetOverview.period.start.slice(0, 10)}`,
          type: 'SPENDING_LIMIT_ALERT',
          title:
            budget.warning === 'EXCEEDED'
              ? `${budget.category} is over its limit`
              : `${budget.category} is nearing its limit`,
          body:
            budget.warning === 'EXCEEDED'
              ? `Recorded spending is ${formatMinorAmount(
                  budget.overspentMinor,
                  budget.currency,
                )} above this month's budget.`
              : `${formatMinorAmount(
                  budget.remainingMinor,
                  budget.currency,
                )} remains in this month's budget.`,
          route: '/(tabs)/budgets',
          scheduledFor: null,
        });
      }
    }

    if (preferences.savingsGoalReminders) {
      for (const goal of goals) {
        if (goal.status !== 'ACTIVE' || !goal.targetDate) {
          continue;
        }
        const targetDate = new Date(goal.targetDate);
        if (targetDate <= now) {
          continue;
        }
        const reminderDate = new Date(
          targetDate.getTime() -
            GOAL_REMINDER_LEAD_DAYS * 24 * 60 * 60 * 1000,
        );
        const scheduledFor =
          reminderDate > now
            ? reminderDate
            : new Date(now.getTime() + 60 * 1000);
        notifications.push({
          id: `savings-goal-${goal.id}`,
          type: 'SAVINGS_GOAL_REMINDER',
          title: `A check-in for ${goal.name}`,
          body: `Your target date is ${targetDate.toLocaleDateString('en-CA', {
            timeZone: 'UTC',
          })}. Review your goal progress in Nemo.`,
          route: `/(finance)/savings-goals/${goal.id}`,
          scheduledFor: scheduledFor.toISOString(),
        });
      }
    }

    if (
      previousMonthSummary &&
      (BigInt(previousMonthSummary.incomeMinor) > 0n ||
        BigInt(previousMonthSummary.expensesMinor) > 0n)
    ) {
      const month = new Intl.DateTimeFormat('en', {
        month: 'long',
        timeZone: 'UTC',
      }).format(new Date(previousMonthSummary.period.start));
      notifications.push({
        id: `monthly-summary-${previousMonthSummary.period.start.slice(0, 7)}`,
        type: 'MONTHLY_FINANCIAL_SUMMARY',
        title: `Your ${month} financial summary is ready`,
        body: `Recorded income: ${formatMinorAmount(
          previousMonthSummary.incomeMinor,
          previousMonthSummary.currency,
        )}. Recorded expenses: ${formatMinorAmount(
          previousMonthSummary.expensesMinor,
          previousMonthSummary.currency,
        )}.`,
        route: '/(tabs)',
        scheduledFor: null,
      });
    }

    return notifications;
  }

  async captureSpendingLimitState(
    userId: string,
  ): Promise<SpendingLimitSnapshot | null> {
    if (!this.expoPushGateway.isConfigured) {
      return null;
    }

    try {
      const preference = await this.prisma.notificationPreference.findUnique({
        where: { userId },
        select: {
          notificationsEnabled: true,
          spendingLimitAlerts: true,
          pushEnabled: true,
          expoPushToken: true,
        },
      });
      if (
        !preference?.notificationsEnabled ||
        !preference.spendingLimitAlerts ||
        !preference.pushEnabled ||
        !preference.expoPushToken
      ) {
        return null;
      }

      const overview = await this.budgetsService.listBudgets(userId);
      return {
        periodStart: overview.period.start,
        warnings: warningsByCategory(overview.budgets),
      };
    } catch (error) {
      this.logger.error(
        'Could not capture spending-limit state before a financial update.',
        error instanceof Error ? error.message : 'Unknown notification error.',
      );
      return null;
    }
  }

  async sendNewSpendingLimitAlerts(
    userId: string,
    previousState: SpendingLimitSnapshot | null,
  ): Promise<void> {
    if (!previousState || !this.expoPushGateway.isConfigured) {
      return;
    }
    try {
      await this.sendSpendingLimitTransitions(userId, previousState);
    } catch (error) {
      this.logger.error(
        'Could not evaluate spending-limit alerts after a financial update.',
        error instanceof Error ? error.message : 'Unknown notification error.',
      );
    }
  }

  private async sendSpendingLimitTransitions(
    userId: string,
    previousState: SpendingLimitSnapshot,
  ): Promise<void> {
    const preference = await this.prisma.notificationPreference.findUnique({
      where: { userId },
      select: {
        notificationsEnabled: true,
        spendingLimitAlerts: true,
        pushEnabled: true,
        expoPushToken: true,
      },
    });
    if (
      !preference?.notificationsEnabled ||
      !preference.spendingLimitAlerts ||
      !preference.pushEnabled ||
      !preference.expoPushToken
    ) {
      return;
    }

    const overview = await this.budgetsService.listBudgets(userId);
    if (overview.period.start !== previousState.periodStart) {
      return;
    }
    const priorWarnings = previousState.warnings;
    const currentBudgets = [...overview.budgets].sort(
      (left, right) =>
        warningSeverity(right.warning) - warningSeverity(left.warning),
    );
    const alertedCategories = new Set<string>();
    for (const budget of currentBudgets) {
      if (alertedCategories.has(budget.category)) {
        continue;
      }
      const previousWarning = priorWarnings.get(budget.category) ?? 'ON_TRACK';
      if (!crossedNotificationThreshold(previousWarning, budget.warning)) {
        continue;
      }
      alertedCategories.add(budget.category);
      const notification = {
        title:
          budget.warning === 'EXCEEDED'
            ? `${budget.category} is over its limit`
            : `${budget.category} is nearing its limit`,
        body:
          budget.warning === 'EXCEEDED'
            ? `Recorded spending is ${formatMinorAmount(
                budget.overspentMinor,
                budget.currency,
              )} above this month's budget.`
            : `${formatMinorAmount(
                budget.remainingMinor,
                budget.currency,
              )} remains in this month's budget.`,
      };
      await this.expoPushGateway.send({
        to: preference.expoPushToken,
        ...notification,
        data: {
          notificationType: 'SPENDING_LIMIT_ALERT',
          route: '/(tabs)/budgets',
        },
      });
    }
  }

  private async getOrCreatePreference(userId: string) {
    return this.prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId },
      update: {},
      select: PREFERENCE_SELECT,
    });
  }

  private serializePreferences(preference: {
    notificationsEnabled: boolean;
    monthlyBudgetReminders: boolean;
    savingsGoalReminders: boolean;
    spendingLimitAlerts: boolean;
    monthlyFinancialSummaries: boolean;
    pushEnabled: boolean;
    expoPushToken: string | null;
  }): NotificationPreferencesResponse {
    const pushDeliveryConfigured = this.expoPushGateway.isConfigured;
    return {
      notificationsEnabled: preference.notificationsEnabled,
      monthlyBudgetReminders: preference.monthlyBudgetReminders,
      savingsGoalReminders: preference.savingsGoalReminders,
      spendingLimitAlerts: preference.spendingLimitAlerts,
      monthlyFinancialSummaries: preference.monthlyFinancialSummaries,
      pushEnabled:
        pushDeliveryConfigured &&
        preference.pushEnabled &&
        preference.expoPushToken !== null,
      pushRegistered: preference.expoPushToken !== null,
      pushDeliveryConfigured,
    };
  }
}

function warningsByCategory(
  budgets: Array<{ category: string; warning: SpendingWarning }>,
): Map<string, SpendingWarning> {
  const severity: Record<SpendingWarning, number> = {
    ON_TRACK: 0,
    NEAR_LIMIT: 1,
    EXCEEDED: 2,
  };
  const result = new Map<string, SpendingWarning>();
  for (const budget of budgets) {
    const current = result.get(budget.category);
    if (!current || severity[budget.warning] > severity[current]) {
      result.set(budget.category, budget.warning);
    }
  }
  return result;
}

function crossedNotificationThreshold(
  previous: SpendingWarning,
  current: SpendingWarning,
): boolean {
  return (
    (previous === 'ON_TRACK' && current !== 'ON_TRACK') ||
    (previous === 'NEAR_LIMIT' && current === 'EXCEEDED')
  );
}

function warningSeverity(warning: SpendingWarning): number {
  if (warning === 'EXCEEDED') {
    return 2;
  }
  return warning === 'NEAR_LIMIT' ? 1 : 0;
}
