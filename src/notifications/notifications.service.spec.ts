import { BadRequestException } from '@nestjs/common';
import type { BudgetsService } from '../budgets/budgets.service.js';
import type { DashboardService } from '../dashboard/dashboard.service.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { SavingsGoalsService } from '../savings-goals/savings-goals.service.js';
import type { ExpoPushGateway } from './expo-push.gateway.js';
import { NotificationsService } from './notifications.service.js';

const userId = 'c0a80101-0000-4000-8000-000000000001';

function createService(pushConfigured = false) {
  const preference = {
    notificationsEnabled: false,
    monthlyBudgetReminders: true,
    savingsGoalReminders: true,
    spendingLimitAlerts: true,
    monthlyFinancialSummaries: true,
    pushEnabled: false,
    expoPushToken: null as string | null,
  };
  const prisma = {
    notificationPreference: {
      upsert: vi.fn().mockResolvedValue(preference),
      update: vi.fn().mockImplementation(({ data }) =>
        Promise.resolve({ ...preference, ...data }),
      ),
      findUnique: vi.fn().mockResolvedValue(preference),
    },
  };
  const budgetsService = {
    listBudgets: vi.fn().mockResolvedValue({
      currency: 'USD',
      period: {
        start: '2026-12-01T00:00:00.000Z',
        endExclusive: '2027-01-01T00:00:00.000Z',
      },
      budgets: [
        {
          id: 'budget-1',
          category: 'Groceries',
          amountLimitMinor: '10000',
          spentMinor: '9000',
          remainingMinor: '1000',
          overspentMinor: '0',
          progressPercent: 90,
          warning: 'NEAR_LIMIT',
          currency: 'USD',
        },
      ],
    }),
  };
  const savingsGoalsService = {
    listGoals: vi.fn().mockResolvedValue([
      {
        id: 'goal-1',
        name: 'Emergency fund',
        status: 'ACTIVE',
        targetDate: '2026-12-20T00:00:00.000Z',
      },
    ]),
  };
  const dashboardService = {
    getSummary: vi.fn().mockResolvedValue({
      incomeMinor: '50000',
      expensesMinor: '25000',
      currency: 'USD',
      period: {
        start: '2026-11-01T00:00:00.000Z',
        endExclusive: '2026-12-01T00:00:00.000Z',
      },
    }),
  };
  const expoPushGateway = {
    get isConfigured() {
      return pushConfigured;
    },
    send: vi.fn().mockResolvedValue(undefined),
  };
  const service = new NotificationsService(
    prisma as unknown as PrismaService,
    dashboardService as unknown as DashboardService,
    budgetsService as unknown as BudgetsService,
    savingsGoalsService as unknown as SavingsGoalsService,
    expoPushGateway as unknown as ExpoPushGateway,
  );
  return {
    service,
    preference,
    prisma,
    budgetsService,
    savingsGoalsService,
    dashboardService,
    expoPushGateway,
  };
}

