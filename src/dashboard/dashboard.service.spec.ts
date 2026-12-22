import type { PrismaService } from '../database/prisma.service.js';
import type { DashboardSummary } from './dashboard.types.js';
import { DashboardService, getUtcMonthRange } from './dashboard.service.js';

describe('DashboardService', () => {
  it('uses a UTC month with an exclusive next-month boundary', () => {
    const period = getUtcMonthRange(new Date('2026-12-17T17:07:44.190+05:30'));

    expect(period).toEqual({
      start: new Date('2026-12-01T00:00:00.000Z'),
      endExclusive: new Date('2027-01-01T00:00:00.000Z'),
    });
  });

  it('calculates the monthly balance from recorded income and expenses', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));
    try {
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            displayName: 'Nemo User',
            currency: 'USD',
            financialProfile: {
              name: null,
              currentSavings: { toString: () => '1250.00' },
            },
          }),
        },
        income: {
          aggregate: vi
            .fn()
            .mockResolvedValue({ _sum: { amountMinor: 50000n } }),
        },
        transaction: {
          aggregate: vi.fn().mockImplementation(({ where }) =>
            Promise.resolve({
              _sum: {
                amountMinor: where.type === 'INCOME' ? 10000n : 17500n,
              },
            }),
          ),
          groupBy: vi.fn().mockResolvedValue([
            { category: 'Groceries', _sum: { amountMinor: 10000n } },
            { category: 'Transport', _sum: { amountMinor: 7500n } },
          ]),
        },
        budget: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'budget-groceries',
              name: 'Groceries',
              category: 'Groceries',
              amountLimitMinor: 15000n,
            },
            {
              id: 'budget-transport',
              name: 'Transport',
              category: 'Transport',
              amountLimitMinor: 6000n,
            },
          ]),
        },
        savingsGoal: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'goal-id',
              name: 'Emergency fund',
              targetAmountMinor: 100000n,
              savedAmountMinor: 50000n,
              targetDate: null,
            },
          ]),
        },
      };
      const service = new DashboardService(prisma as unknown as PrismaService);

      const result = await service.getSummary('user-id');

      expect(result).toMatchObject({
        userName: 'Nemo User',
        currency: 'USD',
        dataBasis: 'RECORDED_TRANSACTIONS',
        incomeMinor: '60000',
        expensesMinor: '17500',
        balanceMinor: '42500',
        savingsAmountMinor: '125000',
        savingsSource: 'SELF_REPORTED',
        monthlyBudget: {
          limitMinor: '21000',
          spentMinor: '17500',
          budgets: [
            {
              id: 'budget-groceries',
              progressPercent: 66.66,
            },
            {
              id: 'budget-transport',
              progressPercent: 125,
            },
          ],
        },
        savingsGoals: [
          { id: 'goal-id', progressPercent: 50, savedAmountMinor: '50000' },
        ],
      });
      expect(prisma.income.aggregate).toHaveBeenCalledWith({
        where: {
          userId: 'user-id',
          receivedAt: {
            gte: new Date('2026-12-01T00:00:00.000Z'),
            lt: new Date('2027-01-01T00:00:00.000Z'),
          },
        },
        _sum: { amountMinor: true },
      });
      expect(prisma.transaction.aggregate).toHaveBeenCalledWith({
        where: {
          userId: 'user-id',
          type: 'EXPENSE',
          occurredAt: {
            gte: new Date('2026-12-01T00:00:00.000Z'),
            lt: new Date('2027-01-01T00:00:00.000Z'),
          },
        },
        _sum: { amountMinor: true },
      });
      expect(prisma.transaction.aggregate).toHaveBeenCalledWith({
        where: {
          userId: 'user-id',
          type: 'INCOME',
          occurredAt: {
            gte: new Date('2026-12-01T00:00:00.000Z'),
            lt: new Date('2027-01-01T00:00:00.000Z'),
          },
        },
        _sum: { amountMinor: true },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns zero recorded totals and no invented savings for an empty month', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));
    try {
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            displayName: null,
            currency: 'USD',
            financialProfile: { name: null, currentSavings: null },
          }),
        },
        income: {
          aggregate: vi.fn().mockResolvedValue({ _sum: { amountMinor: null } }),
        },
        transaction: {
          aggregate: vi.fn().mockResolvedValue({ _sum: { amountMinor: null } }),
          groupBy: vi.fn().mockResolvedValue([]),
        },
        budget: { findMany: vi.fn().mockResolvedValue([]) },
        savingsGoal: { findMany: vi.fn().mockResolvedValue([]) },
      };
      const service = new DashboardService(prisma as unknown as PrismaService);

      const result = await service.getSummary('user-id');

      expect(result.incomeMinor).toBe('0');
      expect(result.expensesMinor).toBe('0');
      expect(result.balanceMinor).toBe('0');
      expect(result.savingsAmountMinor).toBeNull();
      expect(result.savingsSource).toBe('NOT_REPORTED');
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns recorded income, expenses, and transfers in recent activity', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));
    try {
      const prisma = {
        income: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'income-record',
              source: 'Salary',
              description: null,
              amountMinor: 50000n,
              currency: 'USD',
              receivedAt: new Date('2026-12-03T00:00:00.000Z'),
            },
          ]),
        },
        transaction: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'transfer-record',
              type: 'TRANSFER',
              category: 'Transfer',
              merchant: null,
              description: 'Between accounts',
              amountMinor: 2500n,
              currency: 'USD',
              occurredAt: new Date('2026-12-05T00:00:00.000Z'),
            },
            {
              id: 'income-transaction',
              type: 'INCOME',
              category: 'Income',
              merchant: null,
              description: 'Payroll',
              amountMinor: 10000n,
              currency: 'USD',
              occurredAt: new Date('2026-12-04T00:00:00.000Z'),
            },
          ]),
        },
      };
      const service = new DashboardService(prisma as unknown as PrismaService);

      const result = await service.getRecentTransactions('user-id');

      expect(
        result.map(({ id, type, source }) => ({ id, type, source })),
      ).toEqual([
        {
          id: 'transfer-record',
          type: 'TRANSFER',
          source: 'TRANSACTION',
        },
        {
          id: 'income-transaction',
          type: 'INCOME',
          source: 'TRANSACTION',
        },
        {
          id: 'income-record',
          type: 'INCOME',
          source: 'INCOME_RECORD',
        },
      ]);
      expect(prisma.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            type: { in: ['INCOME', 'EXPENSE', 'TRANSFER'] },
          }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns no insights when there is not enough recorded data', async () => {
    const summary: DashboardSummary = {
      userName: null,
      currency: 'USD',
      period: {
        start: '2026-12-01T00:00:00.000Z',
        endExclusive: '2027-01-01T00:00:00.000Z',
      },
      dataBasis: 'RECORDED_TRANSACTIONS',
      incomeMinor: '0',
      expensesMinor: '0',
      balanceMinor: '0',
      savingsAmountMinor: null,
      savingsSource: 'NOT_REPORTED',
      monthlyBudget: { limitMinor: '0', spentMinor: '0', budgets: [] },
      savingsGoals: [],
    };
    const prisma = {
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new DashboardService(prisma as unknown as PrismaService);
    vi.spyOn(service, 'getSummary').mockResolvedValue(summary);
    vi.spyOn(service, 'getExpenseBreakdown').mockResolvedValue([]);

    await expect(service.getInsights('user-id')).resolves.toEqual([]);
  });

  it('reports recorded income and expenses when they are equal', async () => {
    const summary: DashboardSummary = {
      userName: null,
      currency: 'USD',
      period: {
        start: '2026-12-01T00:00:00.000Z',
        endExclusive: '2027-01-01T00:00:00.000Z',
      },
      dataBasis: 'RECORDED_TRANSACTIONS',
      incomeMinor: '50000',
      expensesMinor: '50000',
      balanceMinor: '0',
      savingsAmountMinor: null,
      savingsSource: 'NOT_REPORTED',
      monthlyBudget: { limitMinor: '0', spentMinor: '0', budgets: [] },
      savingsGoals: [],
    };
    const service = new DashboardService({
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService);
    vi.spyOn(service, 'getSummary').mockResolvedValue(summary);
    vi.spyOn(service, 'getExpenseBreakdown').mockResolvedValue([]);

    await expect(service.getInsights('user-id')).resolves.toContainEqual(
      expect.objectContaining({
        id: 'recorded-cash-flow',
        title: 'Recorded income and expenses are currently even',
      }),
    );
  });

  it('reports the full budget remainder when a budget exists before expenses are recorded', async () => {
    const summary: DashboardSummary = {
      userName: null,
      currency: 'USD',
      period: {
        start: '2026-12-01T00:00:00.000Z',
        endExclusive: '2027-01-01T00:00:00.000Z',
      },
      dataBasis: 'RECORDED_TRANSACTIONS',
      incomeMinor: '0',
      expensesMinor: '0',
      balanceMinor: '0',
      savingsAmountMinor: null,
      savingsSource: 'NOT_REPORTED',
      monthlyBudget: {
        limitMinor: '50000',
        spentMinor: '0',
        budgets: [
          {
            id: 'budget-1',
            name: 'Groceries',
            category: 'Groceries',
            limitMinor: '50000',
            spentMinor: '0',
            progressPercent: 0,
          },
        ],
      },
      savingsGoals: [],
    };
    const service = new DashboardService({
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService);
    vi.spyOn(service, 'getSummary').mockResolvedValue(summary);
    vi.spyOn(service, 'getExpenseBreakdown').mockResolvedValue([]);

    await expect(service.getInsights('user-id')).resolves.toContainEqual(
      expect.objectContaining({
        id: 'monthly-budget-remaining',
        description: expect.stringContaining('USD 500.00'),
      }),
    );
  });

  it('derives spending, recurring subscription, budget, cash-flow, and savings insights from records', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));
    try {
      const summary: DashboardSummary = {
        userName: null,
        currency: 'USD',
        period: {
          start: '2026-12-01T00:00:00.000Z',
          endExclusive: '2027-01-01T00:00:00.000Z',
        },
        dataBasis: 'RECORDED_TRANSACTIONS',
        incomeMinor: '200000',
        expensesMinor: '120000',
        balanceMinor: '80000',
        savingsAmountMinor: null,
        savingsSource: 'NOT_REPORTED',
        monthlyBudget: {
          limitMinor: '200000',
          spentMinor: '120000',
          budgets: [
            {
              id: 'shopping-budget',
              name: 'Shopping',
              category: 'Shopping',
              limitMinor: '40000',
              spentMinor: '60000',
              progressPercent: 150,
            },
            {
              id: 'grocery-budget',
              name: 'Groceries',
              category: 'Groceries',
              limitMinor: '160000',
              spentMinor: '60000',
              progressPercent: 37.5,
            },
          ],
        },
        savingsGoals: [
          {
            id: 'goal-1',
            name: 'Emergency fund',
            targetAmountMinor: '100000',
            savedAmountMinor: '25000',
            progressPercent: 25,
            targetDate: null,
          },
        ],
      };
      const service = new DashboardService({
        transaction: {
          findMany: vi.fn().mockResolvedValue([
            { merchant: 'Netflix', occurredAt: new Date('2026-10-12T00:00:00Z') },
            { merchant: 'Netflix', occurredAt: new Date('2026-11-12T00:00:00Z') },
            { merchant: 'Netflix', occurredAt: new Date('2026-12-12T00:00:00Z') },
          ]),
        },
      } as unknown as PrismaService);
      vi.spyOn(service, 'getSummary').mockResolvedValue(summary);
      vi.spyOn(service, 'getExpenseBreakdown').mockResolvedValue([
        { category: 'Shopping', amountMinor: '60000', sharePercent: 50 },
        { category: 'Subscriptions', amountMinor: '30000', sharePercent: 25 },
        { category: 'Groceries', amountMinor: '30000', sharePercent: 25 },
      ]);

      const insights = await service.getInsights('user-id');
      const insightIds = insights.map((insight) => insight.id);

      expect(insightIds).toEqual(
        expect.arrayContaining([
          'recorded-cash-flow',
          'top-expense-category',
          'budget-exceeded',
          'monthly-budget-remaining',
          'recurring-subscription-netflix',
          'savings-goal-goal-1',
          'discretionary-spending',
        ]),
      );
      expect(insights.find((insight) => insight.id === 'monthly-budget-remaining'))
        .toMatchObject({
          description: expect.stringContaining('USD 800.00'),
          dataBasis: 'RECORDED_BUDGETS',
        });
    } finally {
      vi.useRealTimers();
    }
  });
});
