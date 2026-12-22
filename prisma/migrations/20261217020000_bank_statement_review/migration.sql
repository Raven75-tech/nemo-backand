ALTER TYPE "BankStatementStatus" ADD VALUE 'REVIEW_REQUIRED';
ALTER TYPE "BankStatementStatus" ADD VALUE 'COMPLETED';

CREATE TABLE "BankStatementTransaction" (
    "id" UUID NOT NULL,
    "bankStatementId" UUID NOT NULL,
    "transactionId" UUID,
    "occurredAt" TIMESTAMP(3),
    "description" TEXT,
    "amountMinor" BIGINT,
    "type" "TransactionType",
    "category" VARCHAR(100),
    "balanceMinor" BIGINT,
    "isDuplicate" BOOLEAN NOT NULL DEFAULT false,
    "isExcluded" BOOLEAN NOT NULL DEFAULT false,
    "validationErrors" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankStatementTransaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BankStatementTransaction_bankStatementId_fkey" FOREIGN KEY ("bankStatementId") REFERENCES "BankStatement"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BankStatementTransaction_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "BankStatementTransaction_transactionId_key" ON "BankStatementTransaction"("transactionId");
CREATE INDEX "BankStatementTransaction_bankStatementId_occurredAt_idx" ON "BankStatementTransaction"("bankStatementId", "occurredAt");
CREATE INDEX "BankStatementTransaction_bankStatementId_isDuplicate_idx" ON "BankStatementTransaction"("bankStatementId", "isDuplicate");
