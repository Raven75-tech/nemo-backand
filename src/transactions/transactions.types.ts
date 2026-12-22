import type { TransactionType } from '../generated/prisma/enums.js';

export interface TransactionResponse {
  id: string;
  userId: string;
  type: TransactionType;
  amountMinor: string;
  currency: string;
  category: string;
  merchant: string | null;
  description: string | null;
  occurredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
