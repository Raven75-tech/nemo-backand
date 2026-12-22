import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, Transaction } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  CreateTransactionDto,
  UpdateTransactionDto,
} from './dto/create-transaction.dto.js';
import type { ListTransactionsDto } from './dto/list-transactions.dto.js';
import type { TransactionResponse } from './transactions.types.js';

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async listTransactions(
    userId: string,
    filters: ListTransactionsDto,
  ): Promise<TransactionResponse[]> {
    const where: Prisma.TransactionWhereInput = { userId };
    if (filters.type) {
      where.type = filters.type;
    }
    if (filters.category) {
      where.category = filters.category;
    }
    if (filters.from || filters.to) {
      const start = filters.from ? new Date(filters.from) : undefined;
      const end = filters.to ? inclusiveEndDate(filters.to) : undefined;
      if (start && end && start > end) {
        throw new BadRequestException(
          'The start date must be on or before the end date.',
        );
      }
      where.occurredAt = {
        ...(start ? { gte: start } : {}),
        ...(end ? { lte: end } : {}),
      };
    }

    const records = await this.prisma.transaction.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
    });

    return records.map(serializeTransaction);
  }

  async createTransaction(
    userId: string,
    dto: CreateTransactionDto,
  ): Promise<TransactionResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { currency: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }
    const previousSpendingState =
      dto.type === 'EXPENSE'
        ? await this.notificationsService.captureSpendingLimitState(userId)
        : null;

    const record = await this.prisma.transaction.create({
      data: {
        userId,
        type: dto.type,
        amountMinor: BigInt(dto.amountMinor),
        currency: user.currency,
        category: dto.category,
        merchant: dto.merchant?.trim() || null,
        description: dto.description?.trim() || null,
        occurredAt: new Date(dto.occurredAt),
      },
    });

    await this.notificationsService.sendNewSpendingLimitAlerts(
      userId,
      previousSpendingState,
    );
    return serializeTransaction(record);
  }

  async getTransaction(
    userId: string,
    id: string,
  ): Promise<TransactionResponse> {
    const record = await this.prisma.transaction.findFirst({
      where: { id, userId },
    });
    if (!record) {
      throw new NotFoundException('Transaction not found.');
    }

    return serializeTransaction(record);
  }

  async updateTransaction(
    userId: string,
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<TransactionResponse> {
    const current = await this.requireOwnedTransaction(userId, id);
    const nextType = dto.type ?? current.type;
    const previousSpendingState =
      current.type === 'EXPENSE' || nextType === 'EXPENSE'
        ? await this.notificationsService.captureSpendingLimitState(userId)
        : null;

    const data: Prisma.TransactionUpdateInput = {};
    if (dto.type !== undefined) {
      data.type = dto.type;
    }
    if (dto.amountMinor !== undefined) {
      data.amountMinor = BigInt(dto.amountMinor);
    }
    if (dto.category !== undefined) {
      data.category = dto.category;
    }
    if (dto.merchant !== undefined) {
      data.merchant = dto.merchant?.trim() || null;
    }
    if (dto.description !== undefined) {
      data.description = dto.description?.trim() || null;
    }
    if (dto.occurredAt !== undefined) {
      data.occurredAt = new Date(dto.occurredAt);
    }

    const record = await this.prisma.transaction.update({
      where: { id, userId },
      data,
    });

    await this.notificationsService.sendNewSpendingLimitAlerts(
      userId,
      previousSpendingState,
    );
    return serializeTransaction(record);
  }

  async deleteTransaction(
    userId: string,
    id: string,
  ): Promise<{ deleted: true }> {
    await this.requireOwnedTransaction(userId, id);
    await this.prisma.transaction.delete({ where: { id, userId } });

    return { deleted: true };
  }

  private async requireOwnedTransaction(
    userId: string,
    id: string,
  ): Promise<Transaction> {
    const record = await this.prisma.transaction.findFirst({
      where: { id, userId },
    });
    if (!record) {
      throw new NotFoundException('Transaction not found.');
    }

    return record;
  }
}

function inclusiveEndDate(value: string): Date {
  const date = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setUTCHours(23, 59, 59, 999);
  }
  return date;
}

function serializeTransaction(record: Transaction): TransactionResponse {
  return {
    ...record,
    amountMinor: record.amountMinor.toString(),
  };
}
