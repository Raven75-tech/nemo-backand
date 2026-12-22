import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../database/prisma.service.js';
import type { AuthSession, AuthUser } from './auth.types.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { UpdateCurrentUserDto } from './dto/update-current-user.dto.js';

const PASSWORD_HASH_ROUNDS = 12;

type AuthUserRecord = Omit<AuthUser, 'onboardingCompleted'> & {
  financialProfile: { onboardingCompletedAt: Date | null } | null;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthSession> {
    this.validatePasswordLength(dto.password);
    const passwordHash = await bcrypt.hash(dto.password, PASSWORD_HASH_ROUNDS);

    let user: AuthUserRecord;
    try {
      user = await this.prisma.user.create({
        data: {
          email: dto.email,
          passwordHash,
          displayName: dto.displayName,
        },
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
    } catch (error) {
        if (typeof error === 'object' && error !== null) {
    const prismaError = error as {
      code?: string;
      message?: string;
      meta?: unknown;
    };

    console.error('Prisma registration error:', {
      code: prismaError.code,
      message: prismaError.message,
      meta: prismaError.meta,
    });
  }
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('An account with this email already exists.');
      }
      throw error;
    }

    return this.createSession(user);
  }

  async login(dto: LoginDto): Promise<AuthSession> {
    this.validatePasswordLength(dto.password);
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: {
        id: true,
        email: true,
        displayName: true,
        currency: true,
        passwordHash: true,
        financialProfile: {
          select: { onboardingCompletedAt: true },
        },
      },
    });

    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    return this.createSession(user);
  }

  async getCurrentUser(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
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

    if (!user) {
      throw new UnauthorizedException('This session is no longer valid.');
    }

    return toAuthUser(user);
  }

  async updateCurrentUser(
    userId: string,
    dto: UpdateCurrentUserDto,
  ): Promise<AuthUser> {
    const displayName = dto.displayName.trim();
    const user = await this.prisma.$transaction(async (transaction) => {
      const existingUser = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      if (!existingUser) {
        throw new UnauthorizedException('This session is no longer valid.');
      }

      await transaction.financialProfile.updateMany({
        where: { userId },
        data: { name: displayName },
      });
      return transaction.user.update({
        where: { id: userId },
        data: { displayName },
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

    if (!user) {
      throw new UnauthorizedException('This session is no longer valid.');
    }

    return toAuthUser(user);
  }

  private async createSession(
    user: AuthUserRecord,
  ): Promise<AuthSession> {
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      user: toAuthUser(user),
    };
  }

  private validatePasswordLength(password: string): void {
    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new BadRequestException(
        'Password must be no more than 72 bytes when encoded.',
      );
    }
  }
}

function toAuthUser(user: {
  id: string;
  email: string;
  displayName: string | null;
  currency: string;
  financialProfile: { onboardingCompletedAt: Date | null } | null;
}): AuthUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    currency: user.currency,
    onboardingCompleted: Boolean(
      user.financialProfile?.onboardingCompletedAt,
    ),
  };
}

function isUniqueConstraintError(
  error: unknown,
): error is { code: 'P2002' } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}
