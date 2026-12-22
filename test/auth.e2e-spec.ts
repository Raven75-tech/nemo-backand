import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../src/database/prisma.service.js';

interface StoredUser {
  id: string;
  email: string;
  displayName: string | null;
  currency: string;
  passwordHash: string;
  financialProfile: null;
}

describe('AuthController (e2e)', () => {
  let app: INestApplication<App>;
  const users = new Map<string, StoredUser>();
  const originalEnvironment = new Map<string, string | undefined>();
  const environmentKeys = [
    'DATABASE_URL',
    'JWT_SECRET',
    'JWT_EXPIRES_IN_SECONDS',
  ];

  beforeAll(async () => {
    for (const key of environmentKeys) {
      originalEnvironment.set(key, process.env[key]);
    }
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ??
      'postgresql://nemo:nemo@localhost:5432/nemo?schema=public';
    process.env.JWT_SECRET = 'test-only-secret-that-is-at-least-32-bytes';
    process.env.JWT_EXPIRES_IN_SECONDS = '900';

    const prismaMock = {
      user: {
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              email: string;
              passwordHash: string;
              displayName: string;
            };
          }) => {
            if (users.has(data.email)) {
              throw { code: 'P2002' };
            }
            const user: StoredUser = {
              id: randomUUID(),
              ...data,
              currency: 'USD',
              financialProfile: null,
            };
            users.set(user.email, user);
            return user;
          },
        ),
        findUnique: vi.fn(
          async ({
            where,
          }: {
            where: { id?: string; email?: string };
          }) => {
            if (where.email) {
              return users.get(where.email) ?? null;
            }
            return (
              [...users.values()].find((user) => user.id === where.id) ?? null
            );
          },
        ),
      },
    };

    const { AppModule } = await import('../src/app.module.js');
    let moduleFixture: TestingModule;
    try {
      moduleFixture = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(PrismaService)
        .useValue(prismaMock)
        .compile();
    } finally {
      for (const key of environmentKeys) {
        const value = originalEnvironment.get(key);
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    users.clear();
  });

  it('registers, logs in, and returns the authenticated profile without its password hash', async () => {
    const email = `nemo-${randomUUID()}@example.test`;
    const password = 'finance-companion-2026';
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ displayName: 'Nemo Tester', email, password })
      .expect(201);

    expect(registration.body.data.user).toMatchObject({
      email,
      displayName: 'Nemo Tester',
      currency: 'USD',
      onboardingCompleted: false,
    });
    expect(registration.body.data.user).not.toHaveProperty('passwordHash');

    const storedUser = users.get(email);
    expect(storedUser).toBeDefined();
    if (!storedUser) {
      throw new Error('Registered user was not persisted to the test store.');
    }
    expect(storedUser.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, storedUser.passwordHash)).toBe(true);

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    expect(login.body.data.user.id).toBe(registration.body.data.user.id);

    const profile = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`)
      .expect(200);
    expect(profile.body.data).toMatchObject({
      id: registration.body.data.user.id,
      email,
      onboardingCompleted: false,
    });
    expect(profile.body.data).not.toHaveProperty('passwordHash');
  });

  it('rejects duplicate registrations and invalid credentials', async () => {
    const email = `nemo-${randomUUID()}@example.test`;
    const credentials = {
      displayName: 'Nemo Tester',
      email,
      password: 'finance-companion-2026',
    };

    await request(app.getHttpServer())
      .post('/auth/register')
      .send(credentials)
      .expect(201);
    await request(app.getHttpServer())
      .post('/auth/register')
      .send(credentials)
      .expect(409);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: 'incorrect-password' })
      .expect(401);
    await request(app.getHttpServer()).get('/auth/me').expect(401);
  });
});
