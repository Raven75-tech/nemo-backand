import { Injectable, NotFoundException } from '@nestjs/common';
import { formatMinorAmount } from '../common/finance/money.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  DashboardExpenseCategory,
  DashboardInsight,
  DashboardRecentTransaction,
  DashboardSummary,
} from './dashboard.types.js';

const RECENT_TRANSACTION_LIMIT = 6;
const DISCRETIONARY_CATEGORIES = new Set([
  'shopping',
  'entertainment',
  'subscriptions',
  'dining',
]);

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(
    userId: string,
    asOfDate = new Date(),
  ): Promise<DashboardSummary> {
    const { start, endExclusive } = getUtcMonthRange(asOfDate);
    const [
      user,
      incomeRecords,
      incomeTransactions,
      expenses,
      expenseCategories,
      budgets,
      savingsGoals,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          displayName: true,
          currency: true,
          financialProfile: { select: { name: true, currentSavings: true } },
        },
      }),
      this.prisma.income.aggregate({
        where: { userId, receivedAt: { gte: start, lt: endExclusive } },
        _sum: { amountMinor: true },
      }),
      this.prisma.transaction.aggregate({
        where: {
          userId,
          type: 'INCOME',
          occurredAt: { gte: start, lt: endExclusive },
        },
        _sum: { amountMinor: true },
      }),
      this.prisma.transaction.aggregate({
        where: {
          userId,
          type: 'EXPENSE',
          occurredAt: { gte: start, lt: endExclusive },
        },
        _sum: { amountMinor: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['category'],
        where: {
          userId,
          type: 'EXPENSE',
          occurredAt: { gte: start, lt: endExclusive },
        },
        _sum: { amountMinor: true },
      }),
      this.prisma.budget.findMany({
        where: {
          userId,
          isActive: true,
          period: 'MONTHLY',
          startDate: { lt: endExclusive },
          OR: [{ endDate: null }, { endDate: { gte: start } }],
        },
        orderBy: [{ category: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          name: true,
          category: true,
          amountLimitMinor: true,
        },
      }),
      this.prisma.savingsGoal.findMany({
        where: { userId, status: 'ACTIVE' },
        orderBy: [{ targetDate: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          name: true,
          targetAmountMinor: true,
          savedAmountMinor: true,
          targetDate: true,
        },
      }),
    ]);

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const incomeMinor =
      (incomeRecords._sum.amountMinor ?? 0n) +
      (incomeTransactions._sum.amountMinor ?? 0n);
    const expensesMinor = expenses._sum.amountMinor ?? 0n;
    const categoryAmounts = new Map(
      expenseCategories.map(({ category, _sum }) => [
        category,
        _sum.amountMinor ?? 0n,
      ]),
    );
    const budgetItems = budgets.map((budget) => {
      const limitMinor = budget.amountLimitMinor;
      const spentMinor = categoryAmounts.get(budget.category) ?? 0n;
      return {
        id: budget.id,
        name: budget.name,
        category: budget.category,
        limitMinor: limitMinor.toString(),
        spentMinor: spentMinor.toString(),
        progressPercent: percentage(spentMinor, limitMinor),
      };
    });
    const savingsMinor = user.financialProfile?.currentSavings;

    return {
      userName: user.displayName ?? user.financialProfile?.name ?? null,
      currency: user.currency,
      period: {
        start: start.toISOString(),
        endExclusive: endExclusive.toISOString(),
      },
      dataBasis: 'RECORDED_TRANSACTIONS',
      incomeMinor: incomeMinor.toString(),
      expensesMinor: expensesMinor.toString(),
      balanceMinor: (incomeMinor - expensesMinor).toString(),
      savingsAmountMinor:
        savingsMinor === null || savingsMinor === undefined
          ? null
          : majorAmountToMinor(
              savingsMinor.toString(),
              currencyFractionDigits(user.currency),
            ),
      savingsSource:
        savingsMinor === null || savingsMinor === undefined
          ? 'NOT_REPORTED'
          : 'SELF_REPORTED',
      monthlyBudget: {
        limitMinor: budgets
          .reduce((total, budget) => total + budget.amountLimitMinor, 0n)
          .toString(),
        spentMinor: Array.from(
          new Set(budgets.map((budget) => budget.category)),
        )
          .reduce(
            (total, category) => total + (categoryAmounts.get(category) ?? 0n),
            0n,
          )
          .toString(),
        budgets: budgetItems,
      },
      savingsGoals: savingsGoals.map((goal) => ({
        id: goal.id,
        name: goal.name,
        targetAmountMinor: goal.targetAmountMinor.toString(),
        savedAmountMinor: goal.savedAmountMinor.toString(),
        progressPercent: percentage(
          goal.savedAmountMinor,
          goal.targetAmountMinor,
        ),
        targetDate: goal.targetDate?.toISOString() ?? null,
      })),
    };
  }

  async getExpenseBreakdown(
    userId: string,
    asOfDate = new Date(),
  ): Promise<DashboardExpenseCategory[]> {
    const { start, endExclusive } = getUtcMonthRange(asOfDate);
    const expenses = await this.prisma.transaction.groupBy({
      by: ['category'],
      where: {
        userId,
        type: 'EXPENSE',
        occurredAt: { gte: start, lt: endExclusive },
      },
      _sum: { amountMinor: true },
      orderBy: { _sum: { amountMinor: 'desc' } },
    });
    const total = expenses.reduce(
      (sum, category) => sum + (category._sum.amountMinor ?? 0n),
      0n,
    );

    return expenses.map((category) => {
      const amountMinor = category._sum.amountMinor ?? 0n;
      return {
        category: category.category,
        amountMinor: amountMinor.toString(),
        sharePercent: percentage(amountMinor, total),
      };
    });
  }

  async getRecentTransactions(
    userId: string,
  ): Promise<DashboardRecentTransaction[]> {
    const { start, endExclusive } = getUtcMonthRange(new Date());
    const [incomeRecords, transactions] = await Promise.all([
      this.prisma.income.findMany({
        where: { userId, receivedAt: { gte: start, lt: endExclusive } },
        orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
        take: RECENT_TRANSACTION_LIMIT,
        select: {
          id: true,
          source: true,
          description: true,
          amountMinor: true,
          currency: true,
          receivedAt: true,
        },
      }),
      this.prisma.transaction.findMany({
        where: {
          userId,
          type: { in: ['INCOME', 'EXPENSE', 'TRANSFER'] },
          occurredAt: { gte: start, lt: endExclusive },
        },
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        take: RECENT_TRANSACTION_LIMIT,
        select: {
          id: true,
          type: true,
          category: true,
          merchant: true,
          description: true,
          amountMinor: true,
          currency: true,
          occurredAt: true,
        },
      }),
    ]);

    return [
      ...incomeRecords.map((record) => ({
        id: record.id,
        type: 'INCOME' as const,
        source: 'INCOME_RECORD' as const,
        title: record.source,
        subtitle: record.description,
        amountMinor: record.amountMinor.toString(),
        currency: record.currency,
        occurredAt: record.receivedAt.toISOString(),
      })),
      ...transactions.map((record) => ({
        id: record.id,
        type: record.type,
        source: 'TRANSACTION' as const,
        title: record.category,
        subtitle: record.merchant ?? record.description,
        amountMinor: record.amountMinor.toString(),
        currency: record.currency,
        occurredAt: record.occurredAt.toISOString(),
      })),
    ]
      .sort(
        (left, right) =>
          new Date(right.occurredAt).getTime() -
          new Date(left.occurredAt).getTime(),
      )
      .slice(0, RECENT_TRANSACTION_LIMIT);
  }

  async getInsights(userId: string): Promise<DashboardInsight[]> {
    const now = new Date();
    const { start, endExclusive } = getUtcMonthRange(now);
    const subscriptionStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1),
    );
    const [summary, categories, subscriptionRecords] = await Promise.all([
      this.getSummary(userId, now),
      this.getExpenseBreakdown(userId, now),
      this.prisma.transaction.findMany({
        where: {
          userId,
          type: 'EXPENSE',
          category: { equals: 'Subscriptions', mode: 'insensitive' },
          occurredAt: { gte: subscriptionStart, lt: endExclusive },
        },
        select: { merchant: true, occurredAt: true },
      }),
    ]);
    const insights: DashboardInsight[] = [];
    const incomeMinor = BigInt(summary.incomeMinor);
    const expensesMinor = BigInt(summary.expensesMinor);

    if (incomeMinor > 0n || expensesMinor > 0n) {
      if (BigInt(summary.balanceMinor) < 0n) {
        insights.push({
          id: 'recorded-cash-flow',
          title: 'Recorded expenses are higher than income',
          description:
            'This month’s recorded expenses are above the income recorded so far.',
          tone: 'ATTENTION',
          dataBasis: 'RECORDED_TRANSACTIONS',
        });
      } else if (BigInt(summary.balanceMinor) > 0n) {
        insights.push({
          id: 'recorded-cash-flow',
          title: 'Recorded income is higher than expenses',
          description:
            'Your recorded income is higher than recorded expenses this month; this is a tracking estimate, not a live balance.',
          tone: 'POSITIVE',
          dataBasis: 'RECORDED_TRANSACTIONS',
        });
      } else {
        insights.push({
          id: 'recorded-cash-flow',
          title: 'Recorded income and expenses are currently even',
          description:
            'The income and expenses recorded so far this month are equal.',
          tone: 'NEUTRAL',
          dataBasis: 'RECORDED_TRANSACTIONS',
        });
      }
    }

    const topCategory = categories[0];
    if (topCategory) {
      insights.push({
        id: 'top-expense-category',
        title: `${topCategory.category} is your top expense`,
        description: `It accounts for ${topCategory.sharePercent}% of the expenses recorded this month.`,
        tone: 'NEUTRAL',
        dataBasis: 'RECORDED_TRANSACTIONS',
      });
    }

    const exceededCategories = Array.from(
      new Set(
        summary.monthlyBudget.budgets
          .filter(
            (budget) =>
              BigInt(budget.spentMinor) > BigInt(budget.limitMinor),
          )
          .map((budget) => budget.category),
      ),
    );
    if (exceededCategories.length > 0) {
      const visibleCategories = exceededCategories.slice(0, 3);
      const omittedCategoryCount =
        exceededCategories.length - visibleCategories.length;
      const categoryList = `${visibleCategories.join(', ')}${
        omittedCategoryCount > 0
          ? `, and ${omittedCategoryCount} more`
          : ''
      }`;
      insights.push({
        id: 'budget-exceeded',
        title:
          exceededCategories.length === 1
            ? `${exceededCategories[0]} is over its monthly budget`
            : 'Some categories are over their monthly budgets',
        description: `Recorded spending is above active monthly limits for ${categoryList}.`,
        tone: 'ATTENTION',
        dataBasis: 'RECORDED_BUDGETS',
      });
    }

    const budgetLimit = BigInt(summary.monthlyBudget.limitMinor);
    const budgetSpent = BigInt(summary.monthlyBudget.spentMinor);
    if (budgetLimit > 0n) {
      if (budgetSpent < budgetLimit) {
        insights.push({
          id: 'monthly-budget-remaining',
          title: 'There is room left in your monthly budgets',
          description: `${formatMinorAmount(
            (budgetLimit - budgetSpent).toString(),
            summary.currency,
          )} remains across active budgets, based on this month’s recorded expenses.${
            exceededCategories.length > 0
              ? ' This is the combined remainder; some categories are already over their individual limits.'
              : ''
          }`,
          tone: 'POSITIVE',
          dataBasis: 'RECORDED_BUDGETS',
        });
      } else if (budgetSpent > budgetLimit) {
        insights.push({
          id: 'monthly-budget-overrun',
          title: 'Recorded spending is above your combined budgets',
          description: `${formatMinorAmount(
            (budgetSpent - budgetLimit).toString(),
            summary.currency,
          )} above the combined active budget limits, based on this month’s recorded expenses.`,
          tone: 'ATTENTION',
          dataBasis: 'RECORDED_BUDGETS',
        });
      }
    }

    const recurringMerchants = findRecurringSubscriptionMerchants(
      subscriptionRecords,
      start,
      endExclusive,
    );
    for (const merchant of recurringMerchants.slice(0, 2)) {
      insights.push({
        id: `recurring-subscription-${merchant.key}`,
        title: `Recurring charges from ${merchant.name}`,
        description:
          'Recorded subscription charges from this merchant appear in at least two of the last three months.',
        tone: 'NEUTRAL',
        dataBasis: 'RECORDED_TRANSACTIONS',
      });
    }

    const progressingGoal = summary.savingsGoals.find(
      (goal) => BigInt(goal.savedAmountMinor) > 0n,
    );
    if (progressingGoal) {
      insights.push({
        id: `savings-goal-${progressingGoal.id}`,
        title: `You’re making progress on ${progressingGoal.name}`,
        description: `${progressingGoal.progressPercent}% of its target is covered by recorded contributions.`,
        tone: 'POSITIVE',
        dataBasis: 'RECORDED_SAVINGS_GOALS',
      });
    }

    const discretionaryCategory = categories.find((category) =>
      DISCRETIONARY_CATEGORIES.has(category.category.toLowerCase()),
    );
    if (discretionaryCategory) {
      insights.push({
        id: 'discretionary-spending',
        title: 'A possible place to look for flexibility',
        description: `${discretionaryCategory.category} is among your recorded expenses this month. You could review whether any planned spending in this category can wait.`,
        tone: 'NEUTRAL',
        dataBasis: 'RECORDED_TRANSACTIONS',
      });
    }

    return insights;
  }
}