describe('NotificationsService', () => {
  it('creates default preferences without claiming push delivery is configured', async () => {
    const { service, prisma } = createService();

    await expect(service.getPreferences(userId)).resolves.toMatchObject({
      notificationsEnabled: false,
      monthlyBudgetReminders: true,
      pushEnabled: false,
      pushRegistered: false,
      pushDeliveryConfigured: false,
    });
    expect(prisma.notificationPreference.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId },
        create: { userId },
      }),
    );
  });

  it('updates preferences only for the authenticated user', async () => {
    const { service, prisma } = createService();

    await service.updatePreferences(userId, {
      notificationsEnabled: false,
      monthlyBudgetReminders: false,
    });

    expect(prisma.notificationPreference.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId },
        data: expect.objectContaining({
          notificationsEnabled: false,
          monthlyBudgetReminders: false,
        }),
      }),
    );
  });

  it('does not return generated notifications when the user has disabled them', async () => {
    const { service, preference, budgetsService, savingsGoalsService } =
      createService();
    preference.notificationsEnabled = false;

    await expect(service.getNotifications(userId)).resolves.toEqual([]);
    expect(budgetsService.listBudgets).not.toHaveBeenCalled();
    expect(savingsGoalsService.listGoals).not.toHaveBeenCalled();
  });

  it('generates budget alerts and schedules only upcoming goal reminders from saved records', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));
    try {
      const { service, preference } = createService();
      preference.notificationsEnabled = true;

      const notifications = await service.getNotifications(userId);

      expect(notifications).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'SPENDING_LIMIT_ALERT',
            title: 'Groceries is nearing its limit',
            body: expect.stringContaining('USD 10.00 remains'),
            route: '/(tabs)/budgets',
          }),
          expect.objectContaining({
            type: 'SAVINGS_GOAL_REMINDER',
            title: 'A check-in for Emergency fund',
            route: '/(finance)/savings-goals/goal-1',
          }),
        ]),
      );
      expect(
        notifications.find(
          (notification) => notification.type === 'SAVINGS_GOAL_REMINDER',
        )?.scheduledFor,
      ).toBe('2026-12-17T12:01:00.000Z');
    } finally {
      vi.useRealTimers();
    }
  });

  it('includes a previous-month summary only when recorded income or expenses exist', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    try {
      const { service, preference, dashboardService } = createService();
      preference.notificationsEnabled = true;
      dashboardService.getSummary.mockResolvedValue({
        incomeMinor: '50000',
        expensesMinor: '25000',
        currency: 'USD',
        period: {
          start: '2026-12-01T00:00:00.000Z',
          endExclusive: '2027-01-01T00:00:00.000Z',
        },
      });

      const notifications = await service.getNotifications(userId);

      expect(dashboardService.getSummary).toHaveBeenCalledWith(
        userId,
        new Date('2026-12-31T12:00:00.000Z'),
      );
      expect(notifications).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'MONTHLY_BUDGET_REMINDER',
            route: '/(tabs)/budgets',
          }),
          expect.objectContaining({
            type: 'MONTHLY_FINANCIAL_SUMMARY',
            title: 'Your December financial summary is ready',
            body: expect.stringContaining('Recorded income: USD 500.00'),
          }),
        ]),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not generate a monthly summary when there is no recorded activity', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    try {
      const { service, preference, dashboardService } = createService();
      preference.notificationsEnabled = true;
      dashboardService.getSummary.mockResolvedValue({
        incomeMinor: '0',
        expensesMinor: '0',
        currency: 'USD',
        period: {
          start: '2026-12-01T00:00:00.000Z',
          endExclusive: '2027-01-01T00:00:00.000Z',
        },
      });

      const notifications = await service.getNotifications(userId);

      expect(
        notifications.some(
          (notification) =>
            notification.type === 'MONTHLY_FINANCIAL_SUMMARY',
        ),
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects push enablement unless server delivery is configured', async () => {
    const { service } = createService();

    await expect(
      service.updatePreferences(userId, {
        pushEnabled: true,
        expoPushToken: 'ExpoPushToken[device-token]',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sends a push only when recorded spending crosses a budget warning threshold', async () => {
    const { service, preference, budgetsService, expoPushGateway } =
      createService(true);
    preference.notificationsEnabled = true;
    preference.pushEnabled = true;
    preference.expoPushToken = 'ExpoPushToken[device-token]';
    const initialOverview = await budgetsService.listBudgets(userId);
    const previousState = {
      periodStart: initialOverview.period.start,
      warnings: new Map([['Groceries', 'ON_TRACK' as const]]),
    };
    budgetsService.listBudgets.mockResolvedValue({
      ...initialOverview,
      budgets: [
        {
          ...initialOverview.budgets[0],
          warning: 'NEAR_LIMIT',
        },
      ],
    });

    await service.sendNewSpendingLimitAlerts(userId, previousState);

    expect(expoPushGateway.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'ExpoPushToken[device-token]',
        data: {
          notificationType: 'SPENDING_LIMIT_ALERT',
          route: '/(tabs)/budgets',
        },
      }),
    );
  });
});
