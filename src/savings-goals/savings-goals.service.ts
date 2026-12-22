import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, SavingsGoal } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  AddSavingsContributionDto,
  CreateSavingsGoalDto,
  UpdateSavingsGoalDto,
} from './dto/create-savings-goal.dto.js';
import type {
  SavingsContributionResponse,
  SavingsGoalRecord,
} from './savings-goals.types.js';

const GOAL_SELECT = {
  id: true,
  name: true,
  targetAmountMinor: true,
  savedAmountMinor: true,
  currency: true,
  targetDate: true,
  status: true,
  createdAt: true,
} satisfies Prisma.SavingsGoalSelect;

@Injectable()
export class SavingsGoalsService {
  constructor(private readonly prisma: PrismaService) {}

  async listGoals(userId: string): Promise<SavingsGoalRecord[]> {
    const goals = await this.prisma.savingsGoal.findMany({
      where: { userId, status: { not: 'ARCHIVED' } },
      orderBy: [{ targetDate: 'asc' }, { createdAt: 'desc' }],
      select: GOAL_SELECT,
    });
    return goals.map(serializeGoal);
  }

  async getGoal(userId: string, id: string): Promise<SavingsGoalRecord> {
    const goal = await this.requireOwnedGoal(userId, id);
    return serializeGoal(goal);
  }

  async createGoal(
    userId: string,
    dto: CreateSavingsGoalDto,
  ): Promise<SavingsGoalRecord> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { currency: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }
    const goal = await this.prisma.savingsGoal.create({
      data: {
        userId,
        name: dto.name,
        targetAmountMinor: BigInt(dto.targetAmountMinor),
        savedAmountMinor: 0n,
        currency: user.currency,
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
      },
      select: GOAL_SELECT,
    });
    return serializeGoal(goal);
  }

  async updateGoal(
    userId: string,
    id: string,
    dto: UpdateSavingsGoalDto,
  ): Promise<SavingsGoalRecord> {
    const current = await this.requireOwnedGoal(userId, id);
    const data: Prisma.SavingsGoalUpdateInput = {};
    if (dto.name !== undefined) {
      data.name = dto.name;
    }
    if (dto.targetAmountMinor !== undefined) {
      data.targetAmountMinor = BigInt(dto.targetAmountMinor);
      data.status =
        current.savedAmountMinor >= BigInt(dto.targetAmountMinor)
          ? 'COMPLETED'
          : current.status === 'COMPLETED'
            ? 'ACTIVE'
            : current.status;
    }
    if (dto.targetDate !== undefined) {
      data.targetDate = dto.targetDate ? new Date(dto.targetDate) : null;
    }
    const goal = await this.prisma.savingsGoal.update({
      where: { id, userId },
      data,
      select: GOAL_SELECT,
    });
    return serializeGoal(goal);
  }

  async deleteGoal(userId: string, id: string): Promise<{ deleted: true }> {
    await this.requireOwnedGoal(userId, id);
    await this.prisma.savingsGoal.delete({ where: { id, userId } });
    return { deleted: true };
  }

  async addContribution(
    userId: string,
    id: string,
    dto: AddSavingsContributionDto,
  ): Promise<SavingsContributionResponse> {
    const amount = BigInt(dto.amountMinor);
    if (amount <= 0n) {
      throw new BadRequestException('Contribution must be greater than zero.');
    }
    const current = await this.requireOwnedGoal(userId, id);
    if (
      current.status !== 'ACTIVE' ||
      current.savedAmountMinor >= current.targetAmountMinor
    ) {
      throw new BadRequestException(
        'Contributions can only be added to active savings goals.',
      );
    }
    const updated = await this.prisma.savingsGoal.update({
      where: { id, userId },
      data: { savedAmountMinor: { increment: amount } },
      select: GOAL_SELECT,
    });

    return {
      goal: serializeGoal(updated),
      contributedAmountMinor: amount.toString(),
      milestoneReached: getNewMilestone(
        current.savedAmountMinor,
        updated.savedAmountMinor,
        updated.targetAmountMinor,
      ),
    };
  }

  private async requireOwnedGoal(
    userId: string,
    id: string,
  ): Promise<SavingsGoal> {
    const goal = await this.prisma.savingsGoal.findFirst({
      where: { id, userId },
    });
    if (!goal) {
      throw new NotFoundException('Savings goal not found.');
    }
    return goal;
  }
}

function serializeGoal(
  goal: Pick<
    SavingsGoal,
    | 'id'
    | 'name'
    | 'targetAmountMinor'
    | 'savedAmountMinor'
    | 'currency'
    | 'targetDate'
    | 'status'
    | 'createdAt'
  >,
): SavingsGoalRecord {
  const remaining =
    goal.targetAmountMinor > goal.savedAmountMinor
      ? goal.targetAmountMinor - goal.savedAmountMinor
      : 0n;
  return {
    id: goal.id,
    name: goal.name,
    targetAmountMinor: goal.targetAmountMinor.toString(),
    savedAmountMinor: goal.savedAmountMinor.toString(),
    remainingAmountMinor: remaining.toString(),
    progressPercent: percentage(goal.savedAmountMinor, goal.targetAmountMinor),
    currency: goal.currency,
    targetDate: goal.targetDate?.toISOString() ?? null,
    status:
      goal.status === 'ACTIVE' &&
      goal.savedAmountMinor >= goal.targetAmountMinor
        ? 'COMPLETED'
        : goal.status,
    createdAt: goal.createdAt.toISOString(),
  };
}

function percentage(amount: bigint, denominator: bigint): number {
  if (amount <= 0n || denominator <= 0n) {
    return 0;
  }
  return Math.min(100, Number((amount * 10000n) / denominator) / 100);
}

function getNewMilestone(
  previous: bigint,
  current: bigint,
  target: bigint,
): 25 | 50 | 75 | 100 | null {
  for (const milestone of [100, 75, 50, 25] as const) {
    const threshold = target * BigInt(milestone);
    if (previous * 100n < threshold && current * 100n >= threshold) {
      return milestone;
    }
  }
  return null;
}
