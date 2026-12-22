import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Body,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '@nestjs/passport';
import { memoryStorage } from 'multer';
import path from 'node:path';
import type { Request } from 'express';
import type { JwtPayload } from '../auth/auth.types.js';
import type { ReviewStatementDto } from './dto/review-statement.dto.js';
import { BankStatementsService } from './bank-statements.service.js';

type AuthenticatedRequest = Request & { user: JwtPayload };

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

@Controller('statements')
@UseGuards(AuthGuard('jwt'))
export class BankStatementsController {
  constructor(private readonly statementsService: BankStatementsService) {}

  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_FILE_SIZE_BYTES, files: 1 },
      fileFilter: (_request, file, callback) => {
        if (
          file.mimetype !== 'application/pdf' ||
          path.extname(file.originalname).toLowerCase() !== '.pdf'
        ) {
          callback(
            new BadRequestException('Only PDF statement files are accepted.'),
            false,
          );
          return;
        }
        callback(null, true);
      },
    }),
  )
  upload(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.statementsService.upload(request.user.sub, file);
  }

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.statementsService.list(request.user.sub);
  }

  @Get(':id/transactions')
  transactions(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.statementsService.getTransactions(request.user.sub, id);
  }

  @Post(':id/review')
  review(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewStatementDto,
  ) {
    return this.statementsService.review(request.user.sub, id, dto);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.statementsService.confirm(request.user.sub, id);
  }

  @Get(':id')
  get(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.statementsService.getStatement(request.user.sub, id);
  }
}
