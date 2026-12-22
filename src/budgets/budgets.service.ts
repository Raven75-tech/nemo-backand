import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Budget, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  CreateBudgetDto,
  UpdateBudgetDto,
} from './dto/create-budget.dto.js';
import type { BudgetOverview, BudgetRecord } from './budgets.types.js';

const BUDGET_SELECT = {
  id: true,
  name: true,
  category: true,
  amountLimitMinor: true,
  currency: true,
  period: true,
  startDate: true,
  endDate: true,
} satisfies Prisma.BudgetSelect;

@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService) {}

  async listBudgets(userId: string): Promise<BudgetOverview> {
    const { start, endExclusive } = getUtcMonthRange(new Date());
    const [user, records] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { currency: true },
      }),
      this.prisma.budget.findMany({
        where: {
          userId,
          isActive: true,
          period: 'MONTHLY',
          startDate: { lt: endExclusive },
          OR: [{ endDate: null }, { endDate: { gte: start } }],
        },
        orderBy: [{ category: 'asc' }, { createdAt: 'desc' }],
        select: BUDGET_SELECT,
      }),
    ]);
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const categoryNames = [
      ...new Set(records.map((record) => record.category)),
    ];
    const categoryTotals = categoryNames.length
      ? await this.prisma.transaction.groupBy({
          by: ['category'],
          where: {
            userId,
            type: 'EXPENSE',
            category: { in: categoryNames },
            occurredAt: { gte: start, lt: endExclusive },
          },
          _sum: { amountMinor: true },
        })
      : [];
    const spentByCategory = new Map(
      categoryTotals.map(({ category, _sum }) => [
        category,
        _sum.amountMinor ?? 0n,
      ]),
    );
    const budgets = records.map((record) =>
      serializeBudget(record, spentByCategory.get(record.category) ?? 0n),
    );
    const totalLimit = records.reduce(
      (total, record) => total + record.amountLimitMinor,
      0n,
    );
    const totalSpent = categoryNames.reduce(
      (total, category) => total + (spentByCategory.get(category) ?? 0n),
      0n,
    );

    return {
      currency: user.currency,
      period: {
        start: start.toISOString(),
        endExclusive: endExclusive.toISOString(),
      },
      totalLimitMinor: totalLimit.toString(),
      totalSpentMinor: totalSpent.toString(),
      totalRemainingMinor: positiveDifference(
        totalLimit,
        totalSpent,
      ).toString(),
      totalOverspentMinor: positiveDifference(
        totalSpent,
        totalLimit,
      ).toString(),
      spendingPercent: percentage(totalSpent, totalLimit),
      budgets,
    };
  }

  async getBudget(userId: string, id: string): Promise<BudgetRecord> {
    const record = await this.prisma.budget.findFirst({
      where: { id, userId, period: 'MONTHLY' },
      select: BUDGET_SELECT,
    });
    if (!record) {
      throw new NotFoundException('Budget not found.');
    }
    const { start, endExclusive } = getUtcMonthRange(new Date());
    const expenses = await this.prisma.transaction.aggregate({
      where: {
        userId,
        type: 'EXPENSE',
        category: record.category,
        occurredAt: { gte: start, lt: endExclusive },
      },
      _sum: { amountMinor: true },
    });
    return serializeBudget(record, expenses._sum.amountMinor ?? 0n);
  }

  async createBudget(
    userId: string,
    dto: CreateBudgetDto,
  ): Promise<BudgetRecord> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { currency: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const startDate = dto.startDate
      ? parseDate(dto.startDate)
      : getUtcMonthRange(new Date()).start;
    const endDate = dto.endDate ? parseDate(dto.endDate, true) : null;
    validateDateRange(startDate, endDate);
    await this.assertNoOverlappingCategoryBudget(
      userId,
      dto.category,
      startDate,
      endDate,
    );

    const record = await this.prisma.budget.create({
      data: {
        userId,
        name: dto.name,
        category: dto.category,
        amountLimitMinor: BigInt(dto.amountLimitMinor),
        currency: user.currency,
        period: 'MONTHLY',
        startDate,
        endDate,
      },
      select: BUDGET_SELECT,
    });
    return this.getBudget(userId, record.id);
  }

  async updateBudget(
    userId: string,
    id: string,
    dto: UpdateBudgetDto,
  ): Promise<BudgetRecord> {
    const current = await this.requireOwnedBudget(userId, id);
    const startDate =
      dto.startDate === undefined
        ? current.startDate
        : parseDate(dto.startDate);
    const endDate =
      dto.endDate === undefined
        ? current.endDate
        : dto.endDate === null
          ? null
          : parseDate(dto.endDate, true);
    validateDateRange(startDate, endDate);
    const category = dto.category ?? current.category;
    if (
      dto.category !== undefined ||
      dto.startDate !== undefined ||
      dto.endDate !== undefined
    ) {
      await this.assertNoOverlappingCategoryBudget(
        userId,
        category,
        startDate,
        endDate,
        id,
      );
    }

    const data: Prisma.BudgetUpdateInput = {};
    if (dto.name !== undefined) {
      data.name = dto.name;
    }
    if (dto.category !== undefined) {
      data.category = dto.category;
    }
    if (dto.amountLimitMinor !== undefined) {
      data.amountLimitMinor = BigInt(dto.amountLimitMinor);
    }
    if (dto.startDate !== undefined) {
      data.startDate = startDate;
    }
    if (dto.endDate !== undefined) {
      data.endDate = endDate;
    }

    await this.prisma.budget.update({ where: { id, userId }, data });
    return this.getBudget(userId, id);
  }

  async deleteBudget(userId: string, id: string): Promise<{ deleted: true }> {
    await this.requireOwnedBudget(userId, id);
    await this.prisma.budget.delete({ where: { id, userId } });
    return { deleted: true };
  }

  private async requireOwnedBudget(
    userId: string,
    id: string,
  ): Promise<Budget> {
    const record = await this.prisma.budget.findFirst({
      where: { id, userId, period: 'MONTHLY' },
    });
    if (!record) {
      throw new NotFoundException('Budget not found.');
    }
    return record;
  }

  private async assertNoOverlappingCategoryBudget(
    userId: string,
    category: string,
    startDate: Date,
    endDate: Date | null,
    excludeId?: string,
  ): Promise<void> {
    const where: Prisma.BudgetWhereInput = {
      userId,
      category,
      isActive: true,
      period: 'MONTHLY',
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(endDate ? { startDate: { lte: endDate } } : {}),
      OR: [{ endDate: null }, { endDate: { gte: startDate } }],
    };
    const overlappingBudget = await this.prisma.budget.findFirst({
      where,
      select: { id: true },
    });
    if (overlappingBudget) {
      throw new ConflictException(
        'An active monthly budget already exists for this category during that date range.',
      );
    }
  }
}

