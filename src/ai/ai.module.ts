import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { PrismaModule } from '../database/prisma.module.js';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { OpenAiProvider } from './openai.provider.js';

@Module({
  imports: [ConfigModule, PrismaModule, DashboardModule],
  controllers: [AiController],
  providers: [AiService, OpenAiProvider],
})
export class AiModule {}
