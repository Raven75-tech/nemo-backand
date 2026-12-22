import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  BankStatement,
  BankStatementTransaction,
} from '../generated/prisma/client.js';
import { BankStatementStatus } from '../generated/prisma/enums.js';
import type { TransactionType } from '../generated/prisma/enums.js';
import { PrismaService } from '../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { ReviewStatementDto } from './dto/review-statement.dto.js';
import type {
  BankStatementResponse,
  BankStatementTransactionResponse,
} from './bank-statements.types.js';
import { PdfTextExtractorService } from './pdf-text-extractor.service.js';
import { parseStatementText } from './statement-parser.js';
import type { ExtractedStatementRow } from './statement-parser.js';
import { StatementOcrService } from './statement-ocr.service.js';
import { StatementStorageService } from './statement-storage.service.js';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_EXTRACTED_ROWS = 5000;

@Injectable()
export class BankStatementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StatementStorageService,
    private readonly pdfTextExtractor: PdfTextExtractorService,
    private readonly ocr: StatementOcrService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async upload(
    userId: string,
    file: Express.Multer.File | undefined,
  ): Promise<BankStatementResponse> {
    this.validateFile(file);
    const uploadedFile = file;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { currency: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const storageKey = await this.storage.store(uploadedFile.buffer);
    let statement: BankStatement;
    try {
      statement = await this.prisma.bankStatement.create({
        data: {
          userId,
          fileName: sanitizeFileName(uploadedFile.originalname),
          storageKey,
          mimeType: 'application/pdf',
          sizeBytes: BigInt(uploadedFile.size),
          status: BankStatementStatus.UPLOADED,
        },
      });
    } catch (error) {
      await this.storage.remove(storageKey);
      throw error;
    }

    try {
      await this.prisma.bankStatement.update({
        where: { id: statement.id, userId },
        data: { status: BankStatementStatus.PROCESSING },
      });
      let text = await this.pdfTextExtractor.extractText(uploadedFile.buffer);
      if (!text.trim()) {
        text = await this.ocr.extractText(uploadedFile.buffer);
      }

      const rows = parseStatementText(text, user.currency);
      if (rows.length === 0) {
        throw new UnprocessableEntityException(
          'No transaction rows could be identified in this PDF. You can continue by entering transactions manually.',
        );
      }
      if (rows.length > MAX_EXTRACTED_ROWS) {
        throw new UnprocessableEntityException(
          'This PDF contains too many transaction rows to review at once. Upload a shorter statement or enter transactions manually.',
        );
      }

      const duplicateFlags = await this.findDuplicateRows(userId, rows);
      const dates = rows
        .map((row) => row.occurredAt)
        .filter((date): date is Date => date !== null)
        .sort((left, right) => left.getTime() - right.getTime());

      await this.prisma.bankStatementTransaction.createMany({
        data: rows.map((row, index) => ({
          bankStatementId: statement.id,
          occurredAt: row.occurredAt,
          description: row.description,
          amountMinor: row.amountMinor ? BigInt(row.amountMinor) : null,
          type: row.type,
          category: row.category,
          balanceMinor: row.balanceMinor ? BigInt(row.balanceMinor) : null,
          isDuplicate: duplicateFlags[index] ?? false,
          validationErrors: row.validationErrors,
        })),
      });

      const incompleteCount = rows.filter(
        (row) => row.validationErrors.length > 0,
      ).length;
      statement = await this.prisma.bankStatement.update({
        where: { id: statement.id, userId },
        data: {
          status: BankStatementStatus.REVIEW_REQUIRED,
          periodStart: dates[0] ?? null,
          periodEnd: dates[dates.length - 1] ?? null,
          processedAt: new Date(),
          failureReason:
            incompleteCount > 0
              ? `${incompleteCount} extracted row${incompleteCount === 1 ? '' : 's'} need correction or exclusion before confirmation.`
              : null,
        },
      });
    } catch (error) {
      statement = await this.prisma.bankStatement.update({
        where: { id: statement.id, userId },
        data: {
          status: BankStatementStatus.FAILED,
          processedAt: new Date(),
          failureReason: getProcessingFailureReason(error),
        },
      });
    }

    return this.getStatement(userId, statement.id);
  }

  async list(userId: string): Promise<BankStatementResponse[]> {
    const statements = await this.prisma.bankStatement.findMany({
      where: { userId },
      include: { _count: { select: { transactions: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return statements.map((statement) =>
      serializeStatement(statement, statement._count.transactions),
    );
  }

  async getStatement(
    userId: string,
    id: string,
  ): Promise<BankStatementResponse> {
    const statement = await this.prisma.bankStatement.findFirst({
      where: { id, userId },
      include: { _count: { select: { transactions: true } } },
    });
    if (!statement) {
      throw new NotFoundException('Statement not found.');
    }
    return serializeStatement(statement, statement._count.transactions);
  }

  async getTransactions(
    userId: string,
    statementId: string,
  ): Promise<BankStatementTransactionResponse[]> {
    await this.requireOwnedStatement(userId, statementId);
    const rows = await this.prisma.bankStatementTransaction.findMany({
      where: { bankStatementId: statementId },
      orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(serializeStatementTransaction);
  }

  async review(
    userId: string,
    statementId: string,
    dto: ReviewStatementDto,
  ): Promise<BankStatementTransactionResponse[]> {
    const statement = await this.requireOwnedStatement(userId, statementId);
    if (statement.status !== BankStatementStatus.REVIEW_REQUIRED) {
      throw new ConflictException(
        'This statement is not waiting for transaction review.',
      );
    }

    const currentRows = await this.prisma.bankStatementTransaction.findMany({
      where: { bankStatementId: statementId },
    });
    const currentById = new Map(currentRows.map((row) => [row.id, row]));
    const submittedIds = new Set(dto.transactions.map((row) => row.id));
    if (submittedIds.size !== dto.transactions.length) {
      throw new BadRequestException('A transaction row was submitted twice.');
    }
    if ([...submittedIds].some((id) => !currentById.has(id))) {
      throw new BadRequestException(
        'One or more transaction rows do not belong to this statement.',
      );
    }

    await this.prisma.$transaction(async (transaction) => {
      const claimed = await transaction.bankStatement.updateMany({
        where: {
          id: statementId,
          userId,
          status: BankStatementStatus.REVIEW_REQUIRED,
        },
        data: { status: BankStatementStatus.PROCESSING },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          'This statement is already being reviewed or is no longer reviewable.',
        );
      }

      let incompleteCount = 0;
      for (const submitted of dto.transactions) {
        const current = currentById.get(submitted.id);
        if (!current) {
          throw new BadRequestException(
            'One or more transaction rows do not belong to this statement.',
          );
        }
        const updated = {
          occurredAt:
            submitted.occurredAt === undefined
              ? current.occurredAt
              : submitted.occurredAt
                ? new Date(submitted.occurredAt)
                : null,
          description:
            submitted.description === undefined
              ? current.description
              : submitted.description?.trim() || null,
          amountMinor:
            submitted.amountMinor === undefined
              ? current.amountMinor
              : submitted.amountMinor
                ? BigInt(submitted.amountMinor)
                : null,
          type: submitted.type === undefined ? current.type : submitted.type,
          category:
            submitted.category === undefined
              ? current.category
              : submitted.category?.trim() || null,
          balanceMinor:
            submitted.balanceMinor === undefined
              ? current.balanceMinor
              : submitted.balanceMinor === null
                ? null
                : BigInt(submitted.balanceMinor),
          isExcluded: submitted.isExcluded,
        };
        const validationErrors = validationErrorsFor(updated);
        if (!submitted.isExcluded && validationErrors.length > 0) {
          incompleteCount += 1;
        }
        await transaction.bankStatementTransaction.update({
          where: { id: submitted.id, bankStatementId: statementId },
          data: {
            ...updated,
            validationErrors,
          },
        });
      }

      const removedIds = currentRows
        .filter((row) => !submittedIds.has(row.id))
        .map((row) => row.id);
      if (removedIds.length > 0) {
        await transaction.bankStatementTransaction.updateMany({
          where: { bankStatementId: statementId, id: { in: removedIds } },
          data: { isExcluded: true },
        });
      }

      await transaction.bankStatement.update({
        where: { id: statementId, userId },
        data: {
          status: BankStatementStatus.REVIEW_REQUIRED,
          failureReason:
            incompleteCount > 0
              ? `${incompleteCount} row${incompleteCount === 1 ? '' : 's'} still need correction or exclusion.`
              : null,
        },
      });
    });

    return this.getTransactions(userId, statementId);
  }

  async confirm(
    userId: string,
    statementId: string,
  ): Promise<{ statement: BankStatementResponse; importedCount: number }> {
    const statement = await this.requireOwnedStatement(userId, statementId);
    if (statement.status === BankStatementStatus.COMPLETED) {
      const importedCount = await this.prisma.bankStatementTransaction.count({
        where: { bankStatementId: statementId, transactionId: { not: null } },
      });
      return {
        statement: await this.getStatement(userId, statementId),
        importedCount,
      };
    }
    if (statement.status !== BankStatementStatus.REVIEW_REQUIRED) {
      throw new ConflictException(
        'This statement is not ready to be confirmed.',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { currency: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const previousSpendingState =
      await this.notificationsService.captureSpendingLimitState(userId);
    const importedCount = await this.prisma.$transaction(
      async (transaction) => {
        const claimed = await transaction.bankStatement.updateMany({
          where: {
            id: statementId,
            userId,
            status: BankStatementStatus.REVIEW_REQUIRED,
          },
          data: { status: BankStatementStatus.PROCESSING },
        });
        if (claimed.count !== 1) {
          throw new ConflictException(
            'This statement is already being confirmed or is no longer reviewable.',
          );
        }

        const rows = await transaction.bankStatementTransaction.findMany({
          where: { bankStatementId: statementId, isExcluded: false },
        });
        if (rows.some((row) => validationErrorsFor(row).length > 0)) {
          throw new BadRequestException(
            'Correct or exclude each row that still needs a date, amount, type, or category.',
          );
        }

        for (const row of rows) {
          if (
            row.occurredAt === null ||
            row.amountMinor === null ||
            row.type === null ||
            !row.category?.trim() ||
            row.amountMinor <= 0n
          ) {
            throw new BadRequestException(
              'Correct or exclude each row that still needs a date, amount, type, or category.',
            );
          }
          const created = await transaction.transaction.create({
            data: {
              userId,
              type: row.type,
              amountMinor: row.amountMinor,
              currency: user.currency,
              category: row.category,
              merchant: null,
              description: row.description,
              occurredAt: row.occurredAt,
            },
          });
          await transaction.bankStatementTransaction.update({
            where: { id: row.id },
            data: { transactionId: created.id },
          });
        }

        await transaction.bankStatement.update({
          where: { id: statementId, userId },
          data: {
            status: BankStatementStatus.COMPLETED,
            processedAt: new Date(),
            failureReason: null,
          },
        });
        return rows.length;
      },
    );

    await this.notificationsService.sendNewSpendingLimitAlerts(
      userId,
      previousSpendingState,
    );
    return {
      statement: await this.getStatement(userId, statementId),
      importedCount,
    };
  }

  private validateFile(
    file: Express.Multer.File | undefined,
  ): asserts file is Express.Multer.File {
    if (!file) {
      throw new BadRequestException('Choose a PDF statement to upload.');
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException('PDF statements must be 10 MB or smaller.');
    }
    if (file.buffer.byteLength !== file.size) {
      throw new BadRequestException(
        'The uploaded file could not be read completely. Please try again.',
      );
    }
    if (
      file.mimetype !== 'application/pdf' ||
      !/\.pdf$/i.test(file.originalname)
    ) {
      throw new BadRequestException('Only PDF statement files are accepted.');
    }
    if (!file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      throw new BadRequestException(
        'The selected file is not a valid PDF document.',
      );
    }
  }

  private async requireOwnedStatement(
    userId: string,
    id: string,
  ): Promise<BankStatement> {
    const statement = await this.prisma.bankStatement.findFirst({
      where: { id, userId },
    });
    if (!statement) {
      throw new NotFoundException('Statement not found.');
    }
    return statement;
  }

  private async findDuplicateRows(
    userId: string,
    rows: ReturnType<typeof parseStatementText>,
  ): Promise<boolean[]> {
    const flags = rows.map(() => false);
    const validRows = rows
      .map((row, index) => ({ row, index }))
      .filter(hasDuplicateFields);
    if (validRows.length === 0) {
      return flags;
    }

    const dates = validRows.map(({ row }) => row.occurredAt);
    const start = new Date(
      Math.min(...dates.map((date) => date.getTime())) - 24 * 60 * 60 * 1000,
    );
    const end = new Date(
      Math.max(...dates.map((date) => date.getTime())) + 24 * 60 * 60 * 1000,
    );
    const amounts = [
      ...new Set(validRows.map(({ row }) => BigInt(row.amountMinor))),
    ];
    const hasIncomeRows = validRows.some(({ row }) => row.type === 'INCOME');
    const [existingTransactions, existingIncomeRecords] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          userId,
          type: { in: [...new Set(validRows.map(({ row }) => row.type))] },
          amountMinor: { in: amounts },
          occurredAt: { gte: start, lte: end },
        },
        select: {
          occurredAt: true,
          type: true,
          amountMinor: true,
        },
      }),
      hasIncomeRows
        ? this.prisma.income.findMany({
            where: {
              userId,
              amountMinor: { in: amounts },
              receivedAt: { gte: start, lte: end },
            },
            select: { receivedAt: true, amountMinor: true },
          })
        : Promise.resolve([]),
    ]);

    const existingKeys = new Set(
      existingTransactions.map((transaction) =>
        [
          transaction.occurredAt.toISOString().slice(0, 10),
          transaction.type,
          transaction.amountMinor.toString(),
        ].join('|'),
      ),
    );
    for (const income of existingIncomeRecords) {
      existingKeys.add(
        [
          income.receivedAt.toISOString().slice(0, 10),
          'INCOME',
          income.amountMinor.toString(),
        ].join('|'),
      );
    }
    const seen = new Set<string>();
    for (const { row, index } of validRows) {
      const dateKey = row.occurredAt.toISOString().slice(0, 10);
      const key = [dateKey, row.type, row.amountMinor].join('|');
      const inCurrentFile = seen.has(key);
      flags[index] = inCurrentFile || existingKeys.has(key);
      seen.add(key);
    }
    return flags;
  }
}

function validationErrorsFor(
  row: Pick<
    BankStatementTransaction,
    'occurredAt' | 'amountMinor' | 'type' | 'category'
  >,
): string[] {
  const errors: string[] = [];
  if (!row.occurredAt) {
    errors.push('Enter the transaction date.');
  }
  if (!row.amountMinor || row.amountMinor <= 0n) {
    errors.push('Enter a positive transaction amount.');
  }
  if (!row.type) {
    errors.push('Choose the transaction type.');
  }
  if (!row.category?.trim()) {
    errors.push('Choose a transaction category.');
  }
  return errors;
}

function sanitizeFileName(value: string): string {
  const fileName = value
    .replace(/[\\/]/g, '_')
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    .slice(0, 255);
  return fileName || 'statement.pdf';
}

function hasDuplicateFields(entry: {
  row: ExtractedStatementRow;
  index: number;
}): entry is {
  row: ExtractedStatementRow & {
    occurredAt: Date;
    amountMinor: string;
    type: TransactionType;
  };
  index: number;
} {
  return (
    entry.row.occurredAt !== null &&
    entry.row.amountMinor !== null &&
    entry.row.type !== null
  );
}

function getProcessingFailureReason(error: unknown): string {
  if (
    error instanceof ServiceUnavailableException ||
    error instanceof UnprocessableEntityException
  ) {
    const response = error.getResponse();
    if (
      typeof response === 'object' &&
      response !== null &&
      'message' in response &&
      typeof response.message === 'string'
    ) {
      return response.message;
    }
    return error.message;
  }
  return 'We could not extract transactions from this PDF. Try a text-based statement or continue with manual entry.';
}

function serializeStatement(
  statement: BankStatement & { _count?: { transactions: number } },
  transactionCount = 0,
): BankStatementResponse {
  return {
    id: statement.id,
    fileName: statement.fileName,
    mimeType: statement.mimeType,
    sizeBytes: statement.sizeBytes.toString(),
    status: statement.status,
    periodStart: statement.periodStart,
    periodEnd: statement.periodEnd,
    processedAt: statement.processedAt,
    failureReason: statement.failureReason,
    transactionCount: statement._count?.transactions ?? transactionCount,
    createdAt: statement.createdAt,
    updatedAt: statement.updatedAt,
  };
}

function serializeStatementTransaction(
  row: BankStatementTransaction,
): BankStatementTransactionResponse {
  return {
    id: row.id,
    bankStatementId: row.bankStatementId,
    occurredAt: row.occurredAt,
    description: row.description,
    amountMinor: row.amountMinor?.toString() ?? null,
    type: row.type,
    category: row.category,
    balanceMinor: row.balanceMinor?.toString() ?? null,
    isDuplicate: row.isDuplicate,
    isExcluded: row.isExcluded,
    validationErrors: row.validationErrors,
    transactionId: row.transactionId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