function serializeBudget(
  record: Pick<
    Budget,
    | 'id'
    | 'name'
    | 'category'
    | 'amountLimitMinor'
    | 'currency'
    | 'period'
    | 'startDate'
    | 'endDate'
  >,
  spentMinor: bigint,
): BudgetRecord {
  const remainingMinor = positiveDifference(
    record.amountLimitMinor,
    spentMinor,
  );
  const overspentMinor = positiveDifference(
    spentMinor,
    record.amountLimitMinor,
  );
  const progressPercent = percentage(spentMinor, record.amountLimitMinor);
  return {
    id: record.id,
    name: record.name,
    category: record.category,
    amountLimitMinor: record.amountLimitMinor.toString(),
    spentMinor: spentMinor.toString(),
    remainingMinor: remainingMinor.toString(),
    overspentMinor: overspentMinor.toString(),
    progressPercent,
    warning:
      progressPercent > 100
        ? 'EXCEEDED'
        : progressPercent >= 80
          ? 'NEAR_LIMIT'
          : 'ON_TRACK',
    currency: record.currency,
    period: 'MONTHLY',
    startDate: record.startDate.toISOString(),
    endDate: record.endDate?.toISOString() ?? null,
  };
}

function positiveDifference(left: bigint, right: bigint): bigint {
  return left > right ? left - right : 0n;
}

function getUtcMonthRange(date: Date): { start: Date; endExclusive: Date } {
  return {
    start: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    endExclusive: new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
    ),
  };
}

function parseDate(value: string, inclusiveEnd = false): Date {
  const date = new Date(value);
  if (inclusiveEnd && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setUTCHours(23, 59, 59, 999);
  }
  return date;
}

function validateDateRange(startDate: Date, endDate: Date | null): void {
  if (endDate && endDate < startDate) {
    throw new BadRequestException(
      'The budget end date must be on or after its start date.',
    );
  }
}

function percentage(amount: bigint, denominator: bigint): number {
  if (amount <= 0n || denominator <= 0n) {
    return 0;
  }
  return Number((amount * 10000n) / denominator) / 100;
}
