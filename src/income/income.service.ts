import { Injectable, NotFoundException } from '@nestjs/common';
import type { Income, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  CreateIncomeDto,
  UpdateIncomeDto,
} from './dto/create-income.dto.js';
import type { IncomeResponse } from './income.types.js';

@Injectable()
export class IncomeService {
  constructor(private readonly prisma: PrismaService) {}

  async listIncome(userId: string): Promise<IncomeResponse[]> {
    const records = await this.prisma.income.findMany({
      where: { userId },
      orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }],
    });

    return records.map(serializeIncome);
  }

  async createIncome(
    userId: string,
    dto: CreateIncomeDto,
  ): Promise<IncomeResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { currency: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const record = await this.prisma.income.create({
      data: {
        userId,
        source: dto.source,
        amountMinor: BigInt(dto.amountMinor),
        currency: user.currency,
        frequency: dto.frequency,
        receivedAt: new Date(dto.receivedAt),
        description: dto.description?.trim() || null,
      },
    });

    return serializeIncome(record);
  }

  async getIncome(userId: string, id: string): Promise<IncomeResponse> {
    const record = await this.prisma.income.findFirst({
      where: { id, userId },
    });
    if (!record) {
      throw new NotFoundException('Income record not found.');
    }

    return serializeIncome(record);
  }

  async updateIncome(
    userId: string,
    id: string,
    dto: UpdateIncomeDto,
  ): Promise<IncomeResponse> {
    await this.requireOwnedIncome(userId, id);

    const data: Prisma.IncomeUpdateInput = {};
    if (dto.amountMinor !== undefined) {
      data.amountMinor = BigInt(dto.amountMinor);
    }
    if (dto.source !== undefined) {
      data.source = dto.source;
    }
    if (dto.frequency !== undefined) {
      data.frequency = dto.frequency;
    }
    if (dto.receivedAt !== undefined) {
      data.receivedAt = new Date(dto.receivedAt);
    }
    if (dto.description !== undefined) {
      data.description = dto.description?.trim() || null;
    }

    const record = await this.prisma.income.update({
      where: { id, userId },
      data,
    });

    return serializeIncome(record);
  }

  async deleteIncome(userId: string, id: string): Promise<{ deleted: true }> {
    await this.requireOwnedIncome(userId, id);
    await this.prisma.income.delete({ where: { id, userId } });

    return { deleted: true };
  }

  private async requireOwnedIncome(
    userId: string,
    id: string,
  ): Promise<Income> {
    const record = await this.prisma.income.findFirst({
      where: { id, userId },
    });
    if (!record) {
      throw new NotFoundException('Income record not found.');
    }

    return record;
  }
}

function serializeIncome(record: Income): IncomeResponse {
  return {
    ...record,
    amountMinor: record.amountMinor.toString(),
  };
}
