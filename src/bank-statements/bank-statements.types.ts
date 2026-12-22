import type {
  BankStatementStatus,
  TransactionType,
} from '../generated/prisma/enums.js';

export interface BankStatementResponse {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: string;
  status: BankStatementStatus;
  periodStart: Date | null;
  periodEnd: Date | null;
  processedAt: Date | null;
  failureReason: string | null;
  transactionCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface BankStatementTransactionResponse {
  id: string;
  bankStatementId: string;
  occurredAt: Date | null;
  description: string | null;
  amountMinor: string | null;
  type: TransactionType | null;
  category: string | null;
  balanceMinor: string | null;
  isDuplicate: boolean;
  isExcluded: boolean;
  validationErrors: string[];
  transactionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
