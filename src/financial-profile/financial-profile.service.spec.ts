import { BadRequestException } from '@nestjs/common';
import { FinancialProfileService } from './financial-profile.service.js';
import type { PrismaService } from '../database/prisma.service.js';

describe('FinancialProfileService', () => {
  it('returns an empty profile without inventing financial values', async () => {
    const prisma = {
      financialProfile: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
    };
    const service = new FinancialProfileService(
      prisma as unknown as PrismaService,
    );

    const profile = await service.getProfile('user-id');

    expect(prisma.financialProfile.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-id' },
    });
    expect(profile.incomeAmount).toBeNull();
    expect(profile.housingExpense).toBeNull();
    expect(profile.onboardingStep).toBe(0);
    expect(profile.onboardingCompleted).toBe(false);
  });

  it('rejects onboarding completion when required answers are missing', async () => {
    const prisma = {
      financialProfile: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
    };
    const service = new FinancialProfileService(
      prisma as unknown as PrismaService,
    );

    await expect(
      service.updateProfile('user-id', { onboardingCompleted: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.financialProfile.upsert).not.toHaveBeenCalled();
  });
});
