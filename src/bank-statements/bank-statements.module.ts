import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { BankStatementsController } from './bank-statements.controller.js';
import { BankStatementsService } from './bank-statements.service.js';
import { PdfTextExtractorService } from './pdf-text-extractor.service.js';
import { StatementOcrService } from './statement-ocr.service.js';
import { StatementStorageService } from './statement-storage.service.js';

@Module({
  imports: [NotificationsModule],
  controllers: [BankStatementsController],
  providers: [
    BankStatementsService,
    PdfTextExtractorService,
    StatementOcrService,
    StatementStorageService,
  ],
})
export class BankStatementsModule {}
