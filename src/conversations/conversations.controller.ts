import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.types.js';
import { CreateConversationDto } from './dto/create-conversation.dto.js';
import { ConversationsService } from './conversations.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

@Controller('conversations')
@UseGuards(AuthGuard('jwt'))
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() dto?: CreateConversationDto,
  ) {
    return this.conversationsService.create(
      request.user.sub,
      dto ?? new CreateConversationDto(),
    );
  }

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.conversationsService.list(request.user.sub);
  }

  @Get(':id/messages')
  getMessages(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.conversationsService.getMessages(request.user.sub, id);
  }

  @Get(':id')
  getConversation(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.conversationsService.getConversation(request.user.sub, id);
  }

  @Delete(':id')
  delete(
    @Req() request: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.conversationsService.delete(request.user.sub, id);
  }
}
