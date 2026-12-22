import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.types.js';
import { DashboardService } from './dashboard.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('dashboard')
@UseGuards(AuthGuard('jwt'))
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  getSummary(@Req() request: AuthenticatedRequest) {
    return this.dashboardService.getSummary(request.user.sub);
  }

  @Get('expense-breakdown')
  getExpenseBreakdown(@Req() request: AuthenticatedRequest) {
    return this.dashboardService.getExpenseBreakdown(request.user.sub);
  }

  @Get('recent-transactions')
  getRecentTransactions(@Req() request: AuthenticatedRequest) {
    return this.dashboardService.getRecentTransactions(request.user.sub);
  }

  @Get('insights')
  getInsights(@Req() request: AuthenticatedRequest) {
    return this.dashboardService.getInsights(request.user.sub);
  }
}
