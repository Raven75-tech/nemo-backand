import { UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../database/prisma.service.js';
import { AuthService } from './auth.service.js';

const userId = 'c0a80101-0000-4000-8000-000000000001';
const user = {
  id: userId,
  email: 'nemo@example.com',
  displayName: 'Nemo User',
  currency: 'USD',
  financialProfile: { onboardingCompletedAt: null },
};

describe('AuthService', () => {
  it('returns account information without selecting password hashes', async () => {
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue(user) },
    };
    const service = new AuthService(
      prisma as unknown as PrismaService,
      {} as JwtService,
    );

    await expect(service.getCurrentUser(userId)).resolves.toEqual({
      id: userId,
      email: 'nemo@example.com',
      displayName: 'Nemo User',
      currency: 'USD',
      onboardingCompleted: false,
    });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        currency: true,
        financialProfile: {
          select: { onboardingCompletedAt: true },
        },
      },
    });
  });

  it('updates the account and existing financial-profile name transactionally', async () => {
    const transaction = {
      user: {
        update: vi.fn().mockResolvedValue(user),
        findUnique: vi.fn().mockResolvedValue(user),
      },
      financialProfile: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: vi.fn(
        (callback: (client: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    };
    const service = new AuthService(
      prisma as unknown as PrismaService,
      {} as JwtService,
    );

    await expect(
      service.updateCurrentUser(userId, { displayName: '  Updated Name  ' }),
    ).resolves.toMatchObject({ displayName: 'Nemo User' });
    expect(transaction.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: userId },
        data: { displayName: 'Updated Name' },
      }),
    );
    expect(transaction.financialProfile.updateMany).toHaveBeenCalledWith({
      where: { userId },
      data: { name: 'Updated Name' },
    });
  });

  it('rejects an account that no longer exists', async () => {
    const transaction = {
      user: {
        update: vi.fn().mockResolvedValue(undefined),
        findUnique: vi.fn().mockResolvedValue(null),
      },
      financialProfile: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const prisma = {
      $transaction: vi.fn(
        (callback: (client: typeof transaction) => Promise<unknown>) =>
          callback(transaction),
      ),
    };
    const service = new AuthService(
      prisma as unknown as PrismaService,
      {} as JwtService,
    );

    await expect(
      service.updateCurrentUser(userId, { displayName: 'Updated Name' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
