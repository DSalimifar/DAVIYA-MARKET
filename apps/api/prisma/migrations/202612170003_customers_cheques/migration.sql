-- Customer files with credit limits, post-dated cheques for customer receivables, and statement support.
CREATE TYPE "ChequeStatus" AS ENUM ('PENDING', 'CLEARED', 'BOUNCED');

CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "creditLimitMinor" BIGINT NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Customer_tenantId_storeId_name_key" ON "Customer"("tenantId", "storeId", "name");
CREATE INDEX "Customer_tenantId_storeId_idx" ON "Customer"("tenantId", "storeId");

ALTER TABLE "Sale" ADD COLUMN "customerId" TEXT;
CREATE INDEX "Sale_tenantId_storeId_customerId_idx" ON "Sale"("tenantId", "storeId", "customerId");
ALTER TABLE "Sale" ADD CONSTRAINT "Sale_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "Cheque" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "saleId" TEXT,
    "chequeNo" TEXT NOT NULL,
    "bankName" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" "ChequeStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Cheque_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Cheque_tenantId_idempotencyKey_key" ON "Cheque"("tenantId", "idempotencyKey");
CREATE INDEX "Cheque_tenantId_storeId_status_dueDate_idx" ON "Cheque"("tenantId", "storeId", "status", "dueDate");
CREATE INDEX "Cheque_customerId_idx" ON "Cheque"("customerId");
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "JournalEntry" ADD COLUMN "subjectId" TEXT;
CREATE INDEX "JournalEntry_tenantId_sourceType_subjectId_idx" ON "JournalEntry"("tenantId", "sourceType", "subjectId");
