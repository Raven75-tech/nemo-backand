import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { SavingsGoal } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import { SavingsGoalsService } from './savings-goals.service.js';

describe('SavingsGoalsService', () => {
  it('stores a goal in the user’s currency with zero recorded savings', async () => {
    const createdAt = new Date('2026-12-01T00:00:00.000Z');
    const goal = {
      id: 'goal-id',
      name: 'Emergency fund',
      targetAmountMinor: 100000n,
      savedAmountMinor: 0n,
      currency: 'USD',
      targetDate: null,
      status: 'ACTIVE',
      createdAt,
    } as unknown as SavingsGoal;
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }),
      },
      savingsGoal: {
        create: vi.fn().mockResolvedValue(goal),
      },
    };
    const service = new SavingsGoalsService(prisma as unknown as PrismaService);

    const result = await service.createGoal('current-user', {
      name: 'Emergency fund',
      targetAmountMinor: '100000',
    });

    expect(prisma.savingsGoal.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'current-user',
        targetAmountMinor: 100000n,
        savedAmountMinor: 0n,
        currency: 'USD',
      }),
      select: expect.any(Object),
    });
    expect(result.remainingAmountMinor).toBe('100000');
    expect(result.progressPercent).toBe(0);
  });

  it('rejects negative contributions before updating a goal', async () => {
    const prisma = { savingsGoal: { update: vi.fn() } };
    const service = new SavingsGoalsService(prisma as unknown as PrismaService);

    await expect(
      service.addContribution('current-user', 'goal-id', {
        amountMinor: '-100',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.savingsGoal.update).not.toHaveBeenCalled();
  });

  it('reports the milestone reached after an atomic contribution', async () => {
    const currentGoal = {
      id: 'goal-id',
      userId: 'current-user',
      name: 'Emergency fund',
      targetAmountMinor: 1000n,
      savedAmountMinor: 750n,
      currency: 'USD',
      targetDate: null,
      status: 'ACTIVE',
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    } as SavingsGoal;
    const updatedGoal = {
      ...currentGoal,
      savedAmountMinor: 1000n,
    };
    const prisma = {
      savingsGoal: {
        findFirst: vi.fn().mockResolvedValue(currentGoal),
        update: vi.fn().mockResolvedValue(updatedGoal),
      },
    };
    const service = new SavingsGoalsService(prisma as unknown as PrismaService);

    const result = await service.addContribution('current-user', 'goal-id', {
      amountMinor: '250',
    });

    expect(prisma.savingsGoal.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'goal-id', userId: 'current-user' },
        data: { savedAmountMinor: { increment: 250n } },
      }),
    );
    expect(result.milestoneReached).toBe(100);
    expect(result.goal.remainingAmountMinor).toBe('0');
    expect(result.goal.progressPercent).toBe(100);
    expect(result.goal.status).toBe('COMPLETED');
  });

  it('does not update a goal owned by another user', async () => {
    const prisma = {
      savingsGoal: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
      },
    };
    const service = new SavingsGoalsService(prisma as unknown as PrismaService);

    await expect(
      service.updateGoal('current-user', 'goal-id', { name: 'Updated' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.savingsGoal.update).not.toHaveBeenCalled();
  });

  it('does not delete a goal owned by another user', async () => {
    const prisma = {
      savingsGoal: {
        findFirst: vi.fn().mockResolvedValue(null),
        delete: vi.fn(),
      },
    };
    const service = new SavingsGoalsService(prisma as unknown as PrismaService);

    await expect(
      service.deleteGoal('current-user', 'goal-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.savingsGoal.delete).not.toHaveBeenCalled();
  });
});
