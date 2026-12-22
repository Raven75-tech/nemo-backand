import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.types.js';
import { CreateIncomeDto, UpdateIncomeDto } from './dto/create-income.dto.js';
import { IncomeService } from './income.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('income')
@UseGuards(AuthGuard('jwt'))
export class IncomeController {
  constructor(private readonly incomeService: IncomeService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.incomeService.listIncome(request.user.sub);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Req() request: AuthenticatedRequest, @Body() dto: CreateIncomeDto) {
    return this.incomeService.createIncome(request.user.sub, dto);
  }

  @Get(':id')
  get(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.incomeService.getIncome(request.user.sub, id);
  }

  @Patch(':id')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncomeDto,
  ) {
    return this.incomeService.updateIncome(request.user.sub, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  delete(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.incomeService.deleteIncome(request.user.sub, id);
  }
}
