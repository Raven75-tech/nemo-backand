import { NotFoundException } from '@nestjs/common';
import type { Transaction } from '../generated/prisma/client.js';
import { TransactionsService } from './transactions.service.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';

function createNotificationsService(): NotificationsService {
  return {
    captureSpendingLimitState: vi.fn().mockResolvedValue(null),
    sendNewSpendingLimitAlerts: vi.fn().mockResolvedValue(undefined),
  } as unknown as NotificationsService;
}

describe('TransactionsService ownership', () => {
  it('scopes transaction lists by type, category, and inclusive date range', async () => {
    const prisma = {
      transaction: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const service = new TransactionsService(
      prisma as unknown as PrismaService,
      createNotificationsService(),
    );

    await service.listTransactions('current-user', {
      type: 'EXPENSE',
      category: 'Groceries',
      from: '2026-05-01',
      to: '2026-05-31',
    });

    expect(prisma.transaction.findMany).toHaveBeenCalledWith({
      where: {
        userId: 'current-user',
        type: 'EXPENSE',
        category: 'Groceries',
        occurredAt: {
          gte: new Date('2026-05-01'),
          lte: new Date('2026-05-31T23:59:59.999Z'),
        },
      },
      orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
    });
  });

  it('stores expenses in integer minor currency units', async () => {
    const record = {
      id: 'transaction-id',
      userId: 'current-user',
      type: 'EXPENSE',
      amountMinor: 299n,
      currency: 'USD',
      category: 'Groceries',
      merchant: null,
      description: null,
      occurredAt: new Date('2026-12-01T12:00:00.000Z'),
      createdAt: new Date('2026-12-01T12:00:00.000Z'),
      updatedAt: new Date('2026-12-01T12:00:00.000Z'),
    } as unknown as Transaction;
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }) },
      transaction: { create: vi.fn().mockResolvedValue(record) },
    };
    const notificationsService = createNotificationsService();
    const service = new TransactionsService(
      prisma as unknown as PrismaService,
      notificationsService,
    );

    const result = await service.createTransaction('current-user', {
      type: 'EXPENSE',
      amountMinor: '299',
      category: 'Groceries',
      occurredAt: '2026-12-01T12:00:00.000Z',
    });

    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'current-user',
        amountMinor: 299n,
        currency: 'USD',
      }),
    });
    expect(result.amountMinor).toBe('299');
  });

  it('does not update a transaction owned by another user', async () => {
    const prisma = {
      transaction: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    const service = new TransactionsService(
      prisma as unknown as PrismaService,
      createNotificationsService(),
    );

    await expect(
      service.updateTransaction('current-user', 'transaction-id', {
        category: 'Food',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.transaction.findFirst).toHaveBeenCalledWith({
      where: { id: 'transaction-id', userId: 'current-user' },
    });
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });

  it('does not delete a transaction owned by another user', async () => {
    const prisma = {
      transaction: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    const service = new TransactionsService(
      prisma as unknown as PrismaService,
      createNotificationsService(),
    );

    await expect(
      service.deleteTransaction('current-user', 'transaction-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.transaction.delete).not.toHaveBeenCalled();
  });
});
