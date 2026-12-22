import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BankStatementStatus } from '../../src/generated/prisma/enums.js';
import type { PrismaService } from '../../src/database/prisma.service.js';
import type { NotificationsService } from '../../src/notifications/notifications.service.js';
import { BankStatementsService } from '../../src/bank-statements/bank-statements.service.js';

const userId = 'c0a80101-0000-4000-8000-000000000001';
const statementId = 'c0a80101-0000-4000-8000-000000000002';
const rowId = 'c0a80101-0000-4000-8000-000000000003';

function createNotificationsService(): NotificationsService {
  return {
    captureSpendingLimitState: vi.fn().mockResolvedValue(null),
    sendNewSpendingLimitAlerts: vi.fn().mockResolvedValue(undefined),
  } as unknown as NotificationsService;
}

function statement(status: BankStatementStatus) {
  const now = new Date('2026-12-01T00:00:00.000Z');
  return {
    id: statementId,
    userId,
    fileName: 'statement.pdf',
    storageKey: `${statementId}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 8n,
    status,
    periodStart: null,
    periodEnd: null,
    processedAt: null,
    failureReason: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('BankStatementsService', () => {
  it('rejects fake PDFs before private storage', async () => {
    const storage = { store: vi.fn() };
    const buffer = Buffer.from('not a PDF');
    const service = new BankStatementsService(
      {} as never,
      storage as never,
      {} as never,
      {} as never,
      createNotificationsService(),
    );

    await expect(
      service.upload(userId, {
        originalname: 'statement.pdf',
        mimetype: 'application/pdf',
        size: buffer.byteLength,
        buffer,
      } as Express.Multer.File),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.store).not.toHaveBeenCalled();
  });

  it('stores extracted rows for review without creating actual transactions', async () => {
    const record = statement(BankStatementStatus.REVIEW_REQUIRED);
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }) },
      bankStatement: {
        create: vi.fn().mockResolvedValue({
          ...record,
          status: BankStatementStatus.UPLOADED,
        }),
        update: vi
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ ...record, ...data }),
          ),
        findFirst: vi.fn().mockResolvedValue({
          ...record,
          _count: { transactions: 1 },
        }),
      },
      bankStatementTransaction: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      transaction: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
      },
    };
    const storage = { store: vi.fn().mockResolvedValue(record.storageKey) };
    const extractor = {
      extractText: vi
        .fn()
        .mockResolvedValue('2026-12-01 Grocery purchase 12.34'),
    };
    const service = new BankStatementsService(
      prisma as unknown as PrismaService,
      storage as never,
      extractor as never,
      { extractText: vi.fn() } as never,
      createNotificationsService(),
    );

    const result = await service.upload(userId, {
      originalname: 'statement.pdf',
      mimetype: 'application/pdf',
      size: 8,
      buffer: Buffer.from('%PDF-1.4'),
    } as Express.Multer.File);

    expect(result.status).toBe(BankStatementStatus.REVIEW_REQUIRED);
    expect(prisma.bankStatementTransaction.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          bankStatementId: statementId,
          amountMinor: 1234n,
          type: 'EXPENSE',
        }),
      ],
    });
    expect(prisma.transaction.create).not.toHaveBeenCalled();
  });

  it('flags statement income matching an existing income record as a possible duplicate', async () => {
    const record = statement(BankStatementStatus.REVIEW_REQUIRED);
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }) },
      income: {
        findMany: vi.fn().mockResolvedValue([
          {
            receivedAt: new Date('2026-12-01T00:00:00.000Z'),
            amountMinor: 1234n,
          },
        ]),
      },
      bankStatement: {
        create: vi.fn().mockResolvedValue({
          ...record,
          status: BankStatementStatus.UPLOADED,
        }),
        update: vi
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ ...record, ...data }),
          ),
        findFirst: vi.fn().mockResolvedValue({
          ...record,
          _count: { transactions: 1 },
        }),
      },
      bankStatementTransaction: {
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      transaction: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
      },
    };
    const service = new BankStatementsService(
      prisma as unknown as PrismaService,
      { store: vi.fn().mockResolvedValue(record.storageKey) } as never,
      {
        extractText: vi
          .fn()
          .mockResolvedValue('2026-12-01 payroll deposit 12.34'),
      } as never,
      {} as never,
      createNotificationsService(),
    );

    await service.upload(userId, {
      originalname: 'statement.pdf',
      mimetype: 'application/pdf',
      size: 8,
      buffer: Buffer.from('%PDF-1.4'),
    } as Express.Multer.File);

    expect(prisma.bankStatementTransaction.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          type: 'INCOME',
          amountMinor: 1234n,
          isDuplicate: true,
        }),
      ],
    });
    expect(prisma.income.findMany).toHaveBeenCalled();
  });

  it('does not expose extracted rows from another user’s statement', async () => {
    const prisma = {
      bankStatement: { findFirst: vi.fn().mockResolvedValue(null) },
      bankStatementTransaction: { findMany: vi.fn() },
    };
    const service = new BankStatementsService(
      prisma as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
      createNotificationsService(),
    );

    await expect(
      service.getTransactions(userId, statementId),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.bankStatement.findFirst).toHaveBeenCalledWith({
      where: { id: statementId, userId },
    });
    expect(prisma.bankStatementTransaction.findMany).not.toHaveBeenCalled();
  });

  it('reports scanned PDFs honestly when OCR is not configured', async () => {
    const record = statement(BankStatementStatus.FAILED);
    let savedStatement = record;
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }) },
      bankStatement: {
        create: vi.fn().mockResolvedValue({
          ...record,
          status: BankStatementStatus.UPLOADED,
        }),
        update: vi.fn().mockImplementation(({ data }) => {
          savedStatement = { ...savedStatement, ...data };
          return Promise.resolve(savedStatement);
        }),
        findFirst: vi.fn().mockImplementation(() =>
          Promise.resolve({
            ...savedStatement,
            _count: { transactions: 0 },
          }),
        ),
      },
      bankStatementTransaction: { createMany: vi.fn() },
    };
    const storage = { store: vi.fn().mockResolvedValue(record.storageKey) };
    const ocrMessage =
      'This PDF appears to be scanned and has no selectable text. OCR is not configured.';
    const service = new BankStatementsService(
      prisma as unknown as PrismaService,
      storage as never,
      { extractText: vi.fn().mockResolvedValue(' ') } as never,
      {
        extractText: vi
          .fn()
          .mockRejectedValue(new ServiceUnavailableException(ocrMessage)),
      } as never,
      createNotificationsService(),
    );

    const result = await service.upload(userId, {
      originalname: 'statement.pdf',
      mimetype: 'application/pdf',
      size: 8,
      buffer: Buffer.from('%PDF-1.4'),
    } as Express.Multer.File);

    expect(result).toMatchObject({
      status: BankStatementStatus.FAILED,
      failureReason: ocrMessage,
    });
    expect(prisma.bankStatementTransaction.createMany).not.toHaveBeenCalled();
  });

  it('creates user-owned transactions only during explicit confirmation', async () => {
    const reviewStatement = statement(BankStatementStatus.REVIEW_REQUIRED);
    const completedStatement = statement(BankStatementStatus.COMPLETED);
    const importedRow = {
      id: rowId,
      bankStatementId: statementId,
      transactionId: null,
      occurredAt: new Date('2026-12-01T00:00:00.000Z'),
      description: 'Grocery purchase',
      amountMinor: 1234n,
      type: 'EXPENSE',
      category: 'Groceries',
      balanceMinor: null,
      isDuplicate: false,
      isExcluded: false,
      validationErrors: [],
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    };
    const transaction = {
      bankStatement: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue(completedStatement),
      },
      bankStatementTransaction: {
        findMany: vi.fn().mockResolvedValue([importedRow]),
        update: vi.fn().mockResolvedValue({}),
      },
      transaction: {
        create: vi.fn().mockResolvedValue({ id: 'created-transaction-id' }),
      },
    };
    const prisma = {
      bankStatement: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(reviewStatement)
          .mockResolvedValueOnce({
            ...completedStatement,
            _count: { transactions: 1 },
          }),
      },
      user: { findUnique: vi.fn().mockResolvedValue({ currency: 'USD' }) },
      $transaction: vi.fn(
        (callback: (client: typeof transaction) => Promise<number>) =>
          callback(transaction),
      ),
    };
    const service = new BankStatementsService(
      prisma as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
      createNotificationsService(),
    );

    const result = await service.confirm(userId, statementId);

    expect(transaction.bankStatementTransaction.findMany).toHaveBeenCalledWith({
      where: { bankStatementId: statementId, isExcluded: false },
    });
    expect(transaction.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId,
        amountMinor: 1234n,
        currency: 'USD',
        type: 'EXPENSE',
      }),
    });
    expect(result).toMatchObject({
      statement: { status: BankStatementStatus.COMPLETED },
      importedCount: 1,
    });
  });
});
