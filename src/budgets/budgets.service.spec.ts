import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service.js';
import { BudgetsService } from './budgets.service.js';

describe('BudgetsService', () => {
  it('calculates monthly totals from recorded expenses only', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));
    try {
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }),
        },
        budget: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'budget-1',
              name: 'Food',
              category: 'Groceries',
              amountLimitMinor: 10000n,
              currency: 'USD',
              period: 'MONTHLY',
              startDate: new Date('2026-12-01T00:00:00.000Z'),
              endDate: null,
            },
            {
              id: 'budget-2',
              name: 'Travel',
              category: 'Transport',
              amountLimitMinor: 5000n,
              currency: 'USD',
              period: 'MONTHLY',
              startDate: new Date('2026-12-01T00:00:00.000Z'),
              endDate: null,
            },
            {
              id: 'budget-3',
              name: 'Entertainment',
              category: 'Entertainment',
              amountLimitMinor: 10000n,
              currency: 'USD',
              period: 'MONTHLY',
              startDate: new Date('2026-12-01T00:00:00.000Z'),
              endDate: null,
            },
          ]),
        },
        transaction: {
          groupBy: vi.fn().mockResolvedValue([
            { category: 'Groceries', _sum: { amountMinor: 12000n } },
            { category: 'Transport', _sum: { amountMinor: 3000n } },
            { category: 'Entertainment', _sum: { amountMinor: 8000n } },
          ]),
        },
      };
      const service = new BudgetsService(prisma as unknown as PrismaService);

      const result = await service.listBudgets('current-user');

      expect(result).toMatchObject({
        currency: 'USD',
        totalLimitMinor: '25000',
        totalSpentMinor: '23000',
        totalRemainingMinor: '2000',
        totalOverspentMinor: '0',
        spendingPercent: 92,
        budgets: [
          {
            id: 'budget-1',
            spentMinor: '12000',
            remainingMinor: '0',
            overspentMinor: '2000',
            progressPercent: 120,
            warning: 'EXCEEDED',
          },
          {
            id: 'budget-2',
            spentMinor: '3000',
            remainingMinor: '2000',
            overspentMinor: '0',
            warning: 'ON_TRACK',
          },
          {
            id: 'budget-3',
            spentMinor: '8000',
            remainingMinor: '2000',
            warning: 'NEAR_LIMIT',
          },
        ],
      });
      expect(prisma.transaction.groupBy).toHaveBeenCalledWith({
        by: ['category'],
        where: {
          userId: 'current-user',
          type: 'EXPENSE',
          category: { in: ['Groceries', 'Transport', 'Entertainment'] },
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

  it('does not update another user’s budget', async () => {
    const prisma = {
      budget: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
      },
    };
    const service = new BudgetsService(prisma as unknown as PrismaService);

    await expect(
      service.updateBudget('current-user', 'budget-id', { name: 'Updated' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.budget.update).not.toHaveBeenCalled();
  });

  it('rejects a second active budget for an overlapping category period', async () => {
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }),
      },
      budget: {
        findFirst: vi.fn().mockResolvedValue({ id: 'existing-budget' }),
        create: vi.fn(),
      },
    };
    const service = new BudgetsService(prisma as unknown as PrismaService);

    await expect(
      service.createBudget('current-user', {
        name: 'Another groceries budget',
        category: 'Groceries',
        amountLimitMinor: '10000',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.budget.create).not.toHaveBeenCalled();
  });

  it('rejects changing a budget into an overlapping category period', async () => {
    const currentBudget = {
      id: 'budget-id',
      userId: 'current-user',
      category: 'Groceries',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: null,
    };
    const prisma = {
      budget: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(currentBudget)
          .mockResolvedValueOnce({ id: 'existing-budget' }),
        update: vi.fn(),
      },
    };
    const service = new BudgetsService(prisma as unknown as PrismaService);

    await expect(
      service.updateBudget('current-user', 'budget-id', {
        category: 'Transportation',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.budget.update).not.toHaveBeenCalled();
  });

  it('does not delete another user’s budget', async () => {
    const prisma = {
      budget: {
        findFirst: vi.fn().mockResolvedValue(null),
        delete: vi.fn(),
      },
    };
    const service = new BudgetsService(prisma as unknown as PrismaService);

    await expect(
      service.deleteBudget('current-user', 'budget-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.budget.delete).not.toHaveBeenCalled();
  });
});
