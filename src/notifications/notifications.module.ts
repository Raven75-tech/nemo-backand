import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BudgetsModule } from '../budgets/budgets.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { PrismaModule } from '../database/prisma.module.js';
import { SavingsGoalsModule } from '../savings-goals/savings-goals.module.js';
import { ExpoPushGateway } from './expo-push.gateway.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    BudgetsModule,
    DashboardModule,
    SavingsGoalsModule,
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService, ExpoPushGateway],
  exports: [NotificationsService],
})
export class NotificationsModule {}
