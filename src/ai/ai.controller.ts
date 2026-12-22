import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.types.js';
import { AiService } from './ai.service.js';
import type { CreateChatMessageDto } from './dto/create-chat-message.dto.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('ai')
@UseGuards(AuthGuard('jwt'))
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('chat')
  chat(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateChatMessageDto,
  ) {
    return this.aiService.chat(request.user.sub, dto);
  }

  @Get('insights')
  getInsights(@Req() request: AuthenticatedRequest) {
    return this.aiService.getInsights(request.user.sub);
  }
}
