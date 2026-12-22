import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.types.js';
import {
  AddSavingsContributionDto,
  CreateSavingsGoalDto,
  UpdateSavingsGoalDto,
} from './dto/create-savings-goal.dto.js';
import { SavingsGoalsService } from './savings-goals.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('savings-goals')
@UseGuards(AuthGuard('jwt'))
export class SavingsGoalsController {
  constructor(private readonly savingsGoalsService: SavingsGoalsService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.savingsGoalsService.listGoals(request.user.sub);
  }

  @Get(':id')
  get(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.savingsGoalsService.getGoal(request.user.sub, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateSavingsGoalDto,
  ) {
    return this.savingsGoalsService.createGoal(request.user.sub, dto);
  }

  @Patch(':id')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSavingsGoalDto,
  ) {
    return this.savingsGoalsService.updateGoal(request.user.sub, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  delete(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.savingsGoalsService.deleteGoal(request.user.sub, id);
  }

  @Post(':id/contributions')
  @HttpCode(HttpStatus.OK)
  contribute(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddSavingsContributionDto,
  ) {
    return this.savingsGoalsService.addContribution(request.user.sub, id, dto);
  }
}
