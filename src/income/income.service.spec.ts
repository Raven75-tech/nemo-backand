import { NotFoundException } from '@nestjs/common';
import type { Income } from '../generated/prisma/client.js';
import { IncomeService } from './income.service.js';
import type { PrismaService } from '../database/prisma.service.js';

describe('IncomeService ownership', () => {
  it('stores income in integer minor currency units', async () => {
    const record = {
      id: 'income-id',
      userId: 'current-user',
      source: 'Salary',
      amountMinor: 12345n,
      currency: 'USD',
      frequency: 'MONTHLY',
      receivedAt: new Date('2026-12-01T12:00:00.000Z'),
      description: null,
      createdAt: new Date('2026-12-01T12:00:00.000Z'),
      updatedAt: new Date('2026-12-01T12:00:00.000Z'),
    } as unknown as Income;
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }) },
      income: { create: vi.fn().mockResolvedValue(record) },
    };
    const service = new IncomeService(prisma as unknown as PrismaService);

    const result = await service.createIncome('current-user', {
      amountMinor: '12345',
      source: 'Salary',
      frequency: 'MONTHLY',
      receivedAt: '2026-12-01T12:00:00.000Z',
    });

    expect(prisma.income.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'current-user',
        amountMinor: 12345n,
        currency: 'USD',
      }),
    });
    expect(result.amountMinor).toBe('12345');
  });

  it('does not update an income record owned by another user', async () => {
    const prisma = {
      income: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    const service = new IncomeService(prisma as unknown as PrismaService);

    await expect(
      service.updateIncome('current-user', 'income-id', { source: 'Salary' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.income.findFirst).toHaveBeenCalledWith({
      where: { id: 'income-id', userId: 'current-user' },
    });
    expect(prisma.income.update).not.toHaveBeenCalled();
  });

  it('does not delete an income record owned by another user', async () => {
    const prisma = {
      income: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    const service = new IncomeService(prisma as unknown as PrismaService);

    await expect(
      service.deleteIncome('current-user', 'income-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.income.delete).not.toHaveBeenCalled();
  });
});
