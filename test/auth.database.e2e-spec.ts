import 'dotenv/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../src/database/prisma.service.js';

const hasDatabaseConfiguration =
  Boolean(process.env.DATABASE_URL) && Boolean(process.env.JWT_SECRET);
const databaseDescribe = hasDatabaseConfiguration ? describe : describe.skip;

databaseDescribe('Auth database integration (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const email = `nemo-integration-${randomUUID()}@example.test`;
  const password = 'finance-companion-integration';

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module.js');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.user.deleteMany({ where: { email } });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('stores a password hash and supports registration, login, and /auth/me', async () => {
    const registration = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ displayName: 'Nemo Integration', email, password })
      .expect(201);
    const user = await prisma.user.findUnique({ where: { email } });

    expect(user).not.toBeNull();
    if (!user) {
      throw new Error('Registered user was not persisted to PostgreSQL.');
    }
    expect(user.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, user.passwordHash)).toBe(true);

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
      id: user.id,
      email,
      displayName: 'Nemo Integration',
    });
    expect(profile.body.data).not.toHaveProperty('passwordHash');
  });
});
