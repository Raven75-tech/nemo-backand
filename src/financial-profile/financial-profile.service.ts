import { BadRequestException, Injectable } from '@nestjs/common';
import type { FinancialProfile, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { UpdateFinancialProfileDto } from './dto/update-financial-profile.dto.js';
import type { FinancialProfileResponse } from './financial-profile.types.js';

const EMPTY_PROFILE: FinancialProfileResponse = {
  name: null,
  ageRange: null,
  employmentStatus: null,
  occupation: null,
  incomeAmount: null,
  incomePeriod: null,
  primaryIncomeSource: null,
  additionalIncomeSources: [],
  payFrequency: null,
  housingExpense: null,
  groceriesExpense: null,
  transportationExpense: null,
  utilitiesExpense: null,
  shoppingExpense: null,
  entertainmentExpense: null,
  subscriptionsExpense: null,
  healthcareExpense: null,
  otherExpenses: null,
  currentSavings: null,
  existingDebt: null,
  monthlyDebtRepayments: null,
  otherCommitments: null,
  financialGoals: [],
  financialChallenges: [],
  onboardingStep: 0,
  onboardingCompleted: false,
};

type CompletionProfile = Partial<
  Pick<
    FinancialProfile,
    | 'name'
    | 'ageRange'
    | 'employmentStatus'
    | 'occupation'
    | 'incomePeriod'
    | 'primaryIncomeSource'
    | 'payFrequency'
  >
> & {
  incomeAmount?: Prisma.Decimal | number | null;
};

@Injectable()
export class FinancialProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string): Promise<FinancialProfileResponse> {
    const profile = await this.prisma.financialProfile.findUnique({
      where: { userId },
    });

    return profile ? serializeProfile(profile) : EMPTY_PROFILE;
  }

  async updateProfile(
    userId: string,
    dto: UpdateFinancialProfileDto,
  ): Promise<FinancialProfileResponse> {
    const { onboardingCompleted, ...profileData } = dto;

    if (onboardingCompleted) {
      const current = await this.prisma.financialProfile.findUnique({
        where: { userId },
      });
      this.validateCompletion({ ...current, ...profileData });
    }

    const updatedAt = onboardingCompleted ? new Date() : undefined;
    const profile = await this.prisma.financialProfile.upsert({
      where: { userId },
      create: {
        userId,
        ...profileData,
        onboardingCompletedAt: updatedAt ?? null,
      },
      update: {
        ...profileData,
        ...(updatedAt ? { onboardingCompletedAt: updatedAt } : {}),
      },
    });

    return serializeProfile(profile);
  }

  private validateCompletion(profile: CompletionProfile): void {
    if (
      !profile.name?.trim() ||
      !profile.ageRange ||
      !profile.employmentStatus
    ) {
      throw new BadRequestException(
        'Name, age range, and employment status are required to complete onboarding.',
      );
    }

    if (
      ['EMPLOYED', 'SELF_EMPLOYED', 'OTHER'].includes(
        profile.employmentStatus,
      ) &&
      !profile.occupation?.trim()
    ) {
      throw new BadRequestException(
        'Occupation is required for your selected employment status.',
      );
    }

    if (profile.incomeAmount == null) {
      throw new BadRequestException(
        'Enter your income or 0 if you do not currently have income.',
      );
    }

    if (
      Number(profile.incomeAmount) > 0 &&
      (!profile.incomePeriod ||
        !profile.primaryIncomeSource?.trim() ||
        !profile.payFrequency)
    ) {
      throw new BadRequestException(
        'Income period, primary source, and pay frequency are required when income is greater than 0.',
      );
    }
  }
}

function serializeProfile(profile: FinancialProfile): FinancialProfileResponse {
  return {
    name: profile.name,
    ageRange: profile.ageRange,
    employmentStatus: profile.employmentStatus,
    occupation: profile.occupation,
    incomeAmount: profile.incomeAmount?.toString() ?? null,
    incomePeriod: profile.incomePeriod,
    primaryIncomeSource: profile.primaryIncomeSource,
    additionalIncomeSources: profile.additionalIncomeSources,
    payFrequency: profile.payFrequency,
    housingExpense: profile.housingExpense?.toString() ?? null,
    groceriesExpense: profile.groceriesExpense?.toString() ?? null,
    transportationExpense: profile.transportationExpense?.toString() ?? null,
    utilitiesExpense: profile.utilitiesExpense?.toString() ?? null,
    shoppingExpense: profile.shoppingExpense?.toString() ?? null,
    entertainmentExpense: profile.entertainmentExpense?.toString() ?? null,
    subscriptionsExpense: profile.subscriptionsExpense?.toString() ?? null,
    healthcareExpense: profile.healthcareExpense?.toString() ?? null,
    otherExpenses: profile.otherExpenses?.toString() ?? null,
    currentSavings: profile.currentSavings?.toString() ?? null,
    existingDebt: profile.existingDebt?.toString() ?? null,
    monthlyDebtRepayments: profile.monthlyDebtRepayments?.toString() ?? null,
    otherCommitments: profile.otherCommitments?.toString() ?? null,
    financialGoals: profile.financialGoals,
    financialChallenges: profile.financialChallenges,
    onboardingStep: profile.onboardingStep,
    onboardingCompleted: profile.onboardingCompletedAt !== null,
  };
}
