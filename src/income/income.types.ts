import type { IncomeFrequency } from '../generated/prisma/enums.js';

export interface IncomeResponse {
  id: string;
  userId: string;
  source: string;
  amountMinor: string;
  currency: string;
  frequency: IncomeFrequency;
  receivedAt: Date;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}
