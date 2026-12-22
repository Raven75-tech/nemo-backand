import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.types.js';
import { UpdateFinancialProfileDto } from './dto/update-financial-profile.dto.js';
import { FinancialProfileService } from './financial-profile.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('financial-profile')
@UseGuards(AuthGuard('jwt'))
export class FinancialProfileController {
  constructor(
    private readonly financialProfileService: FinancialProfileService,
  ) {}

  @Get()
  getProfile(@Req() request: AuthenticatedRequest) {
    return this.financialProfileService.getProfile(request.user.sub);
  }

  @Put()
  updateProfile(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateFinancialProfileDto,
  ) {
    return this.financialProfileService.updateProfile(request.user.sub, dto);
  }
}