function findRecurringSubscriptionMerchants(
  records: Array<{ merchant: string | null; occurredAt: Date }>,
  currentMonthStart: Date,
  currentMonthEnd: Date,
): Array<{ key: string; name: string }> {
  const merchants = new Map<string, { name: string; months: Set<string> }>();
  for (const record of records) {
    const name = record.merchant?.trim();
    if (!name) {
      continue;
    }
    const key = name.toLowerCase();
    const month = `${record.occurredAt.getUTCFullYear()}-${record.occurredAt
      .getUTCMonth()
      .toString()
      .padStart(2, '0')}`;
    const entry = merchants.get(key) ?? { name, months: new Set<string>() };
    entry.months.add(month);
    merchants.set(key, entry);
  }
  return Array.from(merchants.entries())
    .filter(([, entry]) => entry.months.size >= 2)
    .filter(([key]) =>
      records.some(
        (record) =>
          record.merchant?.trim().toLowerCase() === key &&
          record.occurredAt >= currentMonthStart &&
          record.occurredAt < currentMonthEnd,
      ),
    )
    .map(([key, entry]) => ({ key, name: entry.name }));
}

export function getUtcMonthRange(date: Date): {
  start: Date;
  endExclusive: Date;
} {
  return {
    start: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    endExclusive: new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
    ),
  };
}

function percentage(amount: bigint, denominator: bigint): number {
  if (denominator <= 0n || amount <= 0n) {
    return 0;
  }
  return Number((amount * 10000n) / denominator) / 100;
}

function currencyFractionDigits(currency: string): number {
  return (
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

function majorAmountToMinor(value: string, fractionDigits: number): string {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) {
    throw new Error('Stored savings amount has an invalid decimal format.');
  }
  const whole = BigInt(match[1]);
  const fraction = match[2] ?? '';
  const kept = fraction.slice(0, fractionDigits).padEnd(fractionDigits, '0');
  let minor = whole * 10n ** BigInt(fractionDigits);
  if (kept) {
    minor += BigInt(kept);
  }
  if (fraction.length > fractionDigits && fraction[fractionDigits] >= '5') {
    minor += 1n;
  }
  return minor.toString();
}
